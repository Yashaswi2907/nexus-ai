"""Authentication and authorization dependencies.

A Principal is always rebuilt from the database. Nothing about the caller's
organization, role or department is ever taken from the request body or query."""

import uuid
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.core.errors import AppError, forbidden
from app.core.security import decode_access_token
from app.db.models import Membership, User
from app.db.session import get_db

DB = Annotated[AsyncSession, Depends(get_db)]


@dataclass(frozen=True)
class Scope:
    """The access boundary handed to retrieval, tools and agents."""

    organization_id: uuid.UUID
    user_id: uuid.UUID
    role: str
    department_id: uuid.UUID | None

    @property
    def is_admin(self) -> bool:
        return self.role == "org_admin"


@dataclass(frozen=True)
class Principal:
    user: User
    membership: Membership | None

    @property
    def scope(self) -> Scope:
        if self.membership is None:
            raise AppError(403, "no_organization", "Create or join an organization first.")
        m = self.membership
        return Scope(m.organization_id, m.user_id, m.role, m.department_id)


async def load_membership(db: AsyncSession, user_id: uuid.UUID, organization_id: uuid.UUID | None) -> Membership | None:
    """The active membership for an organization, or the user's oldest one when none is named."""
    query = (
        select(Membership)
        .options(joinedload(Membership.organization), joinedload(Membership.department))
        .where(Membership.user_id == user_id, Membership.is_active)
        .order_by(Membership.created_at)
    )
    if organization_id is not None:
        query = query.where(Membership.organization_id == organization_id)
    for membership in (await db.scalars(query)).all():
        if membership.organization.is_active:
            return membership
    return None


async def get_principal(request: Request, db: DB) -> Principal:
    unauthenticated = AppError(401, "unauthenticated", "Sign in to continue.", headers={"WWW-Authenticate": "Bearer"})
    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    payload = decode_access_token(token) if scheme.lower() == "bearer" and token else None
    if payload is None:
        raise unauthenticated
    user = await db.get(User, uuid.UUID(payload["sub"]))
    if user is None or not user.is_active:
        raise unauthenticated
    org_id = uuid.UUID(payload["org"]) if payload.get("org") else None
    membership = await load_membership(db, user.id, org_id) if org_id else None
    request.state.user_id = str(user.id)
    request.state.organization_id = membership.organization_id if membership else None
    return Principal(user, membership)


CurrentUser = Annotated[Principal, Depends(get_principal)]


async def get_member(principal: CurrentUser) -> Principal:
    _ = principal.scope  # raises when there is no active organization
    return principal


Member = Annotated[Principal, Depends(get_member)]


def require_role(*roles: str):
    async def dependency(principal: Member) -> Principal:
        if principal.scope.role not in roles:
            raise forbidden()
        return principal

    return dependency


OrgAdmin = Annotated[Principal, Depends(require_role("org_admin"))]
ManagerOrAdmin = Annotated[Principal, Depends(require_role("org_admin", "department_manager"))]


async def _super_admin(principal: CurrentUser) -> Principal:
    if not principal.user.is_superadmin:
        raise forbidden()
    return principal


SuperAdmin = Annotated[Principal, Depends(_super_admin)]
