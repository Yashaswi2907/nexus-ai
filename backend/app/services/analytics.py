"""Aggregates over measured data. Averages are null, never zero, when nothing was measured."""

import uuid
from datetime import UTC, date, datetime, timedelta, tzinfo

from sqlalchemy import Date, Float, Integer, cast, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import Scope
from app.db.models import (
    AgentRun,
    Conversation,
    Document,
    DocumentVersion,
    Feedback,
    Membership,
    RequestMetric,
    User,
)
from app.services.access import readable


def since(days: int, tz: tzinfo = UTC) -> datetime:
    """Midnight at the start of the period, in the reader's time zone."""
    return datetime.combine(datetime.now(tz).date() - timedelta(days=days - 1), datetime.min.time(), tz)


def fill_days(rows, days: int, tz: tzinfo, *keys: str) -> list[dict]:
    """A continuous daily series, so quiet days show as zero instead of disappearing."""
    found = {r.day: r for r in rows}
    start: date = since(days, tz).date()
    return [
        {"date": (d := start + timedelta(days=i)).isoformat(), **{k: int(getattr(found[d], k) or 0) if d in found else 0 for k in keys}} for i in range(days)
    ]


def _local_day(column, tz: tzinfo):
    return cast(func.timezone(str(tz), column), Date).label("day")


def _count_if(condition):
    return func.coalesce(func.sum(cast(condition, Integer)), 0)


async def overview(db: AsyncSession, scope: Scope, days: int, tz: tzinfo = UTC) -> dict:
    """Administrators see the organization. Everyone else sees only their own activity."""
    start = since(days, tz)
    runs = [AgentRun.organization_id == scope.organization_id, AgentRun.created_at >= start, AgentRun.purpose == "chat"]
    ratings = [Feedback.organization_id == scope.organization_id, Feedback.updated_at >= start]
    if not scope.is_admin:
        runs.append(AgentRun.user_id == scope.user_id)
        ratings.append(Feedback.user_id == scope.user_id)
    answered = AgentRun.status.in_(("verified", "partial"))
    totals = (await db.execute(select(
        func.count().label("questions"), _count_if(answered).label("answered"), _count_if(AgentRun.status == "abstained").label("abstained"), _count_if(AgentRun.status == "failed").label("failed"),
        func.avg(AgentRun.total_ms).label("latency"), func.count(func.distinct(AgentRun.user_id)).label("people"),
        func.coalesce(func.sum(AgentRun.prompt_tokens), 0).label("prompt_tokens"), func.coalesce(func.sum(AgentRun.completion_tokens), 0).label("completion_tokens"),
    ).where(*runs))).one()
    day = _local_day(AgentRun.created_at, tz)
    daily = (await db.execute(select(day, func.count().label("questions"), _count_if(answered).label("answered")).where(*runs).group_by(day))).all()
    statuses = (await db.execute(select(AgentRun.status, func.count()).where(*runs).group_by(AgentRun.status))).all()
    engines = (await db.execute(select(AgentRun.engine, func.count()).where(*runs).group_by(AgentRun.engine))).all()
    feedback = dict((await db.execute(select(Feedback.rating, func.count()).where(*ratings).group_by(Feedback.rating))).tuples().all())
    documents = (await db.execute(
        select(DocumentVersion.file_type, func.count()).join(Document, Document.current_version_id == DocumentVersion.id).where(readable(scope)).group_by(DocumentVersion.file_type)
    )).all()
    # Which documents answers actually relied on. The join to readable() hides titles the viewer may not see.
    who = "" if scope.is_admin else "AND r.user_id = :user_id"
    cited = (await db.execute(text(
        f"SELECT c->>'document_id' AS document_id, count(DISTINCT m.id) AS uses FROM messages m JOIN agent_runs r ON r.id = m.agent_run_id, jsonb_array_elements(m.citations) c "
        f"WHERE r.organization_id = :org AND r.created_at >= :start {who} GROUP BY 1 ORDER BY 2 DESC LIMIT 30"
    ), {"org": scope.organization_id, "start": start, **({} if scope.is_admin else {"user_id": scope.user_id})})).all()
    titles = dict((await db.execute(select(Document.id, Document.title).where(readable(scope), Document.id.in_([uuid.UUID(c.document_id) for c in cited])))).tuples().all())
    top = [{"document_id": c.document_id, "title": titles[uuid.UUID(c.document_id)], "answers": c.uses} for c in cited if uuid.UUID(c.document_id) in titles][:8]
    return {
        "scope": "organization" if scope.is_admin else "you", "days": days,
        "totals": {
            "questions": totals.questions, "answered": totals.answered, "abstained": totals.abstained, "failed": totals.failed, "active_people": totals.people,
            "average_latency_ms": round(totals.latency) if totals.latency is not None else None, "prompt_tokens": totals.prompt_tokens, "completion_tokens": totals.completion_tokens,
            "documents": sum(n for _, n in documents),
        },
        "daily": fill_days(daily, days, tz, "questions", "answered"),
        "outcomes": [{"status": s, "count": n} for s, n in statuses], "engines": [{"engine": e, "count": n} for e, n in engines],
        "feedback": {k: feedback.get(k, 0) for k in ("helpful", "partially_correct", "incorrect")},
        "documents_by_type": [{"file_type": t, "count": n} for t, n in documents], "most_cited": top,
    }


