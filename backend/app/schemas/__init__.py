"""Request and response models for the public API."""

import re
import uuid
from datetime import datetime
from typing import Annotated, Any, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator

T = TypeVar("T")
Role = Literal["org_admin", "department_manager", "employee"]
AccessLevel = Literal["organization", "department", "restricted"]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=4000)]
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


class Input(BaseModel):
    """Unknown fields are rejected, so a client can't smuggle in a role or organization_id."""

    model_config = ConfigDict(extra="forbid")

    @field_validator("*", mode="before")
    @classmethod
    def strip_control_characters(cls, value: Any) -> Any:
        return _CONTROL.sub("", value) if isinstance(value, str) else value


class Output(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


# --- identity ---


def _check_password(value: str) -> str:
    if len(value) < 10:
        raise ValueError("Use at least 10 characters for your password")
    if not (re.search(r"[A-Za-z]", value) and re.search(r"[^A-Za-z]", value)):
        raise ValueError("Use letters and at least one number or symbol in your password")
    return value


Password = Annotated[str, StringConstraints(max_length=128)]


class RegisterIn(Input):
    email: EmailStr
    full_name: Name
    password: Password
    invitation_token: str | None = Field(None, max_length=200)
    _password = field_validator("password")(_check_password)


class LoginIn(Input):
    email: EmailStr
    password: Password


class PasswordChangeIn(Input):
    current_password: Password
    new_password: Password
    _password = field_validator("new_password")(_check_password)


class OrganizationIn(Input):
    name: Name


class SwitchIn(Input):
    organization_id: uuid.UUID


class PreferencesIn(Input):
    reduce_motion: bool | None = None
    show_agent_steps: bool | None = None


class ProfileIn(Input):
    full_name: Name | None = None
    preferences: PreferencesIn | None = None


class DepartmentOut(Output):
    id: uuid.UUID
    name: str
    description: str = ""


class MembershipOut(BaseModel):
    organization_id: uuid.UUID
    organization_name: str
    role: Role
    department: DepartmentOut | None


class MeOut(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    is_superadmin: bool
    preferences: dict
    created_at: datetime
    active: MembershipOut | None
    memberships: list[MembershipOut]


class SessionOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    user: MeOut


# --- documents ---


class VersionOut(Output):
    id: uuid.UUID
    version_number: int
    file_name: str
    file_type: str
    file_size: int
    sha256: str
    status: str
    stage: str
    error: str | None
    page_count: int
    chunk_count: int
    flagged_chunks: int
    embedding_model: str | None
    processing_ms: int | None
    created_at: datetime


class DocumentOut(BaseModel):
    id: uuid.UUID
    title: str
    description: str
    access_level: AccessLevel
    department: DepartmentOut | None
    uploaded_by: str | None
    is_demo: bool
    can_manage: bool
    current_version_id: uuid.UUID | None
    latest_version: VersionOut
    version_count: int
    created_at: datetime
    updated_at: datetime


class DocumentDetailOut(DocumentOut):
    versions: list[VersionOut]


class DocumentPatch(Input):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)] | None = None
    description: str | None = Field(None, max_length=2000)
    access_level: AccessLevel | None = None
    department_id: uuid.UUID | None = None


class UploadItemOut(BaseModel):
    file_name: str
    ok: bool
    document: DocumentOut | None = None
    error: dict | None = None


class PermissionIn(Input):
    user_id: uuid.UUID | None = None
    department_id: uuid.UUID | None = None


class PermissionOut(BaseModel):
    id: uuid.UUID
    kind: Literal["user", "department"]
    name: str
    email: str | None = None


# --- search, compare, chat ---


class SearchIn(Input):
    query: Text
    strategy: Literal["dense", "hybrid", "hybrid_rerank"] = "hybrid_rerank"
    top_k: int = Field(10, ge=1, le=30)
    document_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    department_id: uuid.UUID | None = None


class SearchHit(BaseModel):
    chunk_id: str
    document_id: str
    version_id: str
    version_number: int
    title: str
    file_type: str
    page_number: int
    section: str
    text: str
    score: float
    ranks: dict


class SearchOut(BaseModel):
    query: str
    strategy: str
    hits: list[SearchHit]
    timings: dict[str, int]
    searched_documents: int


class CompareIn(Input):
    document_ids: list[uuid.UUID] = Field(min_length=2, max_length=4)
    version_ids: list[uuid.UUID] | None = Field(None, max_length=4, description="Optional: exact versions, one per document id")


class ChatIn(Input):
    message: Text
    conversation_id: uuid.UUID | None = None
    document_ids: list[uuid.UUID] = Field(default_factory=list, max_length=10)


class MessageOut(Output):
    id: uuid.UUID
    role: str
    content: str
    citations: list
    meta: dict
    agent_run_id: uuid.UUID | None
    created_at: datetime
    feedback: dict | None = None
    steps: list = []


class ConversationOut(Output):
    id: uuid.UUID
    title: str
    is_saved: bool
    is_demo: bool
    created_at: datetime
    updated_at: datetime


class ConversationDetail(ConversationOut):
    messages: list[MessageOut]


class ConversationPatch(Input):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] | None = None
    is_saved: bool | None = None


class FeedbackIn(Input):
    rating: Literal["helpful", "partially_correct", "incorrect"]
    comment: str = Field("", max_length=2000)


# --- administration ---


class DepartmentIn(Input):
    name: Name
    description: str = Field("", max_length=500)


class InvitationIn(Input):
    email: EmailStr
    role: Role = "employee"
    department_id: uuid.UUID | None = None


class MemberPatch(Input):
    role: Role | None = None
    department_id: uuid.UUID | None = None
    is_active: bool | None = None


class OrganizationPatch(Input):
    name: Name | None = None
    llm_model: str | None = Field(None, max_length=120)
    strategy: Literal["dense", "hybrid", "hybrid_rerank"] | None = None
    top_k: int | None = Field(None, ge=2, le=12)


class ActivePatch(Input):
    is_active: bool


class EvaluationIn(Input):
    dataset: str = Field("demo_library_v1", max_length=80)
    strategies: list[Literal["dense", "hybrid", "hybrid_rerank"]] = Field(default_factory=lambda: ["dense", "hybrid", "hybrid_rerank"], min_length=1, max_length=3)
    top_k: int = Field(5, ge=1, le=12)
    include_answers: bool = False
    use_ragas: bool = False
