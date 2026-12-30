"""Creating, versioning, re-indexing and deleting documents."""

import hashlib
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.deps import Scope
from app.core.errors import bad_request, conflict, forbidden
from app.db.models import Department, Document, DocumentVersion, Job
from app.ingestion.validation import safe_file_name, validate_file
from app.services import storage
from app.services.access import readable


async def resolve_placement(db: AsyncSession, scope: Scope, access_level: str, department_id: uuid.UUID | None) -> uuid.UUID | None:
    """Decide where a document may be placed, given the caller's role."""
    if access_level == "organization" and not scope.is_admin:
        raise forbidden("Only organization admins can share a document with everyone.")
    if department_id is not None:
        owner = await db.scalar(select(Department.organization_id).where(Department.id == department_id))
        if owner != scope.organization_id:
            raise bad_request("unknown_department", "That department doesn't exist in your organization.")
        if not scope.is_admin and department_id != scope.department_id:
            raise forbidden("You can only add documents to your own department.")
    if access_level == "department" and department_id is None:
        raise bad_request("department_required", "Choose a department, or change who can see this document.")
    return department_id


async def find_duplicate(db: AsyncSession, scope: Scope, digest: str) -> Document | None:
    # Limited to documents the caller can already see, so a hash can't be used to probe for hidden files.
    return await db.scalar(
        select(Document).join(DocumentVersion, DocumentVersion.document_id == Document.id)
        .where(DocumentVersion.sha256 == digest, readable(scope)).limit(1)
    )


async def add_file(
    db: AsyncSession, scope: Scope, *, file_name: str | None, data: bytes, document: Document | None = None, title: str | None = None,
    access_level: str = "restricted", department_id: uuid.UUID | None = None, description: str = "", is_demo: bool = False,
) -> tuple[Document, DocumentVersion]:
    """Store a file as a new document, or as the next version of an existing one, and queue indexing."""
    name = safe_file_name(file_name)
    kind = validate_file(name, data, get_settings().max_upload_mb * 1024 * 1024)
    digest = hashlib.sha256(data).hexdigest()
    if (existing := await find_duplicate(db, scope, digest)) is not None:
        raise conflict("duplicate_document", f'This file is already in the library as "{existing.title}".', {"document_id": str(existing.id), "title": existing.title})
    number = 1
    if document is None:
        department_id = await resolve_placement(db, scope, access_level, department_id)
        document = Document(
            id=uuid.uuid4(), organization_id=scope.organization_id, department_id=department_id, uploaded_by=scope.user_id, access_level=access_level,
            title=(title or name.rpartition(".")[0].replace("_", " ").strip() or name)[:300], description=description, is_demo=is_demo,
        )
        db.add(document)
    else:
        await db.execute(select(Document.id).where(Document.id == document.id).with_for_update())
        number = 1 + (await db.scalar(select(func.max(DocumentVersion.version_number)).where(DocumentVersion.document_id == document.id)) or 0)
    version_id = uuid.uuid4()
    version = DocumentVersion(
        id=version_id, document_id=document.id, organization_id=scope.organization_id, version_number=number, file_name=name, file_type=kind,
        file_size=len(data), sha256=digest, storage_key=storage.new_key(scope.organization_id, version_id, kind), created_by=scope.user_id,
    )
    await storage.save(version.storage_key, data)
    await db.flush()
    db.add(version)
    await db.flush()
    enqueue(db, "ingest", scope.organization_id, version_id=str(version.id))
    return document, version


def enqueue(db: AsyncSession, kind: str, organization_id: uuid.UUID, **payload) -> None:
    db.add(Job(kind=kind, organization_id=organization_id, payload=payload))


async def reindex(db: AsyncSession, document: Document) -> int:
    queued = 0
    for version in document.versions:
        if version.status in ("ready", "failed"):
            version.stage, version.error = "queued", None
            if version.id != document.current_version_id:
                version.status = "queued"  # the current version stays searchable while it is rebuilt
            enqueue(db, "ingest", document.organization_id, version_id=str(version.id))
            queued += 1
    return queued


async def delete_document(db: AsyncSession, document: Document) -> list[str]:
    """Remove the records. Returns storage keys to delete once the transaction has committed."""
    keys = [v.storage_key for v in document.versions]
    for version in document.versions:
        enqueue(db, "delete_vectors", document.organization_id, version_id=str(version.id))
    await db.delete(document)
    return keys
