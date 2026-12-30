"""Runs a benchmark against the real pipeline and stores what was measured."""

import json
import logging
import time
import uuid
from functools import lru_cache
from pathlib import Path

from sqlalchemy import select

from app.agents.citations import without_refs
from app.agents.runner import run_agents
from app.core.deps import Scope
from app.db.models import Document, EvaluationResult, EvaluationRun, Membership
from app.db.session import session_factory
from app.evaluation import metrics as m
from app.evaluation import ragas_adapter
from app.retrieval.embeddings import embed_texts
from app.retrieval.pipeline import STRATEGIES, retrieve
from app.services.access import readable

log = logging.getLogger("nexus.evaluation")
DATASET_DIR = Path(__file__).parent / "datasets"


@lru_cache
def load_dataset(name: str) -> dict:
    return json.loads((DATASET_DIR / f"{name}.json").read_text(encoding="utf-8"))


def dataset_names() -> list[str]:
    return sorted(p.stem for p in DATASET_DIR.glob("*.json"))


async def missing_documents(db, scope: Scope, dataset: dict) -> list[str]:
    needed = {x["document"] for q in dataset["questions"] for x in q["expected"]}
    present = set(await db.scalars(select(Document.title).where(readable(scope), Document.current_version_id.is_not(None), Document.title.in_(needed))))
    return sorted(needed - present)


async def evaluate_question(scope: Scope, item: dict, strategy: str, top_k: int, with_answers: bool, use_ragas: bool) -> tuple[dict, list, str | None]:
    expected = item["expected"]
    started = time.perf_counter()
    async with session_factory()() as db:
        result = await retrieve(db, scope, item["question"], strategy=strategy, top_k=top_k)
    retrieval_ms = (time.perf_counter() - started) * 1000
    relevance = [any(m.matches(x, e.title, e.text) for x in expected) for e in result.evidence]
    found = [any(m.matches(x, e.title, e.text) for e in result.evidence) for x in expected]
    scores: dict = {"retrieval_ms": round(retrieval_ms, 1)}
    if expected:
        scores |= {"recall_at_k": m.recall_at_k(found), "precision_at_k": m.precision_at_k(relevance, top_k), "mrr": m.reciprocal_rank(relevance)}
    retrieved = [
        {"title": e.title, "page_number": e.page_number, "section": e.section, "score": e.score, "relevant": hit} for e, hit in zip(result.evidence, relevance, strict=True)
    ]
    answer = None
    if with_answers:
        run = await run_agents(scope, item["question"], strategy=strategy, purpose="evaluation")
        answer = run.answer
        abstained = run.status == "abstained"
        scores |= {
            "abstained_correctly": float(abstained == (not expected)),
            "latency_ms": run.metrics["total_ms"], "generation_ms": run.metrics["generation_ms"], "verification_ms": run.metrics["verification_ms"],
            "tokens": run.metrics["prompt_tokens"] + run.metrics["completion_tokens"],
            "estimated_cost_usd": m.estimated_cost(run.metrics["total_ms"]), "engine": run.engine, "status": run.status,
        }
        if not abstained:
            question_vector, answer_vector = await embed_texts([item["question"], without_refs(run.answer)])
            scores |= {
                "faithfulness": m.faithfulness(run.verification), "citation_accuracy": m.citation_accuracy(run.citations, expected),
                "answer_relevancy": m.cosine(question_vector, answer_vector),
            }
            if use_ragas and run.engine.startswith("ollama:"):
                scores |= await ragas_adapter.score(item["question"], run.answer, [c["passage"] for c in run.citations], run.engine.removeprefix("ollama:"))
    return scores, retrieved, answer


def summarise(rows: list[EvaluationResult]) -> dict:
    keys = sorted({k for r in rows for k, v in r.metrics.items() if isinstance(v, (int, float)) and not isinstance(v, bool)})
    summary = {k: m.mean(r.metrics.get(k) for r in rows) for k in keys}
    summary["questions"] = len(rows)
    if engines := {r.metrics["engine"] for r in rows if r.metrics.get("engine")}:
        summary["engine"] = ", ".join(sorted(engines))
    return summary


async def execute_run(run_id: uuid.UUID) -> None:
    started = time.perf_counter()
    async with session_factory()() as db:
        run = await db.get(EvaluationRun, run_id)
        if run is None:
            return
        # Runs with the permissions its creator has now, not the ones they had when they queued it.
        member = await db.scalar(select(Membership).where(Membership.user_id == run.created_by, Membership.organization_id == run.organization_id, Membership.is_active))
        if member is None:
            run.status, run.error = "failed", "The person who started this run no longer belongs to the organization."
            await db.commit()
            return
        scope = Scope(member.organization_id, member.user_id, member.role, member.department_id)
        config, dataset = run.config, load_dataset(run.dataset)
        run.status = "running"
        await db.commit()
    try:
        # Load the models first so the first strategy isn't charged for start-up time.
        async with session_factory()() as db:
            await retrieve(db, scope, "warm up", strategy="hybrid_rerank", top_k=3)
        questions, strategies = dataset["questions"], config["strategies"]
        rows: list[EvaluationResult] = []
        for strategy in strategies:
            for item in questions:
                scores, retrieved, answer = await evaluate_question(scope, item, strategy, config["top_k"], config["include_answers"], config.get("use_ragas", False))
                row = EvaluationResult(run_id=run_id, strategy=strategy, question_id=item["id"], question=item["question"], metrics=scores, retrieved=retrieved, answer=answer)
                rows.append(row)
                async with session_factory()() as db:
                    db.add(row)
                    run = await db.get(EvaluationRun, run_id)
                    if run is None:
                        return
                    run.progress = len(rows) / (len(questions) * len(strategies))
                    await db.commit()
        summary = {s: {"label": STRATEGIES[s].label, **summarise([r for r in rows if r.strategy == s])} for s in strategies}
        values = {"status": "completed", "progress": 1.0, "summary": summary}
    except Exception as exc:
        log.exception("evaluation failed", extra={"run_id": str(run_id)})
        values = {"status": "failed", "error": str(exc)[:1000]}
    async with session_factory()() as db:
        run = await db.get(EvaluationRun, run_id)
        if run:
            for k, v in values.items():
                setattr(run, k, v)
            run.duration_ms = round((time.perf_counter() - started) * 1000)
            await db.commit()
