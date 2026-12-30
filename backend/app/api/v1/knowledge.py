"""Search and document comparison."""

import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from app.agents.guard import sanitize
from app.core.deps import DB, Member
from app.core.errors import bad_request
from app.core.rate_limit import rate_limit
from app.db.models import Department
from app.retrieval.pipeline import retrieve
from app.schemas import CompareIn, DepartmentOut, SearchHit, SearchIn, SearchOut
from app.services import audit
from app.services.access import get_readable_document
from app.services.compare import compare_versions

router = APIRouter(tags=["knowledge"])


@router.post("/search", dependencies=[Depends(rate_limit("chat"))])
async def search(body: SearchIn, principal: Member, db: DB) -> SearchOut:
    result = await retrieve(
        db, principal.scope, body.query, strategy=body.strategy, top_k=body.top_k, candidates=max(24, body.top_k * 2),
        document_ids=body.document_ids or None, department_id=body.department_id,
    )
    hits = [SearchHit(**{k: v for k, v in e.as_dict().items() if k in SearchHit.model_fields} | {"text": sanitize(e.text)}) for e in result.evidence]
    if body.strategy == "hybrid_rerank":
        hits = [h for h in hits if h.score >= 0.005]  # drop candidates the reranker rejected outright
    return SearchOut(query=body.query, strategy=body.strategy, hits=hits, timings=result.timings, searched_documents=result.permitted_versions)


@router.post("/compare")
async def compare(body: CompareIn, request: Request, principal: Member, db: DB) -> dict:
    """Compare the first document with each of the others, clause by clause."""
    if body.version_ids and len(body.version_ids) != len(body.document_ids):
        raise bad_request("version_count", "Provide one version for each document.")
    chosen: list[tuple[uuid.UUID, dict]] = []
    for i, document_id in enumerate(body.document_ids):
        document = await get_readable_document(db, principal.scope, document_id)
        wanted = body.version_ids[i] if body.version_ids else document.current_version_id
        version = next((v for v in document.versions if v.id == wanted and v.status == "ready"), None)
        if version is None:
            raise bad_request("not_ready", f'"{document.title}" is still being processed. Try again when it is ready.')
        chosen.append((version.id, {
            "document_id": str(document.id), "version_id": str(version.id), "title": document.title, "version_number": version.version_number, "file_type": version.file_type,
        }))
    if len({v for v, _ in chosen}) != len(chosen):
        raise bad_request("same_version", "Choose two different documents or versions.")
    base_id, base = chosen[0]
    comparisons = [{"target": info, **await compare_versions(db, base_id, version_id)} for version_id, info in chosen[1:]]
    audit.record(db, request, "document.compared", user=principal.user, organization_id=principal.scope.organization_id, resource_type="document", resource_id=base["document_id"], summary=" / ".join(i["title"] for _, i in chosen))
    await db.commit()
    return {"base": base, "comparisons": comparisons}


@router.get("/departments")
async def list_departments(principal: Member, db: DB) -> list[DepartmentOut]:
    rows = await db.scalars(select(Department).where(Department.organization_id == principal.scope.organization_id).order_by(Department.name))
    return [DepartmentOut.model_validate(d) for d in rows]