async def monitoring(db: AsyncSession, organization_id: uuid.UUID | None, days: int, tz: tzinfo = UTC) -> dict:
    """organization_id=None covers the whole platform and is used by super admins only."""
    start = since(days, tz)
    requests = [RequestMetric.created_at >= start]
    runs = [AgentRun.created_at >= start, AgentRun.purpose == "chat"]
    versions = [DocumentVersion.updated_at >= start]
    if organization_id:
        requests.append(RequestMetric.organization_id == organization_id)
        runs.append(AgentRun.organization_id == organization_id)
        versions.append(DocumentVersion.organization_id == organization_id)
    failed = RequestMetric.status >= 500
    rejected = (RequestMetric.status >= 400) & (RequestMetric.status < 500)
    p95 = func.percentile_cont(0.95).within_group(RequestMetric.duration_ms)
    t = (await db.execute(select(func.count().label("total"), _count_if(failed).label("failed"), _count_if(rejected).label("rejected"), func.avg(RequestMetric.duration_ms).label("avg"), p95.label("p95")).where(*requests))).one()
    day = _local_day(RequestMetric.created_at, tz)
    daily = (await db.execute(select(day, func.count().label("requests"), _count_if(failed).label("failed")).where(*requests).group_by(day))).all()
    routes = (await db.execute(
        select(RequestMetric.method, RequestMetric.route, func.count().label("n"), func.avg(RequestMetric.duration_ms).label("avg"), p95.label("p95"), _count_if(failed).label("failed"))
        .where(*requests).group_by(RequestMetric.method, RequestMetric.route).order_by(func.count().desc()).limit(12)
    )).all()
    a = (await db.execute(select(
        func.count().label("runs"), func.avg(AgentRun.total_ms).label("total"), func.avg(AgentRun.retrieval_ms).label("retrieval"), func.avg(AgentRun.generation_ms).label("generation"),
        func.avg(AgentRun.verification_ms).label("verification"), func.coalesce(func.sum(AgentRun.retries), 0).label("retries"), func.coalesce(func.sum(AgentRun.prompt_tokens + AgentRun.completion_tokens), 0).label("tokens"),
        _count_if(AgentRun.status == "failed").label("failed"), _count_if(AgentRun.status.in_(("partial", "abstained"))).label("unverified"),
    ).where(*runs))).one()
    where_org = "AND organization_id = :org" if organization_id else ""
    steps = (await db.execute(text(
        "SELECT s->>'label' AS label, s->>'agent' AS agent, count(*) AS n, avg((s->>'duration_ms')::float) AS avg_ms, "
        "percentile_cont(0.95) WITHIN GROUP (ORDER BY (s->>'duration_ms')::float) AS p95_ms FROM agent_runs, jsonb_array_elements(steps) s "
        f"WHERE created_at >= :start AND purpose = 'chat' {where_org} GROUP BY 1, 2 ORDER BY avg_ms DESC"
    ), {"start": start, **({"org": organization_id} if organization_id else {})})).all()
    ingestion = dict((await db.execute(select(DocumentVersion.status, func.count()).where(*versions).group_by(DocumentVersion.status))).tuples().all())
    average = (await db.scalar(select(func.avg(cast(DocumentVersion.processing_ms, Float))).where(*versions)))
    number = lambda v: round(float(v), 1) if v is not None else None  # noqa: E731
    return {
        "days": days,
        "requests": {"total": t.total, "successful": t.total - t.failed - t.rejected, "rejected": t.rejected, "failed": t.failed, "average_ms": number(t.avg), "p95_ms": number(t.p95)},
        "daily": fill_days(daily, days, tz, "requests", "failed"),
        "routes": [{"method": r.method, "route": r.route, "count": r.n, "average_ms": number(r.avg), "p95_ms": number(r.p95), "failed": r.failed} for r in routes],
        "agents": {
            "runs": a.runs, "failed": a.failed, "verification_failures": a.unverified, "retries": a.retries, "tokens": a.tokens, "average_ms": number(a.total),
            "retrieval_ms": number(a.retrieval), "generation_ms": number(a.generation), "verification_ms": number(a.verification),
        },
        "steps": [{"label": s.label, "agent": s.agent, "count": s.n, "average_ms": number(s.avg_ms), "p95_ms": number(s.p95_ms)} for s in steps],
        "ingestion": {k: ingestion.get(k, 0) for k in ("ready", "queued", "processing", "failed")} | {"average_ms": number(average)},
    }


async def organization_summary(db: AsyncSession, organization_id: uuid.UUID) -> dict:
    count = lambda model, *where: select(func.count()).select_from(model).where(model.organization_id == organization_id, *where).scalar_subquery()  # noqa: E731
    row = (await db.execute(select(
        count(Membership, Membership.is_active).label("people"), count(Document).label("documents"), count(Conversation).label("conversations"),
        count(DocumentVersion, DocumentVersion.status == "failed").label("failed_files"),
        select(func.count()).select_from(Membership).join(User, User.id == Membership.user_id)
        .where(Membership.organization_id == organization_id, User.last_login_at >= since(7)).scalar_subquery().label("active_this_week"),
        select(func.coalesce(func.sum(DocumentVersion.file_size), 0)).where(DocumentVersion.organization_id == organization_id).scalar_subquery().label("storage_bytes"),
        select(func.coalesce(func.sum(DocumentVersion.flagged_chunks), 0)).where(DocumentVersion.organization_id == organization_id).scalar_subquery().label("flagged_passages"),
    ))).one()
    return {k: int(v) for k, v in row._mapping.items()}
