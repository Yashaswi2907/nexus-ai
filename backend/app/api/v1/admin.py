"""Organization administration, plus the platform console for super admins."""

import csv
import io
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import joinedload

from app.agents.llm import installed_models
from app.core.config import get_settings
from app.core.deps import DB, ManagerOrAdmin, Member, OrgAdmin, SuperAdmin
from app.core.errors import bad_request, conflict, forbidden, not_found
from app.core.security import hash_token, new_opaque_token
from app.db.models import AuditLog, Department, Document, Invitation, Membership, Organization, User
from app.retrieval.pipeline import DEFAULT_STRATEGY, STRATEGIES
from app.schemas import ActivePatch, DepartmentIn, InvitationIn, MemberPatch, OrganizationPatch, Page
from app.services import analytics, audit, health

router = APIRouter()
Days = Annotated[int, Query(ge=1, le=90)]


def reader_zone(tz: Annotated[str, Query(max_length=64, description="IANA time zone used to group days")] = "UTC") -> ZoneInfo:
    try:
        return ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        raise bad_request("unknown_time_zone", "That time zone isn't recognised.") from None


Zone = Annotated[ZoneInfo, Depends(reader_zone)]

ROLE_GUIDE = [
    {"role": "org_admin", "label": "Organization admin", "summary": "Runs the workspace.", "can": ["Read and manage every document", "Manage people, departments and roles", "Share documents with everyone", "See audit logs, monitoring and evaluations", "Choose the language model"]},
    {"role": "department_manager", "label": "Department manager", "summary": "Looks after one department's documents.", "can": ["Read and manage documents in their department", "Upload to their department", "See the people in their department"]},
    {"role": "employee", "label": "Employee", "summary": "Asks questions and adds their own documents.", "can": ["Read documents shared with everyone, their department or them", "Upload documents for themselves or their department", "Keep private conversations"]},
]


@router.get("/analytics/overview", tags=["analytics"])
async def analytics_overview(principal: Member, db: DB, zone: Zone, days: Days = 30) -> dict:
    return await analytics.overview(db, principal.scope, days, zone)


@router.get("/admin/overview", tags=["admin"])
async def admin_overview(principal: OrgAdmin, db: DB) -> dict:
    org = principal.membership.organization
    recent = await db.scalars(select(AuditLog).where(AuditLog.organization_id == org.id).order_by(AuditLog.created_at.desc()).limit(8))
    return {
        "organization": {"id": str(org.id), "name": org.name, "is_demo": org.is_demo, "created_at": org.created_at}, "summary": await analytics.organization_summary(db, org.id),
        "recent_activity": [_audit_out(a) for a in recent],
    }


@router.get("/admin/settings", tags=["admin"])
async def read_settings(principal: OrgAdmin) -> dict:
    org, s = principal.membership.organization, get_settings()
    models = await installed_models(max_age=0)
    return {
        "name": org.name, "llm_model": org.settings.get("llm_model") or s.llm_model, "default_model": s.llm_model, "strategy": org.settings.get("strategy") or DEFAULT_STRATEGY,
        "top_k": org.settings.get("top_k") or s.retrieval_top_k, "strategies": [{"key": x.key, "label": x.label} for x in STRATEGIES.values()],
        "ollama_reachable": models is not None, "installed_models": [m["name"] for m in models or []], "embedding_model": s.embedding_model, "reranker_model": s.reranker_model,
    }


@router.patch("/admin/settings", tags=["admin"])
async def update_settings(body: OrganizationPatch, request: Request, principal: OrgAdmin, db: DB) -> dict:
    org = principal.membership.organization
    changes = body.model_dump(exclude_none=True)
    if "name" in changes:
        org.name = changes.pop("name")
    org.settings = {**org.settings, **changes}
    audit.record(db, request, "organization.settings_changed", user=principal.user, organization_id=org.id, resource_type="organization", resource_id=org.id, summary=", ".join(body.model_dump(exclude_none=True)))
    await db.commit()
    return await read_settings(principal)


# --- people ---


def _member_out(m: Membership) -> dict:
    return {
        "id": str(m.id), "user_id": str(m.user_id), "full_name": m.user.full_name, "email": m.user.email, "role": m.role, "is_active": m.is_active,
        "department": {"id": str(m.department_id), "name": m.department.name} if m.department else None, "last_login_at": m.user.last_login_at, "joined_at": m.created_at,
    }


