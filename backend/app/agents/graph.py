"""The five agents, wired as one LangGraph state machine.

    understand -> plan -> retrieve -> research -> generate -> verify -> finalize
         |                  ^   |                    ^          |
         v                  |   v                    +--regen---+
      converse           (retry) abstain <----------------------+

Loops are bounded by MAX_RETRIEVAL_RETRIES and MAX_GENERATION_RETRIES, and the graph
has a hard recursion limit as a backstop."""

import time
import uuid
from functools import lru_cache

from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, Field

from app.agents import rules, tools
from app.agents.citations import check_answer, evidence_text, number_citations, rebuild, refs_in
from app.agents.guard import evidence_policy, new_boundary, wrap_evidence
from app.agents.llm import LLMError
from app.agents.state import AgentState, Claim, Plan, ResearchNotes, RunContext
from app.core.config import get_settings
from app.core.text import containment
from app.db.session import session_factory
from app.observability.tracing import span
from app.retrieval.pipeline import STRATEGIES, Evidence, retrieve
from app.retrieval.query import compress

RECURSION_LIMIT = 24
ABSTAIN = "INSUFFICIENT_EVIDENCE"


def _ctx(config) -> RunContext:
    return config["configurable"]["ctx"]


def step(key: str, agent: str, label: str, bucket: str | None = None):
    """Report real start and finish events for a node, and time it."""

    def wrap(fn):
        async def node(state: AgentState, config):
            ctx = _ctx(config)
            attempt = 1 + sum(s["key"] == key for s in ctx.steps)
            await ctx.emit({"type": "step", "key": key, "agent": agent, "label": label, "status": "running", "attempt": attempt})
            started = time.perf_counter()
            with span(f"agent.{key}", agent=agent, attempt=attempt, engine=ctx.engine):
                update, detail = await fn(state, ctx)
            ms = round((time.perf_counter() - started) * 1000)
            if bucket:
                ctx.timings[bucket] += ms
            record = {"key": key, "agent": agent, "label": label, "status": "done", "attempt": attempt, "duration_ms": ms, "detail": detail}
            ctx.steps.append(record)
            await ctx.emit({"type": "step", **record})
            return update

        node.__name__ = key
        return node

    return wrap


def _refs(evidence: list[Evidence]) -> dict[str, Evidence]:
    return {f"S{i}": e for i, e in enumerate(evidence, 1)}


def _history(state: AgentState) -> str:
    turns = state.get("history", [])[-get_settings().history_turns :]
    return "\n".join(f"{m['role'].upper()}: {m['content'][:500]}" for m in turns)


# --- Agent 1: Query Planner -------------------------------------------------


class _Rewrite(BaseModel):
    standalone_question: str


@step("understand", "Query Planner", "Understanding the question")
async def understand(state: AgentState, ctx: RunContext):
    plan = rules.understand(state["question"], state.get("history", []))
    if ctx.llm and state.get("history") and plan.intent != "conversational":
        out = await ctx.llm.structured(
            "Rewrite the user's last message as one self-contained question. Resolve words like 'it' or 'that' from the conversation. Do not answer it. Keep names, years and numbers.",
            f"CONVERSATION\n{_history(state)}\n\nLAST MESSAGE\n{state['question']}", _Rewrite, 150,
        )
        if out and 3 < len(out.standalone_question) < 600:
            plan.standalone_question = out.standalone_question.strip()
    followed = plan.standalone_question != state["question"]
    detail = {"conversational": "No document search needed", "comparison": "Asks for a comparison", "summary": "Asks for a summary"}.get(plan.intent, "Asks a question")
    return {"plan": plan, "retrieval_attempts": 0, "generation_attempts": 0}, detail + (", using the earlier conversation" if followed else "")


class _PlanOutput(BaseModel):
    complexity: str = Field(description="simple or complex")
    needs_comparison: bool
    sub_questions: list[str] = Field(description="At most 4 short search questions. Empty if one search is enough.")


@step("plan", "Query Planner", "Planning the research")
async def make_plan(state: AgentState, ctx: RunContext):
    plan = state["plan"].model_copy(deep=True)
    question = plan.standalone_question
    async with session_factory()() as db:
        plan.target_documents = await tools.find_documents(db, ctx.scope, question)
    chosen = {str(d) for d in state.get("document_ids") or []}
    if chosen:
        plan.target_documents = [d for d in plan.target_documents if d["id"] in chosen]
    subs = rules.decompose(question)
    if ctx.llm and plan.intent != "summary":
        out = await ctx.llm.structured(
            "You plan document searches for a company knowledge base. Decide whether the question needs a comparison, and split it only if it asks for several separate facts. Never answer it.",
            f"QUESTION\n{question}", _PlanOutput, 250,
        )
        if out:
            # A small model may drift off topic, so keep only sub-questions that share words with the question.
            subs = [q.strip() for q in out.sub_questions if q.strip() and containment(q, question) >= 0.3][:4] or subs
            if out.needs_comparison and len(plan.target_documents) > 1:
                plan.intent = "comparison"
    plan.sub_questions = subs if len(subs) > 1 else []
    plan.complexity = "complex" if plan.sub_questions or plan.intent != "question" or len(plan.target_documents) > 1 else "simple"
    named = ", ".join(d["title"] for d in plan.target_documents)
    detail = f"{len(plan.sub_questions)} separate searches" if plan.sub_questions else "One search"
    return {"plan": plan}, detail + (f". Named documents: {named}" if named else "")


