"""extract -> clean -> chunk -> embed -> index, with every stage recorded on the version."""

import asyncio
import logging
import time
import uuid

from sqlalchemy import delete, func, select, update

from app.agents.guard import looks_like_injection
from app.db.models import Document, DocumentChunk, DocumentPage, DocumentVersion
from app.db.session import session_factory
from app.ingestion.chunking import chunk_pages
from app.ingestion.parsers import ParseError, parse
from app.observability.tracing import span
from app.retrieval import vector_store
from app.retrieval.embeddings import embed_texts, get_embedder
from app.services import storage

log = logging.getLogger("nexus.ingestion")


async def _set(version_id: uuid.UUID, **values) -> None:
    async with session_factory()() as db:
        await db.execute(update(DocumentVersion).where(DocumentVersion.id == version_id).values(**values))
        await db.commit()


async def fail(version_id: uuid.UUID, message: str) -> None:
    await _set(version_id, status="failed", stage="failed", error=message[:1000])


async def ingest(version_id: uuid.UUID) -> None:
    """Idempotent: running it again replaces the version's pages, chunks and vectors."""
    started = time.perf_counter()
    async with session_factory()() as db:
        version = await db.get(DocumentVersion, version_id)
        if version is None:
            return  # deleted while waiting in the queue
        document = await db.get(Document, version.document_id)
        kind, key, title, organization_id = version.file_type, version.storage_key, document.title, version.organization_id
        document_id, live = document.id, document.current_version_id == version_id
    if not live:
        await _set(version_id, status="processing", error=None)

    with span("ingest", version_id=version_id, file_type=kind):
        await _set(version_id, stage="extracting")
        try:
            data = await storage.read(key)
        except FileNotFoundError:
            raise ParseError("The stored file is missing. Upload it again as a new version.") from None
        pages = await asyncio.to_thread(parse, kind, data)

        await _set(version_id, stage="chunking")
        chunks = await asyncio.to_thread(chunk_pages, pages)

        await _set(version_id, stage="embedding")
        headings = [f"{title} > {c.section}"[:700] if c.section else title for c in chunks]
        vectors = await embed_texts([f"{h}\n{c.content}" for h, c in zip(headings, chunks, strict=True)])

        await _set(version_id, stage="indexing")
        embedder = get_embedder()
        collection = await vector_store.ensure_collection(embedder.name, embedder.dimension)
        rows = [
            DocumentChunk(
                id=uuid.uuid4(), organization_id=organization_id, document_id=document_id, version_id=version_id, ordinal=c.ordinal,
                page_number=c.page_number, section=c.section, heading_path=h, content=c.content, token_count=c.token_count,
                injection_flag=looks_like_injection(c.content),
            )
            for c, h in zip(chunks, headings, strict=True)
        ]
        await vector_store.delete_version(version_id)
        await vector_store.upsert(collection, [
            (r.id, v, {"organization_id": str(organization_id), "document_id": str(document_id), "version_id": str(version_id), "page_number": r.page_number, "section": r.section})
            for r, v in zip(rows, vectors, strict=True)
        ])
        async with session_factory()() as db:
            await db.execute(delete(DocumentChunk).where(DocumentChunk.version_id == version_id))
            await db.execute(delete(DocumentPage).where(DocumentPage.version_id == version_id))
            if await db.scalar(select(func.count()).select_from(DocumentVersion).where(DocumentVersion.id == version_id)) == 0:
                await vector_store.delete_version(version_id)  # deleted while it was being processed
                return
            db.add_all(DocumentPage(version_id=version_id, page_number=p.number, blocks=p.blocks) for p in pages)
            db.add_all(rows)
            await db.execute(update(DocumentVersion).where(DocumentVersion.id == version_id).values(
                status="ready", stage="ready", error=None, page_count=len(pages), chunk_count=len(rows), flagged_chunks=sum(r.injection_flag for r in rows),
                embedding_model=embedder.name, processing_ms=round((time.perf_counter() - started) * 1000),
            ))
            newest = await db.scalar(
                select(DocumentVersion.id).where(DocumentVersion.document_id == document_id, (DocumentVersion.status == "ready") | (DocumentVersion.id == version_id))
                .order_by(DocumentVersion.version_number.desc()).limit(1)
            )
            await db.execute(update(Document).where(Document.id == document_id).values(current_version_id=newest))
            await db.commit()
    log.info("indexed", extra={"version_id": str(version_id), "chunks": len(rows), "pages": len(pages)})