@router.get("/admin/users", tags=["admin"])
async def list_users(principal: ManagerOrAdmin, db: DB, q: Annotated[str | None, Query(max_length=200)] = None, page: Annotated[int, Query(ge=1)] = 1, page_size: Annotated[int, Query(ge=1, le=100)] = 25) -> Page[dict]:
    query = select(Membership).join(User, User.id == Membership.user_id).where(Membership.organization_id == principal.scope.organization_id)
    if not principal.scope.is_admin:  # managers see their own department only
        query = query.where(Membership.department_id == principal.scope.department_id, Membership.department_id.is_not(None))
    if q:
        query = query.where(or_(User.full_name.icontains(q, autoescape=True), User.email.icontains(q, autoescape=True)))
    total = await db.scalar(select(func.count()).select_from(query.subquery()))
    rows = await db.scalars(query.options(joinedload(Membership.user), joinedload(Membership.department)).order_by(User.full_name).offset((page - 1) * page_size).limit(page_size))
    return Page(items=[_member_out(m) for m in rows], total=total or 0, page=page, page_size=page_size)


async def _check_department(db, organization_id: uuid.UUID, department_id: uuid.UUID | None) -> None:
    if department_id and not await db.scalar(select(Department.id).where(Department.id == department_id, Department.organization_id == organization_id)):
        raise bad_request("unknown_department", "That department doesn't exist in your organization.")


@router.patch("/admin/users/{membership_id}", tags=["admin"])
async def update_user(membership_id: uuid.UUID, body: MemberPatch, request: Request, principal: OrgAdmin, db: DB) -> dict:
    org_id = principal.scope.organization_id
    # Lock the admins so two simultaneous changes can't leave the organization without one.
    admins = (await db.scalars(select(Membership.id).where(Membership.organization_id == org_id, Membership.role == "org_admin", Membership.is_active).with_for_update())).all()
    member = await db.scalar(select(Membership).options(joinedload(Membership.user), joinedload(Membership.department)).where(Membership.id == membership_id, Membership.organization_id == org_id))
    if member is None:
        raise not_found("Person")
    changes = body.model_dump(exclude_unset=True)
    loses_admin = member.id in admins and (changes.get("role", "org_admin") != "org_admin" or changes.get("is_active") is False)
    if loses_admin and len(admins) == 1:
        raise conflict("last_admin", "This is the only admin. Make someone else an admin first.")
    if changes.get("is_active") is False and member.user_id == principal.user.id:
        raise forbidden("You can't deactivate your own access.")
    if "department_id" in changes:
        await _check_department(db, org_id, changes["department_id"])
        member.department_id = changes["department_id"]
    if changes.get("role"):
        member.role = changes["role"]
    if changes.get("is_active") is not None:
        member.is_active = changes["is_active"]
    audit.record(db, request, "user.updated", user=principal.user, organization_id=org_id, resource_type="user", resource_id=member.user_id, summary=f"{member.user.email}: {', '.join(f'{k}={v}' for k, v in changes.items() if k != 'department_id') or 'department'}")
    await db.commit()
    member = await db.scalar(select(Membership).options(joinedload(Membership.user), joinedload(Membership.department)).where(Membership.id == membership_id).execution_options(populate_existing=True))
    return _member_out(member)


@router.get("/admin/roles", tags=["admin"])
async def list_roles(principal: ManagerOrAdmin, db: DB) -> list[dict]:
    counts = dict((await db.execute(select(Membership.role, func.count()).where(Membership.organization_id == principal.scope.organization_id, Membership.is_active).group_by(Membership.role))).tuples().all())
    return [{**r, "people": counts.get(r["role"], 0)} for r in ROLE_GUIDE]


@router.get("/admin/invitations", tags=["admin"])
async def list_invitations(principal: OrgAdmin, db: DB) -> list[dict]:
    rows = await db.scalars(select(Invitation).where(Invitation.organization_id == principal.scope.organization_id, Invitation.accepted_at.is_(None), Invitation.expires_at > func.now()).order_by(Invitation.created_at.desc()))
    return [{"id": str(i.id), "email": i.email, "role": i.role, "expires_at": i.expires_at} for i in rows]


