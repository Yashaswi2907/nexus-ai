"""Record what the landing page shows: real rankings and real benchmark scores.

    python scripts/benchmark.py --answers --output bench.json
    python scripts/record_showcase.py bench.json

Writes frontend/src/components/landing/recorded.json. Nothing in it is typed by hand."""

import asyncio
import json
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from sqlalchemy import select  # noqa: E402

from app.core.deps import Scope  # noqa: E402
from app.db.models import Membership, Organization  # noqa: E402
from app.db.session import dispose, session_factory  # noqa: E402
from app.evaluation.metrics import matches  # noqa: E402
from app.evaluation.runner import load_dataset  # noqa: E402
from app.retrieval import vector_store  # noqa: E402
from app.retrieval.pipeline import STRATEGIES, retrieve  # noqa: E402

QUESTIONS = ["q14", "q22", "q08"]
KEEP = ["label", "recall_at_k", "precision_at_k", "mrr", "faithfulness", "answer_relevancy", "citation_accuracy", "abstained_correctly", "questions", "engine"]


async def main(bench_path: str) -> None:
    bench = json.loads(Path(bench_path).read_text())
    dataset = {q["id"]: q for q in load_dataset("demo_library_v1")["questions"]}
    rankings = []
    async with session_factory()() as db:
        m = await db.scalar(select(Membership).join(Organization, Organization.id == Membership.organization_id).where(Organization.is_demo, Membership.role == "org_admin"))
        scope = Scope(m.organization_id, m.user_id, m.role, m.department_id)
        for key in QUESTIONS:
            q = dataset[key]
            strategies = {}
            for name in STRATEGIES:
                found = (await retrieve(db, scope, q["question"], strategy=name, top_k=5)).evidence
                strategies[name] = [
                    {"id": e.chunk_id[:8], "title": e.title, "section": e.section, "page": e.page_number, "relevant": any(matches(x, e.title, e.text) for x in q["expected"])} for e in found
                ]
            rankings.append({"question": q["question"], "strategies": strategies})
    out = {
        "recorded": date.today().isoformat(), "top_k": bench["config"]["top_k"], "models": [bench["config"][k].split("/")[-1] for k in ("embedding_model", "reranker_model")],
        "labels": {k: s.label for k, s in STRATEGIES.items()}, "rankings": rankings,
        "summary": {s: {k: v for k, v in row.items() if k in KEEP} for s, row in bench["summary"].items()},
    }
    target = ROOT / "frontend/src/components/landing/recorded.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(out, indent=1) + "\n")
    print("Wrote", target.relative_to(ROOT))
    await vector_store.close()
    await dispose()


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1]))
