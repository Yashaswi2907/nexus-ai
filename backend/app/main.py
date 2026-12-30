"""NEXUS AI API."""

import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api.v1 import admin, auth, chat, documents, evaluations, knowledge
from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.core.rate_limit import rate_limit
from app.db.session import dispose, session_factory
from app.ingestion import worker
from app.observability import requests, tracing
from app.retrieval import vector_store
from app.retrieval.embeddings import ModelUnavailable, get_embedder
from app.retrieval.reranker import get_reranker

log = logging.getLogger("nexus")


async def warm_up() -> None:
    try:
        await asyncio.to_thread(get_embedder)
        await asyncio.to_thread(get_reranker)
        log.info("search models loaded")
    except ModelUnavailable as exc:
        log.error("search models unavailable: %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    tracing.configure()
    tasks = [asyncio.create_task(requests.flush_forever())]
    if get_settings().run_worker_in_api:
        tasks.append(asyncio.create_task(worker.run_forever()))
    if get_settings().environment != "test":
        tasks.append(asyncio.create_task(warm_up()))  # so the first question doesn't wait for model loading
    log.info("ready", extra={"environment": get_settings().environment})
    yield
    for task in tasks:
        task.cancel()
    for task in tasks:
        with contextlib.suppress(asyncio.CancelledError):
            await task
    await requests.flush()
    await vector_store.close()
    await dispose()


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(
        title="NEXUS AI", version="1.0.0", lifespan=lifespan, docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json",
        description="Enterprise knowledge platform: permission-aware retrieval, five cooperating agents and verified, cited answers.",
    )
    install_error_handlers(app)
    app.add_middleware(
        CORSMiddleware, allow_origins=s.cors_origin_list, allow_credentials=True, allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID"], expose_headers=["X-Request-ID", "Content-Disposition"],
    )
    app.add_middleware(requests.RequestContextMiddleware)

    api = APIRouter(prefix="/api/v1", dependencies=[Depends(rate_limit("default"))])
    for module in (auth, documents, knowledge, chat, admin, evaluations):
        api.include_router(module.router)
    app.include_router(api)

    @app.get("/api/health/live", tags=["health"])
    async def live() -> dict:
        return {"status": "ok"}

    @app.get("/api/health/ready", tags=["health"])
    async def ready() -> dict:
        async with session_factory()() as db:
            await db.execute(text("SELECT 1"))
        return {"status": "ok"}

    return app


app = create_app()
