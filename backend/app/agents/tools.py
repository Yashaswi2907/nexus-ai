"""Read-only tools the agents may call. Each takes the caller's Scope and filters by it."""

import uuid

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.deps import Scope
from app.core.text import terms
from app.db.models import Document, DocumentChunk
from app.retrieval.pipeline import Evidence, hydrate
from app.services.access import readable

_GENERIC = set(terms("document documents policy policies report reports file version versions company guide latest new old current all"))


async def find_documents(db: AsyncSession, scope: Scope, question: str, limit: int = 4) -> list[dict]:
    """Documents whose title the question refers to."""
    rows = (await db.execute(select(Document.id, Document.title).where(readable(scope), Document.current_version_id.is_not(None)).order_by(Document.title))).all()
    asked = set(terms(question))
    scored = []
    for row in rows:
        title = set(terms(row.title))
        distinctive = title - _GENERIC
        years = {t for t in title if t.isdigit() and len(t) == 4}
        if not distinctive:
            continue
        hit = distinctive & asked
        # A title counts as named when most of its distinctive words, and any year, are present.
        if len(hit) / len(distinctive) >= 0.6 and (not years or years & asked or not any(a.isdigit() and len(a) == 4 for a in asked)):
            scored.append((len(hit) / len(distinctive), len(hit), {"id": str(row.id), "title": row.title}))
    scored.sort(key=lambda s: (-s[0], -s[1], s[2]["title"]))
    return [d for _, _, d in scored[:limit]]


async def adjacent_context(db: AsyncSession, scope: Scope, evidence: Evidence) -> list[Evidence]:
    """The chunks just before and after one, when they continue the same section."""
    here = await db.get(DocumentChunk, uuid.UUID(evidence.chunk_id))
    if here is None:
        return []
    ids = await db.scalars(select(DocumentChunk.id).where(
        DocumentChunk.version_id == here.version_id, DocumentChunk.section == here.section, or_(DocumentChunk.ordinal == here.ordinal - 1, DocumentChunk.ordinal == here.ordinal + 1),
    ))
    return list((await hydrate(db, scope, list(ids))).values())


async def read_outline(db: AsyncSession, scope: Scope, document_ids: list[uuid.UUID], limit: int) -> list[Evidence]:
    """The first chunk of every section, spread evenly, for summarising whole documents."""
    out: list[Evidence] = []
    per_document = max(3, limit // max(1, len(document_ids)))
    for document_id in document_ids:
        rows = (await db.execute(
            select(DocumentChunk.id, DocumentChunk.section).join(Document, and_(Document.id == DocumentChunk.document_id, Document.current_version_id == DocumentChunk.version_id))
            .where(Document.id == document_id, readable(scope)).order_by(DocumentChunk.ordinal)
        )).all()
        firsts, seen = [], set()
        title = await db.scalar(select(Document.title).where(Document.id == document_id, readable(scope)))
        body = [r for r in rows if r.section and r.section != title]  # skip the cover text when there is more
        for row in body or rows:
            if row.section not in seen:
                seen.add(row.section)
                firsts.append(row.id)
        step = max(1, len(firsts) / per_document)
        picked = [firsts[int(i * step)] for i in range(min(per_document, len(firsts)))]
        found = await hydrate(db, scope, picked)
        for chunk_id in picked:
            if chunk_id in found:
                found[chunk_id].score = 1.0
                out.append(found[chunk_id])
    return out
