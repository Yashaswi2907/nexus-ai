from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, Request, Response
from sqlalchemy import func, select

from app.core.config import get_settings
from app.core.deps import DB, CurrentUser, load_membership
from app.core.errors import AppError, bad_request, conflict, not_found
from app.core.rate_limit import enforce, rate_limit
from app.core.security import hash_password, hash_token, verify_password
from app.db.models import Invitation, Membership, Organization, RefreshToken, User
from app.schemas import (
    LoginIn,
    MeOut,
    OrganizationIn,
    PasswordChangeIn,
    ProfileIn,
    RegisterIn,
    SessionOut,
    SwitchIn,
)
from app.services import audit, identity

router = APIRouter()
limited = Depends(rate_limit("auth"))
RefreshCookie = Annotated[str | None, Cookie(alias=identity.COOKIE)]


async def _find_invitation(db: DB, token: str) -> Invitation:
    invitation = await db.scalar(select(Invitation).where(Invitation.token_hash == hash_token(token)).with_for_update())
    if invitation is None or invitation.accepted_at or invitation.expires_at <= datetime.now(UTC):
        raise bad_request("invalid_invitation", "This invitation has expired or was already used. Ask your administrator for a new link.")
    return invitation


@router.get("/auth/invitations/{token}", tags=["auth"], dependencies=[limited])
async def view_invitation(token: str, db: DB) -> dict:
    invitation = await _find_invitation(db, token)
    organization = await db.get(Organization, invitation.organization_id)
    return {"email": invitation.email, "role": invitation.role, "organization_name": organization.name}


@router.post("/auth/register", status_code=201, tags=["auth"], dependencies=[limited])
async def register(body: RegisterIn, request: Request, response: Response, db: DB) -> SessionOut:
    email = body.email.lower()
    if await db.scalar(select(User.id).where(func.lower(User.email) == email)):
        raise conflict("email_taken", "An account with this email already exists. Sign in instead.")
    invitation = await _find_invitation(db, body.invitation_token) if body.invitation_token else None
    if invitation and invitation.email != email:
        raise bad_request("invitation_email_mismatch", "This invitation was sent to a different email address.")
    user = User(email=email, full_name=body.full_name, password_hash=hash_password(body.password), preferences={})
    db.add(user)
    await db.flush()
    organization_id = None
    if invitation:
        organization_id = invitation.organization_id
        db.add(Membership(organization_id=organization_id, user_id=user.id, role=invitation.role, department_id=invitation.department_id))
        invitation.accepted_at = datetime.now(UTC)
    audit.record(db, request, "user.registered", user=user, organization_id=organization_id, resource_type="user", resource_id=user.id)
    return await identity.issue_session(db, response, user, organization_id)


@router.post("/auth/login", tags=["auth"], dependencies=[limited])
async def login(body: LoginIn, request: Request, response: Response, db: DB) -> SessionOut:
    await enforce(f"account:{body.email.lower()}", get_settings().rate_limit_account_per_minute)
    user = await db.scalar(select(User).where(func.lower(User.email) == body.email.lower()))
    if not verify_password(body.password, user.password_hash if user else None) or not user.is_active:
        if user:
            membership = await load_membership(db, user.id, None)
            audit.record(db, request, "auth.login_failed", user=user, organization_id=membership.organization_id if membership else None)
            await db.commit()
        raise AppError(401, "invalid_credentials", "The email or password is incorrect.")
    user.last_login_at = datetime.now(UTC)
    membership = await load_membership(db, user.id, None)
    organization_id = membership.organization_id if membership else None
    audit.record(db, request, "auth.login", user=user, organization_id=organization_id)
    return await identity.issue_session(db, response, user, organization_id)


@router.post("/auth/refresh", tags=["auth"])
async def refresh(response: Response, db: DB, token: RefreshCookie = None) -> SessionOut:
    return await identity.rotate_session(db, response, token)


@router.post("/auth/logout", status_code=204, tags=["auth"])
async def logout(response: Response, db: DB, token: RefreshCookie = None) -> None:
    if token:
        row = await db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(token)))
        if row:
            await identity.revoke_family(db, row.family_id)
            await db.commit()
    response.delete_cookie(identity.COOKIE, path=identity.COOKIE_PATH)


@router.post("/auth/switch-organization", tags=["auth"])
async def switch_organization(body: SwitchIn, response: Response, principal: CurrentUser, db: DB) -> SessionOut:
    if await load_membership(db, principal.user.id, body.organization_id) is None:
        raise not_found("Organization")
    return await identity.issue_session(db, response, principal.user, body.organization_id)


@router.post("/organizations", status_code=201, tags=["organizations"])
async def create_organization(body: OrganizationIn, request: Request, response: Response, principal: CurrentUser, db: DB) -> SessionOut:
    """Create an organization, become its administrator, and switch to it."""
    organization, _ = await identity.create_organization(db, principal.user, body.name)
    audit.record(db, request, "organization.created", user=principal.user, organization_id=organization.id, resource_type="organization", resource_id=organization.id, summary=body.name)
    return await identity.issue_session(db, response, principal.user, organization.id)


@router.get("/users/me", tags=["users"])
async def read_me(principal: CurrentUser, db: DB) -> MeOut:
    return await identity.me(db, principal.user, principal.membership)


@router.patch("/users/me", tags=["users"])
async def update_me(body: ProfileIn, principal: CurrentUser, db: DB) -> MeOut:
    if body.full_name:
        principal.user.full_name = body.full_name
    if body.preferences:
        principal.user.preferences = {**principal.user.preferences, **body.preferences.model_dump(exclude_none=True)}
    await db.commit()
    return await identity.me(db, principal.user, principal.membership)


@router.post("/users/me/password", tags=["users"], dependencies=[limited])
async def change_password(body: PasswordChangeIn, request: Request, response: Response, principal: CurrentUser, db: DB) -> SessionOut:
    """Changing the password signs out every other device."""
    if not verify_password(body.current_password, principal.user.password_hash):
        raise bad_request("wrong_password", "Your current password is incorrect.")
    principal.user.password_hash = hash_password(body.new_password)
    await identity.revoke_user_sessions(db, principal.user.id)
    organization_id = principal.membership.organization_id if principal.membership else None
    audit.record(db, request, "user.password_changed", user=principal.user, organization_id=organization_id)
    return await identity.issue_session(db, response, principal.user, organization_id)
