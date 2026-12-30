"""The typed state shared by all agents, and the per-run context they receive."""

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Literal, TypedDict

from pydantic import BaseModel, Field

from app.agents.llm import OllamaChat, Usage
from app.core.config import get_settings
from app.core.deps import Scope
from app.retrieval.pipeline import DEFAULT_STRATEGY, Evidence

Intent = Literal["question", "comparison", "summary", "conversational"]


class Plan(BaseModel):
    intent: Intent = "question"
    complexity: Literal["simple", "complex"] = "simple"
    standalone_question: str = ""
    sub_questions: list[str] = Field(default_factory=list)
    # Documents the question names, resolved against titles the caller can read.
    target_documents: list[dict] = Field(default_factory=list)


class Finding(BaseModel):
    statement: str
    sources: list[str] = Field(default_factory=list)


class ResearchNotes(BaseModel):
    findings: list[Finding] = Field(default_factory=list)
    agreements: list[Finding] = Field(default_factory=list)
    contradictions: list[Finding] = Field(default_factory=list)


class Claim(BaseModel):
    text: str
    sources: list[str]
    status: Literal["supported", "unsupported", "not_a_claim"]
    support: float = 0.0
    reason: str = ""


class AgentState(TypedDict, total=False):
    question: str
    history: list[dict]
    document_ids: list[uuid.UUID]
    plan: Plan
    evidence: list[Evidence]
    notes: ResearchNotes
    draft: str
    claims: list[Claim]
    feedback: str
    retrieval_attempts: int
    generation_attempts: int
    sufficient: bool
    verdict: Literal["pass", "regenerate", "retrieve", "abstain"]
    # outputs
    answer: str
    citations: list[dict]
    status: str


Emit = Callable[[dict], Awaitable[None]]


async def _no_emit(_: dict) -> None:
    return None


@dataclass
class RunContext:
    scope: Scope
    llm: OllamaChat | None
    emit: Emit = _no_emit
    strategy: str = DEFAULT_STRATEGY
    top_k: int = field(default_factory=lambda: get_settings().retrieval_top_k)
    steps: list[dict] = field(default_factory=list)
    timings: dict[str, int] = field(default_factory=lambda: {"retrieval": 0, "generation": 0, "verification": 0})
    usage: Usage = field(default_factory=Usage)

    @property
    def engine(self) -> str:
        return f"ollama:{self.llm.model}" if self.llm else "extractive"
