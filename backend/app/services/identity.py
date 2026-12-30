"""Sessions, organizations and profile views."""

import re
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import Response
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.core.config import get_settings
from app.core.deps import load_membership
from app.core.errors import AppError
from app.core.security import create_access_token, hash_token, new_opaque_token
from app.db.models import Membership, Organization, RefreshToken, User
from app.schemas import DepartmentOut, MembershipOut, MeOut, SessionOut

COOKIE = "nexus_refresh"
COOKIE_PATH = "/api/v1/auth"


def membership_out(m: Membership) -> MembershipOut:
    return MembershipOut(
        organization_id=m.organization_id, organization_name=m.organization.name, role=m.role,
        department=DepartmentOut.model_validate(m.department) if m.department else None,
    )


async def me(db: AsyncSession, user: User, active: Membership | None) -> MeOut:
    rows = await db.scalars(
        select(Membership).options(joinedload(Membership.organization), joinedload(Membership.department))
        .where(Membership.user_id == user.id, Membership.is_active).order_by(Membership.created_at).execution_options(populate_existing=True)
    )
    memberships = [membership_out(m) for m in rows if m.organization.is_active]
    current = next((m for m in memberships if active and m.organization_id == active.organization_id), None)
    return MeOut(
        id=user.id, email=user.email, full_name=user.full_name, is_superadmin=user.is_superadmin, preferences=user.preferences, created_at=user.created_at,
        active=current, memberships=memberships,
    )


async def issue_session(db: AsyncSession, response: Response, user: User, organization_id: uuid.UUID | None, family: uuid.UUID | None = None) -> SessionOut:
    """Create an access token and rotate the refresh cookie. Commits."""
    s = get_settings()
    membership = await load_membership(db, user.id, organization_id)
    active_id = membership.organization_id if membership else None
    refresh = new_opaque_token()
    lifetime = timedelta(days=s.refresh_token_days)
    db.add(RefreshToken(user_id=user.id, organization_id=active_id, family_id=family or uuid.uuid4(), token_hash=hash_token(refresh), expires_at=datetime.now(UTC) + lifetime))
    await db.commit()
    response.set_cookie(COOKIE, refresh, max_age=int(lifetime.total_seconds()), path=COOKIE_PATH, httponly=True, secure=s.cookie_secure, samesite="strict")
    token, expires = create_access_token(user.id, active_id)
    return SessionOut(access_token=token, expires_in=expires, user=await me(db, user, membership))


async def rotate_session(db: AsyncSession, response: Response, token: str | None) -> SessionOut:
    expired = AppError(401, "session_expired", "Your session has ended. Sign in again.")
    if not token:
        raise expired
    row = await db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_token(token)).with_for_update())
    now = datetime.now(UTC)
    if row is None or row.expires_at <= now:
        raise expired
    if row.revoked_at is not None:
        # Two tabs refreshing at the same moment is normal. Reuse later than that means the cookie was copied.
        if now - row.revoked_at > timedelta(seconds=15):
            await revoke_family(db, row.family_id)
            await db.commit()
            raise expired
        if not await db.scalar(select(RefreshToken.id).where(RefreshToken.family_id == row.family_id, RefreshToken.revoked_at.is_(None)).limit(1)):
            raise expired
    user = await db.get(User, row.user_id)
    if user is None or not user.is_active:
        raise expired
    row.revoked_at = row.revoked_at or now
    return await issue_session(db, response, user, row.organization_id, row.family_id)


async def revoke_family(db: AsyncSession, family_id: uuid.UUID) -> None:
    await db.execute(update(RefreshToken).where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None)).values(revoked_at=datetime.now(UTC)))


async def revoke_user_sessions(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(update(RefreshToken).where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None)).values(revoked_at=datetime.now(UTC) - timedelta(minutes=1)))


async def create_organization(db: AsyncSession, owner: User, name: str, *, is_demo: bool = False) -> tuple[Organization, Membership]:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:120] or "organization"
    taken = await db.scalar(select(Organization.id).where(Organization.slug == base))
    organization = Organization(id=uuid.uuid4(), name=name, slug=f"{base}-{secrets.token_hex(3)}" if taken else base, is_demo=is_demo, settings={})
    db.add(organization)
    await db.flush()
    membership = Membership(organization_id=organization.id, user_id=owner.id, role="org_admin")
    db.add(membership)
    await db.flush()
    return organization, membership
