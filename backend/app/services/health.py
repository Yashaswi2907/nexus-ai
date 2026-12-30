"""Live checks of every dependency."""

import asyncio
import shutil
import time

from sqlalchemy import func, select, text

from app.agents.llm import installed_models
from app.core.config import get_settings
from app.db.models import Job
from app.db.session import session_factory
from app.retrieval import embeddings, reranker, vector_store


async def _timed(name: str, check, optional: bool = False) -> dict:
    started = time.perf_counter()
    try:
        detail, status = await asyncio.wait_for(check(), timeout=5), "ok"
    except Exception as exc:
        detail, status = (str(exc) or type(exc).__name__)[:200], "off" if optional else "down"
    return {"name": name, "status": status, "detail": detail, "latency_ms": round((time.perf_counter() - started) * 1000, 1)}


async def _postgres() -> str:
    async with session_factory()() as db:
        return "Version " + str(await db.scalar(text("SHOW server_version"))).split()[0]


async def _qdrant() -> str:
    info = await vector_store.health()
    return f"{info['vectors']:,} vectors" + (", embedded mode" if info["mode"] == "embedded" else "")


async def _ollama() -> str:
    models = await installed_models(max_age=0)
    if models is None:
        raise RuntimeError("Not reachable, so answers quote documents directly")
    model = get_settings().llm_model
    names = {m["name"] for m in models}
    if model not in names and f"{model}:latest" not in names:
        raise RuntimeError(f"Running, but {model} isn't installed. Run: ollama pull {model}")
    return f"{model} ready"


async def _redis() -> str:
    url = get_settings().redis_url
    if not url:
        raise RuntimeError("Not configured, so rate limits are kept in memory")
    from redis.asyncio import from_url

    async with from_url(url, socket_connect_timeout=2) as client:
        await client.ping()
    return "Used for rate limits"


async def _storage() -> str:
    root = get_settings().storage_dir
    root.mkdir(parents=True, exist_ok=True)
    return f"{shutil.disk_usage(root).free / 1e9:.0f} GB free"


async def _queue() -> str:
    async with session_factory()() as db:
        waiting, oldest = (await db.execute(select(func.count(), func.extract("epoch", func.now() - func.min(Job.run_after))).where(Job.status == "queued", Job.run_after <= func.now()))).one()
    if oldest and oldest > 300:
        raise RuntimeError(f"{waiting} jobs waiting, the oldest for {oldest / 60:.0f} minutes. Check that the worker is running")
    return f"{waiting} jobs waiting"


async def _models() -> str:
    s = get_settings()
    loaded = embeddings._instance is not None and reranker._instance is not None
    names = f"{s.embedding_model.split('/')[-1] if s.embedding_provider != 'hashing' else 'hashing (test only)'}, {s.reranker_model.split('/')[-1] if s.reranker_provider != 'lexical' else 'lexical (test only)'}"
    return names + ("" if loaded else " (load on first use)")


async def check() -> dict:
    services = await asyncio.gather(
        _timed("PostgreSQL", _postgres), _timed("Qdrant", _qdrant), _timed("Background worker", _queue), _timed("File storage", _storage),
        _timed("Search models", _models), _timed("Ollama", _ollama, optional=True), _timed("Redis", _redis, optional=True),
    )
    return {"status": "degraded" if any(s["status"] == "down" for s in services) else "ok", "services": services}
