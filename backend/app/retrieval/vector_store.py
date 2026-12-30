"""Qdrant access. Every search requires an organization and an explicit list of permitted versions."""

import asyncio
import re
import uuid

from qdrant_client import AsyncQdrantClient, models

from app.core.config import get_settings

_client: AsyncQdrantClient | None = None
_ready: set[str] = set()
_lock = asyncio.Lock()


def client() -> AsyncQdrantClient:
    global _client
    if _client is None:
        s = get_settings()
        if s.qdrant_url == ":memory:":
            _client = AsyncQdrantClient(location=":memory:")
        elif s.qdrant_url.startswith("path:"):
            _client = AsyncQdrantClient(path=s.qdrant_url.removeprefix("path:"))
        else:
            _client = AsyncQdrantClient(url=s.qdrant_url, api_key=s.qdrant_api_key, timeout=30)
    return _client


def is_embedded() -> bool:
    return not get_settings().qdrant_url.startswith("http")


def collection_name(model: str, dimension: int) -> str:
    # One collection per embedding model, so switching models can never mix vector spaces.
    return f"nexus_{re.sub(r'[^a-z0-9]+', '_', model.lower()).strip('_')}_{dimension}"


async def ensure_collection(model: str, dimension: int) -> str:
    name = collection_name(model, dimension)
    if name in _ready:
        return name
    async with _lock:
        if name not in _ready:
            c = client()
            if not await c.collection_exists(name):
                await c.create_collection(name, vectors_config=models.VectorParams(size=dimension, distance=models.Distance.COSINE))
                if not is_embedded():
                    for key in ("organization_id", "document_id", "version_id"):
                        await c.create_payload_index(name, key, models.PayloadSchemaType.KEYWORD)
            _ready.add(name)
    return name


def _match(key: str, value) -> models.FieldCondition:
    return models.FieldCondition(key=key, match=models.MatchValue(value=str(value)))


async def upsert(collection: str, points: list[tuple[uuid.UUID, list[float], dict]]) -> None:
    for i in range(0, len(points), 128):
        batch = [models.PointStruct(id=str(pid), vector=vec, payload=payload) for pid, vec, payload in points[i : i + 128]]
        await client().upsert(collection, batch, wait=True)


async def search(collection: str, vector: list[float], organization_id: uuid.UUID, version_ids: list[uuid.UUID], limit: int) -> list[tuple[uuid.UUID, float]]:
    if not version_ids:
        return []
    access = models.Filter(must=[
        _match("organization_id", organization_id),
        models.FieldCondition(key="version_id", match=models.MatchAny(any=[str(v) for v in version_ids])),
    ])
    result = await client().query_points(collection, query=vector, query_filter=access, limit=limit, with_payload=False)
    return [(uuid.UUID(str(p.id)), float(p.score)) for p in result.points]


async def delete_version(version_id: uuid.UUID) -> None:
    c = client()
    for item in (await c.get_collections()).collections:
        if item.name.startswith("nexus_"):
            await c.delete(item.name, models.FilterSelector(filter=models.Filter(must=[_match("version_id", version_id)])), wait=True)


async def health() -> dict:
    collections = (await client().get_collections()).collections
    points = 0
    for item in collections:
        points += (await client().count(item.name)).count
    return {"collections": len(collections), "vectors": points, "mode": "embedded" if is_embedded() else "server"}


async def close() -> None:
    global _client
    if _client is not None:
        await _client.close()
    _client = None
    _ready.clear()
