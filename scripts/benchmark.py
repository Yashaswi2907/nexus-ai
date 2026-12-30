"""Benchmark the retrieval strategies from the command line, against the demo library.

    python scripts/benchmark.py                     retrieval metrics only
    python scripts/benchmark.py --answers           also run the agents on every question
    python scripts/benchmark.py --output out.json   save the full result

The run is stored, so it also appears under Administration > Evaluations."""

import argparse
import asyncio
import json
import sys
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from sqlalchemy import select  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.db.models import EvaluationResult, EvaluationRun, Membership, Organization  # noqa: E402
from app.db.session import dispose, session_factory  # noqa: E402
from app.evaluation.runner import execute_run, load_dataset  # noqa: E402
from app.retrieval import vector_store  # noqa: E402

COLUMNS = [
    ("recall_at_k", "Recall@K", "{:.3f}"), ("precision_at_k", "Precision@K", "{:.3f}"), ("mrr", "MRR", "{:.3f}"), ("retrieval_ms", "Retrieval ms", "{:.0f}"),
    ("faithfulness", "Faithful", "{:.3f}"), ("answer_relevancy", "Relevancy", "{:.3f}"), ("citation_accuracy", "Citations", "{:.3f}"), ("abstained_correctly", "Declines", "{:.3f}"), ("latency_ms", "Latency ms", "{:.0f}"),
]


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dataset", default="demo_library_v1")
    parser.add_argument("--top-k", type=int, default=5)
    parser.add_argument("--answers", action="store_true")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    s = get_settings()
    async with session_factory()() as db:
        member = await db.scalar(select(Membership).join(Organization, Organization.id == Membership.organization_id).where(Organization.is_demo, Membership.role == "org_admin").limit(1))
        if member is None:
            sys.exit("No demo organization found. Run scripts/seed_data.py first.")
        config = {
            "strategies": ["dense", "hybrid", "hybrid_rerank"], "top_k": args.top_k, "include_answers": args.answers, "use_ragas": False, "embedding_model": s.embedding_model,
            "reranker_model": s.reranker_model, "rrf_k": s.rrf_k, "candidates": s.retrieval_candidates, "questions": len(load_dataset(args.dataset)["questions"]),
        }
        run = EvaluationRun(id=uuid.uuid4(), organization_id=member.organization_id, created_by=member.user_id, dataset=args.dataset, config=config, status="queued", summary={})
        db.add(run)
        await db.commit()
    await execute_run(run.id)
    async with session_factory()() as db:
        run = await db.get(EvaluationRun, run.id)
        rows = (await db.scalars(select(EvaluationResult).where(EvaluationResult.run_id == run.id))).all()
    if run.status != "completed":
        sys.exit(f"The run failed: {run.error}")
    shown = [c for c in COLUMNS if any(c[0] in v for v in run.summary.values())]
    print(f"{config['questions']} questions, K={args.top_k}, {run.duration_ms / 1000:.1f} s\n")
    print("Strategy".ljust(36) + "".join(label.rjust(14) for _, label, _ in shown))
    for summary in run.summary.values():
        print(summary["label"].ljust(36) + "".join((fmt.format(summary[k]) if summary.get(k) is not None else "-").rjust(14) for k, _, fmt in shown))
    if args.output:
        args.output.write_text(json.dumps({"config": config, "summary": run.summary, "results": [{"strategy": r.strategy, "question_id": r.question_id, "question": r.question, "metrics": r.metrics, "answer": r.answer} for r in rows]}, indent=2))
        print(f"\nSaved {args.output}")
    await vector_store.close()
    await dispose()


if __name__ == "__main__":
    asyncio.run(main())