# --- Agent 2: Retriever -----------------------------------------------------


def _is_relevant(strategy: str, question: str, e: Evidence) -> bool:
    if STRATEGIES[strategy].rerank:
        # The reranker is strict about everyday wording, so a weaker score is enough when the
        # vector search independently agrees. Thresholds and their basis: docs/evaluation.md.
        floor = get_settings().min_relevance
        return e.score >= floor or (e.score >= floor / 4 and e.similarity >= 0.38)
    if strategy == "dense":
        return e.score >= 0.3
    return containment(question, evidence_text(e)) >= 0.35  # blended scores are relative, so check words instead


@step("retrieve", "Retriever", "Finding evidence", "retrieval")
async def retrieve_evidence(state: AgentState, ctx: RunContext):
    plan, attempt = state["plan"], state["retrieval_attempts"]
    question = plan.standalone_question
    chosen: list[uuid.UUID] = state.get("document_ids") or []
    named = [uuid.UUID(d["id"]) for d in plan.target_documents]
    async with session_factory()() as db:
        if plan.intent == "summary" and (targets := chosen or named[:1]):
            evidence = await tools.read_outline(db, ctx.scope, targets[:4], 10)
            return {"evidence": evidence, "retrieval_attempts": attempt + 1, "sufficient": bool(evidence)}, f"Read {len(evidence)} sections"
        # Each search is (query, documents). A comparison searches every named document separately, so none is crowded out.
        searches: list[tuple[str, list[uuid.UUID] | None]]
        queries = plan.sub_questions or [question]
        targets = chosen if len(chosen) > 1 else named
        if attempt > 0:
            queries = [rules.broaden(question)]
        if plan.intent == "comparison" and len(targets) > 1:
            searches = [(q, [d]) for q in queries for d in targets[:4]]
        else:
            searches = [(q, chosen or None) for q in queries]
        results = []
        for query, ids in searches:
            found = await retrieve(db, ctx.scope, query, strategy=ctx.strategy, top_k=ctx.top_k, document_ids=ids)
            limited = plan.intent == "comparison" and ids and len(ids) == 1
            results.append([e for e in found.evidence if limited or _is_relevant(ctx.strategy, query, e)])
    # Interleave so every search contributes before any contributes twice.
    merged: dict[str, Evidence] = {}
    limit = ctx.top_k if len(results) == 1 else min(12, ctx.top_k + 2 * len(results))
    for rank in range(ctx.top_k):
        for found in results:
            if rank < len(found) and len(merged) < limit:
                merged.setdefault(found[rank].chunk_id, found[rank])
    evidence = list(merged.values())
    documents = len({e.document_id for e in evidence})
    detail = f"{len(evidence)} passages from {documents} document{'s' * (documents != 1)}" if evidence else "Nothing relevant enough"
    if attempt:
        detail += ", after widening the search"
    return {"evidence": evidence, "retrieval_attempts": attempt + 1, "sufficient": bool(evidence)}, detail


# --- Agent 3: Researcher ----------------------------------------------------


@step("research", "Researcher", "Analyzing the documents")
async def research(state: AgentState, ctx: RunContext):
    plan, evidence = state["plan"], list(state["evidence"])
    added = 0
    if plan.intent != "summary":
        async with session_factory()() as db:
            for top in evidence[:2]:
                known = {e.chunk_id for e in evidence}
                for neighbour in await tools.adjacent_context(db, ctx.scope, top):
                    if neighbour.chunk_id not in known and len(evidence) < 14:
                        evidence.append(neighbour)
                        added += 1
    refs = _refs(evidence)
    notes = rules.research(refs)
    if ctx.llm:
        boundary = new_boundary()
        out = await ctx.llm.structured(
            "You are a careful research analyst. From the evidence, list findings that help answer the question, where documents agree, and where they contradict each other. "
            f"Give the source references such as S1 for each. Use only the evidence. {evidence_policy(boundary)}",
            f"QUESTION\n{plan.standalone_question}\n\n{_evidence_prompt(refs, plan.standalone_question, boundary)}", ResearchNotes, 600,
        )
        if out:
            for group in ("findings", "agreements", "contradictions"):
                valid = [f for f in getattr(out, group) if any(s.strip("[]").upper() in refs for s in f.sources)]
                setattr(notes, group, getattr(notes, group) + valid)
    parts = [f"{len({e.document_id for e in evidence})} documents compared"]
    if notes.contradictions:
        parts.append(f"{len(notes.contradictions)} difference{'s' * (len(notes.contradictions) != 1)} found")
    if added:
        parts.append(f"{added} neighbouring passages read")
    return {"evidence": evidence, "notes": notes}, ", ".join(parts)