@router.post("/admin/invitations", status_code=201, tags=["admin"])
async def invite(body: InvitationIn, request: Request, principal: OrgAdmin, db: DB) -> dict:
    """Someone with an account is added at once. Anyone else gets a link, shown only in this response."""
    org_id, email = principal.scope.organization_id, body.email.lower()
    await _check_department(db, org_id, body.department_id)
    user = await db.scalar(select(User).where(User.email == email))
    if user:
        if await db.scalar(select(Membership.id).where(Membership.organization_id == org_id, Membership.user_id == user.id)):
            raise conflict("already_member", "This person is already in your organization.")
        db.add(Membership(organization_id=org_id, user_id=user.id, role=body.role, department_id=body.department_id))
        token = None
    else:
        await db.execute(update(Invitation).where(Invitation.organization_id == org_id, Invitation.email == email, Invitation.accepted_at.is_(None)).values(expires_at=func.now()))
        token = new_opaque_token()
        db.add(Invitation(organization_id=org_id, email=email, role=body.role, department_id=body.department_id, token_hash=hash_token(token), expires_at=datetime.now(UTC) + timedelta(days=7), invited_by=principal.user.id))
    audit.record(db, request, "user.invited", user=principal.user, organization_id=org_id, resource_type="user", summary=f"{email} as {body.role}")
    await db.commit()
    return {"email": email, "added": token is None, "invitation_token": token}


@router.delete("/admin/invitations/{invitation_id}", status_code=204, tags=["admin"])
async def cancel_invitation(invitation_id: uuid.UUID, request: Request, principal: OrgAdmin, db: DB) -> None:
    invitation = await db.scalar(select(Invitation).where(Invitation.id == invitation_id, Invitation.organization_id == principal.scope.organization_id))
    if invitation is None:
        raise not_found("Invitation")
    audit.record(db, request, "user.invitation_cancelled", user=principal.user, organization_id=principal.scope.organization_id, summary=invitation.email)
    await db.delete(invitation)
    await db.commit()


# --- departments ---


@router.get("/admin/departments", tags=["admin"])
async def departments(principal: OrgAdmin, db: DB) -> list[dict]:
    people = select(func.count()).where(Membership.department_id == Department.id, Membership.is_active).correlate(Department).scalar_subquery()
    files = select(func.count()).where(Document.department_id == Department.id).correlate(Department).scalar_subquery()
    rows = await db.execute(select(Department, people, files).where(Department.organization_id == principal.scope.organization_id).order_by(Department.name))
    return [{"id": str(d.id), "name": d.name, "description": d.description, "people": p, "documents": f} for d, p, f in rows]


async def _unique_department(db, org_id: uuid.UUID, name: str, ignore: uuid.UUID | None = None) -> None:
    query = select(Department.id).where(Department.organization_id == org_id, func.lower(Department.name) == name.lower())
    if ignore:
        query = query.where(Department.id != ignore)
    if await db.scalar(query):
        raise conflict("department_exists", "A department with this name already exists.")


@router.post("/admin/departments", status_code=201, tags=["admin"])
async def create_department(body: DepartmentIn, request: Request, principal: OrgAdmin, db: DB) -> dict:
    org_id = principal.scope.organization_id
    await _unique_department(db, org_id, body.name)
    department = Department(id=uuid.uuid4(), organization_id=org_id, name=body.name, description=body.description)
    db.add(department)
    audit.record(db, request, "department.created", user=principal.user, organization_id=org_id, resource_type="department", resource_id=department.id, summary=body.name)
    await db.commit()
    return {"id": str(department.id), "name": department.name, "description": department.description, "people": 0, "documents": 0}


async def _department(db, principal, department_id: uuid.UUID) -> Department:
    department = await db.scalar(select(Department).where(Department.id == department_id, Department.organization_id == principal.scope.organization_id))
    if department is None:
        raise not_found("Department")
    return department


@router.patch("/admin/departments/{department_id}", tags=["admin"])
async def update_department(department_id: uuid.UUID, body: DepartmentIn, request: Request, principal: OrgAdmin, db: DB) -> dict:
    department = await _department(db, principal, department_id)
    await _unique_department(db, principal.scope.organization_id, body.name, department_id)
    department.name, department.description = body.name, body.description
    audit.record(db, request, "department.updated", user=principal.user, organization_id=principal.scope.organization_id, resource_type="department", resource_id=department_id, summary=body.name)
    await db.commit()
    return {"id": str(department.id), "name": department.name, "description": department.description}


@router.delete("/admin/departments/{department_id}", status_code=204, tags=["admin"])
async def delete_department(department_id: uuid.UUID, request: Request, principal: OrgAdmin, db: DB) -> None:
    department = await _department(db, principal, department_id)
    # Its documents would otherwise become unreachable, so they fall back to restricted, never to wider access.
    await db.execute(update(Document).where(Document.department_id == department_id, Document.access_level == "department").values(access_level="restricted"))
    audit.record(db, request, "department.deleted", user=principal.user, organization_id=principal.scope.organization_id, resource_type="department", resource_id=department_id, summary=department.name)
    await db.delete(department)
    await db.commit()


