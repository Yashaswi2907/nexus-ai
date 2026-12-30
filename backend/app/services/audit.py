import uuid

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AuditLog, User


def record(
    db: AsyncSession, request: Request | None, action: str, *, user: User | None = None, organization_id: uuid.UUID | None = None,
    resource_type: str = "", resource_id: object = None, summary: str = "",
) -> None:
    """Add an audit entry to the caller's transaction, so it commits with the change it describes."""
    db.add(AuditLog(
        organization_id=organization_id, user_id=user.id if user else None, actor_email=user.email if user else None, action=action,
        resource_type=resource_type, resource_id=str(resource_id) if resource_id else None, summary=summary[:500],
        ip_address=request.client.host if request and request.client else None,
        request_id=getattr(request.state, "request_id", None) if request else None,
    ))
