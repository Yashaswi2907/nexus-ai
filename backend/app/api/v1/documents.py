import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Query, Request, Response, UploadFile
from sqlalchemy import exists, func, or_, select
from sqlalchemy.orm import selectinload

from app.agents.guard import looks_like_injection
from app.core.config import get_settings
from app.core.deps import DB, Member, Principal, Scope
from app.core.errors import AppError, bad_request, forbidden, not_found
from app.db.models import (
    Department,
    Document,
    DocumentPage,
    DocumentPermission,
    DocumentVersion,
    Membership,
    User,
)
from app.ingestion.validation import MEDIA_TYPES
from app.schemas import (
    AccessLevel,
    DepartmentOut,
    DocumentDetailOut,
    DocumentOut,
    DocumentPatch,
    Page,
    PermissionIn,
    PermissionOut,
    UploadItemOut,
    VersionOut,
)
from app.services import audit, documents, storage
from app.services.access import can_manage, get_readable_document, readable

router = APIRouter(prefix="/documents", tags=["documents"])
_LOADED = (selectinload(Document.versions), selectinload(Document.department), selectinload(Document.uploader))


def document_out(document: Document, scope: Scope, detail: bool = False) -> DocumentOut:
    versions = [VersionOut.model_validate(v) for v in document.versions]
    fields = dict(
        id=document.id, title=document.title, description=document.description, access_level=document.access_level, is_demo=document.is_demo,
        department=DepartmentOut.model_validate(document.department) if document.department else None,
        uploaded_by=document.uploader.full_name if document.uploader else None, can_manage=can_manage(scope, document),
        current_version_id=document.current_version_id, latest_version=versions[0], version_count=len(versions), created_at=document.created_at, updated_at=document.updated_at,
    )
    return DocumentDetailOut(**fields, versions=versions) if detail else DocumentOut(**fields)


async def _managed(db, principal: Principal, document_id: uuid.UUID) -> Document:
    document = await get_readable_document(db, principal.scope, document_id)
    if not can_manage(principal.scope, document):
        raise forbidden("Only the uploader, the department's manager or an admin can change this document.")
    return document


def _version(document: Document, version_id: uuid.UUID | None) -> DocumentVersion:
    wanted = version_id or document.current_version_id or document.versions[0].id
    version = next((v for v in document.versions if v.id == wanted), None)
    if version is None:
        raise not_found("Document version")
    return version


async def _read_upload(file: UploadFile) -> bytes:
    limit = get_settings().max_upload_mb * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise bad_request("file_too_large", f"{file.filename} is larger than the {get_settings().max_upload_mb} MB limit.")
    return data


