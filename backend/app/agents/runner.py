"""Run the graph once, and record what happened."""

import logging
import time
import uuid
from dataclasses import dataclass

from app.agents.graph import RECURSION_LIMIT, compiled_graph
from app.agents.llm import LLMError, OllamaChat, Usage, is_ready
from app.agents.state import Emit, RunContext, _no_emit
from app.core.config import get_settings
from app.core.deps import Scope
from app.db.models import AgentRun, Organization
from app.db.session import session_factory
from app.observability.tracing import current_trace_id, span
from app.retrieval.pipeline import DEFAULT_STRATEGY, STRATEGIES

log = logging.getLogger("nexus.agents")


@dataclass
class RunOutcome:
    run_id: uuid.UUID
    answer: str
    citations: list[dict]
    status: str
    engine: str
    verification: dict
    evidence: list
    steps: list[dict]
    metrics: dict


async def run_agents(
    scope: Scope, question: str, *, history: list[dict] | None = None, document_ids: list[uuid.UUID] | None = None,
    conversation_id: uuid.UUID | None = None, emit: Emit = _no_emit, strategy: str | None = None, purpose: str = "chat",
) -> RunOutcome:
    s = get_settings()
    async with session_factory()() as db:
        org = await db.get(Organization, scope.organization_id)
        options = org.settings if org else {}
    model = options.get("llm_model") or s.llm_model
    usage = Usage()
    ready = await is_ready(model)
    if not ready and s.llm_fallback == "error":
        raise LLMError(f"The model {model} isn't available. Start Ollama and run: ollama pull {model}")
    chosen = strategy or options.get("strategy") or DEFAULT_STRATEGY
    ctx = RunContext(
        scope=scope, llm=OllamaChat(model, usage) if ready else None, emit=emit, strategy=chosen if chosen in STRATEGIES else DEFAULT_STRATEGY,
        top_k=options.get("top_k") or s.retrieval_top_k, usage=usage,
    )
    run_id = uuid.uuid4()
    started = time.perf_counter()
    await emit({"type": "run", "run_id": str(run_id), "engine": ctx.engine})
    state, error = {}, None
    with span("agent.run", run_id=run_id, engine=ctx.engine):
        trace_id = current_trace_id()
        try:
            state = await compiled_graph().ainvoke(
                {"question": question, "history": history or [], "document_ids": document_ids or []},
                {"configurable": {"ctx": ctx}, "recursion_limit": RECURSION_LIMIT},
            )
        except BaseException as exc:  # includes cancellation, so abandoned runs are still recorded
            error = exc
    claims = state.get("claims") or []
    factual = [c for c in claims if c.status != "not_a_claim"]
    verification = {
        "status": state.get("status", "failed"),
        "supported": sum(c.status == "supported" for c in factual),
        "total": len(factual),
        "removed": [{"text": c.text, "reason": c.reason} for c in factual if c.status == "unsupported"],
    }
    repeats = sum(step["attempt"] > 1 and step["key"] in ("retrieve", "generate") for step in ctx.steps)
    metrics = {
        "total_ms": round((time.perf_counter() - started) * 1000), "retrieval_ms": ctx.timings["retrieval"], "generation_ms": ctx.timings["generation"],
        "verification_ms": ctx.timings["verification"], "prompt_tokens": usage.prompt_tokens, "completion_tokens": usage.completion_tokens,
        "retries": repeats,
    }
    plan = state.get("plan")
    async with session_factory()() as db:
        db.add(AgentRun(
            id=run_id, organization_id=scope.organization_id, user_id=scope.user_id, conversation_id=conversation_id, question=question, purpose=purpose,
            status=state.get("status", "failed"), engine=ctx.engine, trace_id=trace_id, plan=plan.model_dump() if plan else {}, steps=ctx.steps,
            verification=verification, error=(str(error) or type(error).__name__)[:1000] if error else None, **metrics,
        ))
        await db.commit()
    if error:
        raise error
    log.info("agent run", extra={"run_id": str(run_id), "status": state["status"], "engine": ctx.engine, **metrics})
    return RunOutcome(run_id, state["answer"], state["citations"], state["status"], ctx.engine, verification, state.get("evidence") or [], ctx.steps, metrics)