# --- audit, monitoring, health ---


def _audit_out(a: AuditLog) -> dict:
    return {
        "id": str(a.id), "action": a.action, "actor": a.actor_email, "resource_type": a.resource_type, "resource_id": a.resource_id, "summary": a.summary,
        "ip_address": a.ip_address, "request_id": a.request_id, "created_at": a.created_at,
    }


def _audit_query(organization_id: uuid.UUID, action: str | None, q: str | None):
    query = select(AuditLog).where(AuditLog.organization_id == organization_id)
    if action:
        query = query.where(AuditLog.action.startswith(action, autoescape=True))
    if q:
        query = query.where(or_(AuditLog.summary.icontains(q, autoescape=True), AuditLog.actor_email.icontains(q, autoescape=True)))
    return query


@router.get("/admin/audit-logs", tags=["admin"])
async def audit_logs(
    principal: OrgAdmin, db: DB, action: Annotated[str | None, Query(max_length=80)] = None, q: Annotated[str | None, Query(max_length=200)] = None,
    page: Annotated[int, Query(ge=1)] = 1, page_size: Annotated[int, Query(ge=1, le=100)] = 30,
) -> Page[dict]:
    query = _audit_query(principal.scope.organization_id, action, q)
    total = await db.scalar(select(func.count()).select_from(query.subquery()))
    rows = await db.scalars(query.order_by(AuditLog.created_at.desc()).offset((page - 1) * page_size).limit(page_size))
    return Page(items=[_audit_out(a) for a in rows], total=total or 0, page=page, page_size=page_size)


def csv_response(rows: list[list], name: str) -> Response:
    out = io.StringIO()
    # A leading apostrophe stops spreadsheet apps from running user-supplied text as a formula.
    csv.writer(out).writerows([[f"'{c}" if isinstance(c, str) and c[:1] in ("=", "+", "-", "@") else c for c in r] for r in rows])
    return Response("\ufeff" + out.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/admin/audit-logs/export", tags=["admin"])
async def export_audit_logs(principal: OrgAdmin, db: DB, action: Annotated[str | None, Query(max_length=80)] = None, q: Annotated[str | None, Query(max_length=200)] = None) -> Response:
    rows = await db.scalars(_audit_query(principal.scope.organization_id, action, q).order_by(AuditLog.created_at.desc()).limit(10_000))
    body = [[a.created_at.isoformat(), a.action, a.actor_email or "", a.summary, a.ip_address or "", a.request_id or ""] for a in rows]
    return csv_response([["time", "action", "actor", "summary", "ip_address", "request_id"], *body], "nexus-audit-log.csv")


@router.get("/admin/monitoring", tags=["admin"])
async def org_monitoring(principal: OrgAdmin, db: DB, zone: Zone, days: Days = 7) -> dict:
    return await analytics.monitoring(db, principal.scope.organization_id, days, zone)


@router.get("/admin/health", tags=["admin"])
async def system_health(principal: OrgAdmin) -> dict:
    return await health.check()


# --- platform console ---


@router.get("/platform/overview", tags=["platform"])
async def platform_overview(principal: SuperAdmin, db: DB, zone: Zone, days: Days = 7) -> dict:
    """Counts and settings only. Super admins get no access to an organization's documents or chats."""
    people = select(func.count()).where(Membership.organization_id == Organization.id, Membership.is_active).correlate(Organization).scalar_subquery()
    files = select(func.count()).where(Document.organization_id == Organization.id).correlate(Organization).scalar_subquery()
    rows = await db.execute(select(Organization, people, files).order_by(Organization.created_at))
    return {
        "organizations": [{"id": str(o.id), "name": o.name, "is_active": o.is_active, "is_demo": o.is_demo, "people": p, "documents": f, "created_at": o.created_at} for o, p, f in rows],
        "monitoring": await analytics.monitoring(db, None, days, zone), "health": await health.check(),
    }


@router.patch("/platform/organizations/{organization_id}", tags=["platform"])
async def set_organization_active(organization_id: uuid.UUID, body: ActivePatch, request: Request, principal: SuperAdmin, db: DB) -> dict:
    organization = await db.get(Organization, organization_id)
    if organization is None:
        raise not_found("Organization")
    organization.is_active = body.is_active
    audit.record(db, request, "organization.activated" if body.is_active else "organization.suspended", user=principal.user, organization_id=organization_id, resource_type="organization", resource_id=organization_id, summary=organization.name)
    await db.commit()
    return {"id": str(organization.id), "is_active": organization.is_active}
