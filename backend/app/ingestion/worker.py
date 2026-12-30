"""Background worker. Runs inside the API by default, or alone: python -m app.ingestion.worker"""

import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import or_, select

from app.db.models import Job
from app.db.session import dispose, session_factory
from app.ingestion import pipeline
from app.ingestion.parsers import ParseError
from app.retrieval import vector_store

log = logging.getLogger("nexus.worker")
MAX_ATTEMPTS = 3
STALE_AFTER = timedelta(minutes=45)


async def _claim() -> Job | None:
    now = datetime.now(UTC)
    async with session_factory()() as db:
        job = await db.scalar(
            select(Job)
            .where(or_((Job.status == "queued") & (Job.run_after <= now), (Job.status == "running") & (Job.locked_at < now - STALE_AFTER)))
            .order_by(Job.run_after).limit(1).with_for_update(skip_locked=True)
        )
        if job is None:
            return None
        job.status, job.locked_at, job.attempts = "running", now, job.attempts + 1
        await db.commit()
        return job


async def _finish(job_id: uuid.UUID, **values) -> None:
    async with session_factory()() as db:
        job = await db.get(Job, job_id)
        if job:
            for k, v in values.items():
                setattr(job, k, v)
            await db.commit()


async def _handle(job: Job) -> None:
    if job.kind == "ingest":
        await pipeline.ingest(uuid.UUID(job.payload["version_id"]))
    elif job.kind == "delete_vectors":
        await vector_store.delete_version(uuid.UUID(job.payload["version_id"]))
    elif job.kind == "evaluate":
        from app.evaluation.runner import execute_run

        await execute_run(uuid.UUID(job.payload["run_id"]))


async def run_once() -> bool:
    """Process one job. Returns False when the queue is empty."""
    job = await _claim()
    if job is None:
        return False
    try:
        await _handle(job)
        await _finish(job.id, status="done", error=None)
    except ParseError as exc:  # the file itself is the problem, so retrying can't help
        await pipeline.fail(uuid.UUID(job.payload["version_id"]), str(exc))
        await _finish(job.id, status="failed", error=str(exc))
    except Exception as exc:
        log.exception("job failed", extra={"job_id": str(job.id), "kind": job.kind, "attempt": job.attempts})
        if job.attempts < MAX_ATTEMPTS and job.kind != "evaluate":
            await _finish(job.id, status="queued", error=str(exc)[:1000], run_after=datetime.now(UTC) + timedelta(seconds=10 * 2**job.attempts))
        else:
            await _finish(job.id, status="failed", error=str(exc)[:1000])
            if job.kind == "ingest":
                await pipeline.fail(uuid.UUID(job.payload["version_id"]), f"Indexing failed after {job.attempts} attempts: {exc}")
    return True


async def drain() -> None:
    while await run_once():
        pass


async def run_forever(poll_seconds: float = 1.0) -> None:
    while True:
        try:
            busy = await run_once()
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("worker loop error")
            busy = False
        if not busy:
            await asyncio.sleep(poll_seconds)


async def _main() -> None:
    from app.observability.tracing import configure

    configure()
    log.info("worker started")
    try:
        await run_forever()
    finally:
        await vector_store.close()
        await dispose()


if __name__ == "__main__":
    asyncio.run(_main())
