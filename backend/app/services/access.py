"""The single definition of who may read and manage a document.

Listing, search, chat, comparison, downloads and tools all go through these
functions, so there is exactly one place where tenant isolation can be wrong."""

import uuid

from sqlalchemy import ColumnElement, and_, exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.deps import Scope
from app.core.errors import not_found
from app.db.models import Document, DocumentPermission, DocumentVersion


def readable(scope: Scope) -> ColumnElement[bool]:
    in_org = Document.organization_id == scope.organization_id
    if scope.is_admin:
        return in_org
    grants = [DocumentPermission.user_id == scope.user_id]
    ways = [Document.access_level == "organization", Document.uploaded_by == scope.user_id]
    if scope.department_id:
        grants.append(DocumentPermission.department_id == scope.department_id)
        ways.append(and_(Document.access_level == "department", Document.department_id == scope.department_id))
        if scope.role == "department_manager":
            ways.append(Document.department_id == scope.department_id)
    ways.append(exists().where(DocumentPermission.document_id == Document.id, or_(*grants)))
    return and_(in_org, or_(*ways))


def can_manage(scope: Scope, document: Document) -> bool:
    if document.organization_id != scope.organization_id:
        return False
    if scope.is_admin or document.uploaded_by == scope.user_id:
        return True
    return scope.role == "department_manager" and scope.department_id is not None and document.department_id == scope.department_id


async def get_readable_document(db: AsyncSession, scope: Scope, document_id: uuid.UUID) -> Document:
    query = (
        select(Document)
        .options(selectinload(Document.versions), selectinload(Document.department), selectinload(Document.uploader))
        .where(Document.id == document_id, readable(scope))
        .execution_options(populate_existing=True)
    )
    document = await db.scalar(query)
    if document is None:
        raise not_found("Document")
    return document


async def readable_version_ids(
    db: AsyncSession, scope: Scope, *, document_ids: list[uuid.UUID] | None = None, version_ids: list[uuid.UUID] | None = None,
    department_id: uuid.UUID | None = None,
) -> list[uuid.UUID]:
    """Versions this caller may retrieve from: current ones, unless specific versions are named."""
    query = select(DocumentVersion.id).join(Document, DocumentVersion.document_id == Document.id).where(readable(scope), DocumentVersion.status == "ready")
    if version_ids:
        query = query.where(DocumentVersion.id.in_(version_ids))
    else:
        query = query.where(DocumentVersion.id == Document.current_version_id)
    if document_ids:
        query = query.where(Document.id.in_(document_ids))
    if department_id:
        query = query.where(Document.department_id == department_id)
    return list((await db.scalars(query)).all())