# --- Agent 4: Answer Generator ----------------------------------------------


def _evidence_prompt(refs: dict[str, Evidence], question: str, boundary: str) -> str:
    share = max(350, get_settings().context_char_budget // max(1, len(refs)))
    items = [(r, f"{e.title} (version {e.version_number}, page {e.page_number}, {e.section or 'no section'})", compress(question, e.text, share)) for r, e in refs.items()]
    return wrap_evidence(items, boundary)


@step("generate", "Answer Generator", "Writing the answer", "generation")
async def generate(state: AgentState, ctx: RunContext):
    plan, refs = state["plan"], _refs(state["evidence"])
    attempt = state["generation_attempts"]
    if attempt:
        await ctx.emit({"type": "draft_reset", "reason": "Rewriting to fix unsupported statements"})
    draft = ""
    if ctx.llm:
        boundary = new_boundary()
        notes = state.get("notes")
        note_lines = [f"- {f.statement} {f.sources}" for g in (notes.findings, notes.contradictions) for f in g] if notes else []
        user = f"{_evidence_prompt(refs, plan.standalone_question, boundary)}\n\n"
        if note_lines:
            user += "RESEARCH NOTES (check against the evidence)\n" + "\n".join(note_lines[:12]) + "\n\n"
        if history := _history(state):
            user += f"EARLIER CONVERSATION (context only, not evidence)\n{history}\n\n"
        if state.get("feedback"):
            user += f"YOUR PREVIOUS ANSWER HAD PROBLEMS. FIX THEM:\n{state['feedback']}\n\n"
        user += f"QUESTION\n{plan.standalone_question}"
        system = (
            "You answer employees' questions using only the evidence provided. Rules: "
            "1) End every factual sentence with its source, like [S1] or [S1][S2]. 2) Copy numbers, dates and names exactly. "
            "3) If the evidence covers only part of the question, answer that part and say what the documents do not say. "
            f"4) If the evidence does not answer the question at all, reply with exactly {ABSTAIN}. "
            "5) Be direct and brief: short sentences, or a bullet list for several items. No preamble. " + evidence_policy(boundary)
        )

        async def token(piece: str):
            await ctx.emit({"type": "token", "text": piece})

        try:
            draft = await ctx.llm.chat(system, user, on_token=token)
        except LLMError as exc:
            if get_settings().llm_fallback == "error":
                raise
            ctx.llm = None  # finish this run without the model rather than failing it
            await ctx.emit({"type": "notice", "text": f"The language model stopped responding, so this answer quotes the documents directly. ({exc})"})
            await ctx.emit({"type": "draft_reset", "reason": "Quoting the documents instead"})
    if not ctx.llm:
        draft = await rules.extractive_answer(plan, refs)
        for line in draft.splitlines(keepends=True):
            await ctx.emit({"type": "token", "text": line})
    cited = len({r for r in refs_in(draft) if r in refs})
    detail = f"{len(draft.split())} words citing {cited} passage{'s' * (cited != 1)}" if ABSTAIN not in draft else "Evidence didn't answer the question"
    return {"draft": draft, "generation_attempts": attempt + 1}, detail


# --- Agent 5: Verification Agent --------------------------------------------


class _Judgement(BaseModel):
    supported: list[bool] = Field(description="One entry per numbered statement, in order")


async def _judge(ctx: RunContext, claims: list[Claim], refs: dict[str, Evidence]) -> list[bool] | None:
    boundary = new_boundary()
    used = {r: refs[r] for c in claims for r in c.sources}
    out = await ctx.llm.structured(
        f"You check facts. For each numbered statement, answer true only if its cited evidence states or directly implies it. {evidence_policy(boundary)}",
        _evidence_prompt(used, " ".join(c.text for c in claims), boundary) + "\n\nSTATEMENTS\n" + "\n".join(f"{i}. {c.text}" for i, c in enumerate(claims, 1)),
        _Judgement, 200,
    )
    return out.supported if out and len(out.supported) == len(claims) else None


@step("verify", "Verification Agent", "Verifying the answer", "verification")
async def verify(state: AgentState, ctx: RunContext):
    s, refs, draft = get_settings(), _refs(state["evidence"]), state["draft"]
    can_retrieve = state["retrieval_attempts"] <= s.max_retrieval_retries and state["plan"].intent != "summary"
    if not draft or ABSTAIN in draft:
        return {"claims": [], "verdict": "retrieve" if can_retrieve else "abstain"}, "The evidence doesn't answer the question"
    lines = check_answer(draft, refs)
    # The rules decide missing sources and wrong numbers. The model decides paraphrases, in either direction.
    open_claims = [c for line in lines for c in line if c.sources and c.status != "not_a_claim" and "is not in the cited source" not in c.reason]
    if ctx.llm and open_claims:
        verdicts = await _judge(ctx, open_claims, refs)
        for claim, ok in zip(open_claims, verdicts or [], strict=False):
            if ok and claim.status == "unsupported" and claim.support >= 0.3:
                claim.status, claim.reason = "supported", ""
            elif not ok and claim.status == "supported" and claim.support < 0.8:
                claim.status, claim.reason = "unsupported", "The verification model found no support for this"
    claims = [c for line in lines for c in line]
    factual = [c for c in claims if c.status != "not_a_claim"]
    bad = [c for c in factual if c.status == "unsupported"]
    supported = len(factual) - len(bad)
    can_rewrite = ctx.llm is not None and state["generation_attempts"] <= s.max_generation_retries
    if bad and can_rewrite:
        feedback = "\n".join(f'- "{c.text}": {c.reason}' for c in bad[:6])
        return {"claims": claims, "verdict": "regenerate", "feedback": feedback}, f"{len(bad)} of {len(factual)} statements unsupported, asking for a rewrite"
    if not supported:
        return {"claims": claims, "verdict": "retrieve" if can_retrieve else "abstain"}, "No statement could be verified"
    detail = f"{supported} of {len(factual)} statements supported" + (f", {len(bad)} removed" if bad else "")
    return {"claims": claims, "verdict": "pass", "draft": rebuild(lines)}, detail


# --- Endings ----------------------------------------------------------------


async def finalize(state: AgentState, config) -> dict:
    answer, citations = number_citations(state["draft"], _refs(state["evidence"]))
    removed = any(c.status == "unsupported" for c in state["claims"])
    return {"answer": answer, "citations": citations, "status": "partial" if removed else "verified"}


async def abstain(state: AgentState, config) -> dict:
    titles = list(dict.fromkeys(e.title for e in state.get("evidence") or []))[:3]
    answer = "I couldn't find enough evidence in the documents you can access to answer this reliably."
    answer += f" The closest matches were {', '.join(titles)}, but they don't cover it." if titles else ""
    answer += " Try naming the document or using the terms it would use. If it should be covered, the document may not be uploaded or shared with you."
    return {"answer": answer, "citations": [], "claims": [], "status": "abstained"}


async def converse(state: AgentState, config) -> dict:
    return {"answer": rules.CAPABILITIES, "citations": [], "claims": [], "evidence": [], "status": "conversational"}


# --- Routing ----------------------------------------------------------------


def after_understand(state: AgentState) -> str:
    return "converse" if state["plan"].intent == "conversational" else "plan"


def after_retrieve(state: AgentState) -> str:
    if not state["sufficient"]:
        return "retrieve" if state["retrieval_attempts"] <= get_settings().max_retrieval_retries else "abstain"
    many = len({e.document_id for e in state["evidence"]}) > 1
    return "research" if state["plan"].complexity == "complex" or many else "generate"


def after_verify(state: AgentState) -> str:
    return {"pass": "finalize", "regenerate": "generate", "retrieve": "retrieve", "abstain": "abstain"}[state["verdict"]]


@lru_cache
def compiled_graph():
    g = StateGraph(AgentState)
    for name, fn in {
        "understand": understand, "plan": make_plan, "retrieve": retrieve_evidence, "research": research, "generate": generate, "verify": verify,
        "finalize": finalize, "abstain": abstain, "converse": converse,
    }.items():
        # "plan" is also a state key, which LangGraph doesn't allow as a node name.
        g.add_node(f"{name}_node", fn)
    n = lambda *names: {x: f"{x}_node" for x in names}  # noqa: E731
    g.add_edge(START, "understand_node")
    g.add_conditional_edges("understand_node", after_understand, n("converse", "plan"))
    g.add_edge("plan_node", "retrieve_node")
    g.add_conditional_edges("retrieve_node", after_retrieve, n("retrieve", "research", "generate", "abstain"))
    g.add_edge("research_node", "generate_node")
    g.add_edge("generate_node", "verify_node")
    g.add_conditional_edges("verify_node", after_verify, n("finalize", "generate", "retrieve", "abstain"))
    for end in ("finalize_node", "abstain_node", "converse_node"):
        g.add_edge(end, END)
    return g.compile()


def initial_plan(question: str) -> Plan:
    return Plan(standalone_question=question)
