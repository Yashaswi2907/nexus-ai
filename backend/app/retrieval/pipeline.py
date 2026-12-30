"""The retrieval pipeline. Strategies are data, so the benchmark runs exactly the code chat runs."""

import time
import uuid
from dataclasses import asdict, dataclass, field

from sqlalchemy import Text, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.deps import Scope
from app.db.models import Document, DocumentChunk, DocumentVersion
from app.observability.tracing import span
from app.retrieval import vector_store
from app.retrieval.embeddings import embed_query, get_embedder
from app.retrieval.fusion import reciprocal_rank_fusion, weighted_score_fusion
from app.retrieval.query import expand
from app.retrieval.reranker import rerank_scores
from app.services.access import readable, readable_version_ids


@dataclass(frozen=True)
class Strategy:
    key: str
    label: str
    lexical: bool
    fusion: str  # none | weighted | rrf
    rerank: bool


STRATEGIES = {
    s.key: s
    for s in (
        Strategy("dense", "Vector search only", lexical=False, fusion="none", rerank=False),
        Strategy("hybrid", "Hybrid search", lexical=True, fusion="weighted", rerank=False),
        Strategy("hybrid_rerank", "Hybrid + rank fusion + reranking", lexical=True, fusion="rrf", rerank=True),
    )
}
DEFAULT_STRATEGY = "hybrid_rerank"


@dataclass
class Evidence:
    chunk_id: str
    document_id: str
    version_id: str
    version_number: int
    title: str
    file_type: str
    page_number: int
    section: str
    text: str
    score: float
    flagged: bool = False
    similarity: float = 0.0  # cosine similarity from the vector search, whatever the final ranking used
    ranks: dict = field(default_factory=dict)

    def as_dict(self) -> dict:
        return asdict(self)


@dataclass
class RetrievalResult:
    evidence: list[Evidence]
    timings: dict[str, int]
    permitted_versions: int


async def lexical_search(db: AsyncSession, scope: Scope, query: str, version_ids: list[uuid.UUID], limit: int) -> list[tuple[uuid.UUID, float]]:
    if not version_ids:
        return []
    # plainto_tsquery safely parses arbitrary input; "&" -> "|" lets a question match on most of its words.
    any_term = await db.scalar(select(func.replace(cast(func.plainto_tsquery("english", expand(query)), Text), "&", "|")))
    if not any_term:
        return []
    ts_query = func.to_tsquery("english", any_term)
    rank = func.ts_rank_cd(DocumentChunk.search_vector, ts_query, 1).label("rank")
    rows = await db.execute(
        select(DocumentChunk.id, rank)
        .where(
            DocumentChunk.organization_id == scope.organization_id,
            DocumentChunk.version_id.in_(version_ids),
            DocumentChunk.search_vector.op("@@")(ts_query),
        )
        .order_by(rank.desc(), DocumentChunk.id)
        .limit(limit)
    )
    return [(r.id, float(r.rank)) for r in rows]


async def hydrate(db: AsyncSession, scope: Scope, chunk_ids: list[uuid.UUID]) -> dict[uuid.UUID, Evidence]:
    """Load chunk text, re-applying the access rule. The vector index is never trusted to authorize."""
    if not chunk_ids:
        return {}
    rows = await db.execute(
        select(DocumentChunk, Document.title, DocumentVersion.version_number, DocumentVersion.file_type)
        .join(Document, DocumentChunk.document_id == Document.id)
        .join(DocumentVersion, DocumentChunk.version_id == DocumentVersion.id)
        .where(DocumentChunk.id.in_(chunk_ids), readable(scope))
    )
    return {
        c.id: Evidence(
            chunk_id=str(c.id), document_id=str(c.document_id), version_id=str(c.version_id), version_number=number, title=title,
            file_type=file_type, page_number=c.page_number, section=c.section, text=c.content, score=0.0, flagged=c.injection_flag,
        )
        for c, title, number, file_type in rows
    }


async def retrieve(
    db: AsyncSession, scope: Scope, query: str, *, strategy: str = DEFAULT_STRATEGY, top_k: int | None = None, candidates: int | None = None,
    document_ids: list[uuid.UUID] | None = None, version_ids: list[uuid.UUID] | None = None, department_id: uuid.UUID | None = None,
) -> RetrievalResult:
    s = get_settings()
    plan = STRATEGIES[strategy]
    top_k = top_k or s.retrieval_top_k
    candidates = max(candidates or s.retrieval_candidates, top_k)
    timings: dict[str, int] = {}
    started = time.perf_counter()

    def lap(name: str) -> None:
        nonlocal started
        now = time.perf_counter()
        timings[name] = round((now - started) * 1000)
        started = now

    with span("retrieval", strategy=strategy, top_k=top_k):
        permitted = await readable_version_ids(db, scope, document_ids=document_ids, version_ids=version_ids, department_id=department_id)
        lap("access_ms")
        if not permitted:
            return RetrievalResult([], timings, 0)

        vector = await embed_query(query)
        lap("embed_ms")
        embedder = get_embedder()
        collection = await vector_store.ensure_collection(embedder.name, embedder.dimension)
        dense = await vector_store.search(collection, vector, scope.organization_id, permitted, candidates)
        lap("dense_ms")
        lexical = await lexical_search(db, scope, query, permitted, candidates) if plan.lexical else []
        if plan.lexical:
            lap("lexical_ms")

        if plan.fusion == "rrf":
            fused = reciprocal_rank_fusion([[i for i, _ in dense], [i for i, _ in lexical]], s.rrf_k)
        elif plan.fusion == "weighted":
            fused = weighted_score_fusion(dense, lexical)
        else:
            fused = dense
        fused = fused[:candidates]
        found = await hydrate(db, scope, [i for i, _ in fused])
        cosine = dict(dense)
        dense_rank = {i: n for n, (i, _) in enumerate(dense, 1)}
        lexical_rank = {i: n for n, (i, _) in enumerate(lexical, 1)}
        ranked: list[Evidence] = []
        for position, (chunk_id, score) in enumerate(fused, 1):
            if (e := found.get(chunk_id)) is None:
                continue
            e.score = round(score, 5)
            e.similarity = round(cosine.get(chunk_id, 0.0), 4)
            e.ranks = {"dense": dense_rank.get(chunk_id), "lexical": lexical_rank.get(chunk_id), "fused": position}
            ranked.append(e)
        lap("fusion_ms")

        if plan.rerank and ranked:
            scores = await rerank_scores(query, [f"{e.title}. {e.section}. {e.text}" for e in ranked])
            for e, score in zip(ranked, scores, strict=True):
                e.score = round(score, 5)
            ranked.sort(key=lambda e: e.score, reverse=True)
            lap("rerank_ms")
        return RetrievalResult(ranked[:top_k], timings, len(permitted))