@router.get("")
async def list_documents(
    principal: Member, db: DB, q: Annotated[str | None, Query(max_length=200)] = None, status: Literal["queued", "processing", "ready", "failed"] | None = None,
    file_type: Literal["pdf", "docx", "txt", "csv", "xlsx"] | None = None, department_id: uuid.UUID | None = None, access_level: AccessLevel | None = None,
    sort: Literal["newest", "title"] = "newest", page: Annotated[int, Query(ge=1)] = 1, page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> Page[DocumentOut]:
    query = select(Document).where(readable(principal.scope))
    if q:
        escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        in_file = exists().where(DocumentVersion.document_id == Document.id, DocumentVersion.file_name.ilike(f"%{escaped}%"))
        query = query.where(or_(Document.title.ilike(f"%{escaped}%"), Document.description.ilike(f"%{escaped}%"), in_file))
    if department_id:
        query = query.where(Document.department_id == department_id)
    if access_level:
        query = query.where(Document.access_level == access_level)
    if status or file_type:
        latest = select(func.max(DocumentVersion.version_number)).where(DocumentVersion.document_id == Document.id).correlate(Document).scalar_subquery()
        match = exists().where(DocumentVersion.document_id == Document.id, DocumentVersion.version_number == latest)
        if status:
            match = match.where(DocumentVersion.status == status)
        if file_type:
            match = match.where(DocumentVersion.file_type == file_type)
        query = query.where(match)
    total = await db.scalar(select(func.count()).select_from(query.subquery()))
    order = (Document.title,) if sort == "title" else (Document.created_at.desc(), Document.id)
    rows = await db.scalars(query.options(*_LOADED).order_by(*order).offset((page - 1) * page_size).limit(page_size))
    return Page(items=[document_out(d, principal.scope) for d in rows], total=total or 0, page=page, page_size=page_size)


@router.post("/upload", status_code=207)
async def upload_documents(
    request: Request, principal: Member, db: DB, files: Annotated[list[UploadFile], File()], access_level: Annotated[AccessLevel, Form()] = "restricted",
    department_id: Annotated[uuid.UUID | None, Form()] = None,
) -> list[UploadItemOut]:
    """Accept several files. Each succeeds or fails on its own, so one bad file doesn't block the rest."""
    limit = get_settings().max_files_per_upload
    if len(files) > limit:
        raise bad_request("too_many_files", f"Upload at most {limit} files at a time.")
    await documents.resolve_placement(db, principal.scope, access_level, department_id)
    scope, results = principal.scope, []
    for file in files:
        name = file.filename or "document"
        try:
            document, version = await documents.add_file(
                db, scope, file_name=name, data=await _read_upload(file), access_level=access_level, department_id=department_id,
            )
            audit.record(db, request, "document.uploaded", user=principal.user, organization_id=scope.organization_id, resource_type="document", resource_id=document.id, summary=document.title)
            await db.commit()
            document = await get_readable_document(db, scope, document.id)
            results.append(UploadItemOut(file_name=name, ok=True, document=document_out(document, scope)))
        except AppError as exc:
            await db.rollback()
            await db.refresh(principal.user)  # a rollback expires everything loaded so far
            results.append(UploadItemOut(file_name=name, ok=False, error={"code": exc.code, "message": exc.message, "details": exc.details}))
    return results


@router.get("/{document_id}")
async def read_document(document_id: uuid.UUID, principal: Member, db: DB) -> DocumentDetailOut:
    return document_out(await get_readable_document(db, principal.scope, document_id), principal.scope, detail=True)


@router.patch("/{document_id}")
async def update_document(document_id: uuid.UUID, body: DocumentPatch, request: Request, principal: Member, db: DB) -> DocumentDetailOut:
    document = await _managed(db, principal, document_id)
    changes = body.model_dump(exclude_unset=True)
    if "access_level" in changes or "department_id" in changes:
        level = changes.get("access_level") or document.access_level
        department = changes["department_id"] if "department_id" in changes else document.department_id
        document.department_id = await documents.resolve_placement(db, principal.scope, level, department)
        document.access_level = level
    if changes.get("description") is not None:
        document.description = changes["description"]
    if changes.get("title") and changes["title"] != document.title:
        document.title = changes["title"]
        await documents.reindex(db, document)  # titles are part of what is searched
    audit.record(db, request, "document.updated", user=principal.user, organization_id=principal.scope.organization_id, resource_type="document", resource_id=document.id, summary=f"{document.title}: {', '.join(changes)}")
    await db.commit()
    return document_out(await get_readable_document(db, principal.scope, document_id), principal.scope, detail=True)


@router.delete("/{document_id}", status_code=204)
async def delete_document(document_id: uuid.UUID, request: Request, principal: Member, db: DB) -> None:
    document = await _managed(db, principal, document_id)
    audit.record(db, request, "document.deleted", user=principal.user, organization_id=principal.scope.organization_id, resource_type="document", resource_id=document.id, summary=document.title)
    keys = await documents.delete_document(db, document)
    await db.commit()
    for key in keys:
        await storage.delete(key)


@router.post("/{document_id}/versions", status_code=201)
async def upload_version(document_id: uuid.UUID, request: Request, principal: Member, db: DB, file: Annotated[UploadFile, File()]) -> DocumentDetailOut:
    document = await _managed(db, principal, document_id)
    _, version = await documents.add_file(db, principal.scope, file_name=file.filename, data=await _read_upload(file), document=document)
    audit.record(db, request, "document.version_uploaded", user=principal.user, organization_id=principal.scope.organization_id, resource_type="document", resource_id=document.id, summary=f"{document.title}, version {version.version_number}")
    await db.commit()
    return document_out(await get_readable_document(db, principal.scope, document_id), principal.scope, detail=True)


@router.post("/{document_id}/reindex", status_code=202)
async def reindex_document(document_id: uuid.UUID, request: Request, principal: Member, db: DB) -> dict:
    document = await _managed(db, principal, document_id)
    queued = await documents.reindex(db, document)
    audit.record(db, request, "document.reindexed", user=principal.user, organization_id=principal.scope.organization_id, resource_type="document", resource_id=document.id, summary=document.title)
    await db.commit()
    return {"queued": queued}


@router.get("/{document_id}/content")
async def read_content(document_id: uuid.UUID, principal: Member, db: DB, version_id: uuid.UUID | None = None, page: Annotated[int, Query(ge=1)] = 1, page_size: Annotated[int, Query(ge=1, le=20)] = 5) -> dict:
    """Extracted text for the preview, exactly as the search index sees it."""
    version = _version(await get_readable_document(db, principal.scope, document_id), version_id)
    rows = await db.scalars(select(DocumentPage).where(DocumentPage.version_id == version.id).order_by(DocumentPage.page_number).offset((page - 1) * page_size).limit(page_size))
    pages = [{"page_number": r.page_number, "blocks": [{**b, "flagged": looks_like_injection(b["text"])} for b in r.blocks]} for r in rows]
    return {"version_id": str(version.id), "version_number": version.version_number, "pages": pages, "total_pages": version.page_count, "page": page, "page_size": page_size}


@router.get("/{document_id}/download")
async def download(document_id: uuid.UUID, request: Request, principal: Member, db: DB, version_id: uuid.UUID | None = None) -> Response:
    document = await get_readable_document(db, principal.scope, document_id)
    version = _version(document, version_id)
    try:
        data = await storage.read(version.storage_key)
    except FileNotFoundError:
        raise not_found("The stored file") from None
    audit.record(db, request, "document.downloaded", user=principal.user, organization_id=principal.scope.organization_id, resource_type="document", resource_id=document.id, summary=f"{document.title}, version {version.version_number}")
    await db.commit()
    ascii_name = version.file_name.encode("ascii", "replace").decode().replace("?", "_").replace('"', "")
    return Response(data, media_type=MEDIA_TYPES[version.file_type], headers={
        "Content-Disposition": f'attachment; filename="{ascii_name}"', "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "private, no-store",
    })


# --- individual permissions ---


@router.get("/{document_id}/permissions")
async def list_permissions(document_id: uuid.UUID, principal: Member, db: DB) -> list[PermissionOut]:
    await _managed(db, principal, document_id)
    rows = await db.execute(
        select(DocumentPermission, User, Department).outerjoin(User, DocumentPermission.user_id == User.id).outerjoin(Department, DocumentPermission.department_id == Department.id)
        .where(DocumentPermission.document_id == document_id).order_by(DocumentPermission.created_at)
    )
    return [
        PermissionOut(id=p.id, kind="user", name=u.full_name, email=u.email) if u else PermissionOut(id=p.id, kind="department", name=d.name) for p, u, d in rows
    ]


@router.post("/{document_id}/permissions", status_code=201)
async def grant_permission(document_id: uuid.UUID, body: PermissionIn, request: Request, principal: Member, db: DB) -> dict:
    document = await _managed(db, principal, document_id)
    if (body.user_id is None) == (body.department_id is None):
        raise bad_request("one_grantee", "Choose one person or one department.")
    org = principal.scope.organization_id
    if body.user_id:
        name = await db.scalar(select(User.full_name).join(Membership, Membership.user_id == User.id).where(User.id == body.user_id, Membership.organization_id == org, Membership.is_active))
    else:
        name = await db.scalar(select(Department.name).where(Department.id == body.department_id, Department.organization_id == org))
    if name is None:
        raise bad_request("unknown_grantee", "That person or department isn't in your organization.")
    already = await db.scalar(select(DocumentPermission.id).where(
        DocumentPermission.document_id == document_id,
        DocumentPermission.user_id == body.user_id if body.user_id else DocumentPermission.department_id == body.department_id,
    ))
    if already:
        return {"id": str(already)}
    grant = DocumentPermission(id=uuid.uuid4(), document_id=document_id, user_id=body.user_id, department_id=body.department_id, granted_by=principal.user.id)
    db.add(grant)
    audit.record(db, request, "document.access_granted", user=principal.user, organization_id=org, resource_type="document", resource_id=document_id, summary=f"{document.title}: {name}")
    await db.commit()
    return {"id": str(grant.id)}


@router.delete("/{document_id}/permissions/{permission_id}", status_code=204)
async def revoke_permission(document_id: uuid.UUID, permission_id: uuid.UUID, request: Request, principal: Member, db: DB) -> None:
    document = await _managed(db, principal, document_id)
    grant = await db.scalar(select(DocumentPermission).where(DocumentPermission.id == permission_id, DocumentPermission.document_id == document_id))
    if grant is None:
        raise not_found("Permission")
    await db.delete(grant)
    audit.record(db, request, "document.access_revoked", user=principal.user, organization_id=principal.scope.organization_id, resource_type="document", resource_id=document_id, summary=document.title)
    await db.commit()
