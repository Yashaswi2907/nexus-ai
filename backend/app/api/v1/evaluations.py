import uuid

from fastapi import APIRouter, Request, Response
from sqlalchemy import select

from app.api.v1.admin import csv_response
from app.core.config import get_settings
from app.core.deps import DB, OrgAdmin
from app.core.errors import bad_request, conflict, not_found
from app.db.models import EvaluationResult, EvaluationRun
from app.evaluation import ragas_adapter
from app.evaluation.runner import dataset_names, load_dataset, missing_documents
from app.retrieval.pipeline import STRATEGIES
from app.schemas import EvaluationIn
from app.services import audit
from app.services.documents import enqueue

router = APIRouter(prefix="/evaluations", tags=["evaluations"])


def _run_out(run: EvaluationRun) -> dict:
    return {k: getattr(run, k) for k in ("id", "dataset", "status", "progress", "config", "summary", "error", "duration_ms", "created_at")}


@router.get("/options")
async def options(principal: OrgAdmin, db: DB) -> dict:
    sets = []
    for name in dataset_names():
        data = load_dataset(name)
        sets.append({"id": name, "name": data["name"], "description": data["description"], "questions": len(data["questions"]), "missing_documents": await missing_documents(db, principal.scope, data)})
    s = get_settings()
    return {
        "datasets": sets, "strategies": [{"key": x.key, "label": x.label} for x in STRATEGIES.values()], "ragas_installed": ragas_adapter.is_installed(),
        "cost_assumptions": {"watts": s.inference_watts, "price_per_kwh": s.electricity_price_per_kwh},
    }


@router.post("/run", status_code=202)
async def start_run(body: EvaluationIn, request: Request, principal: OrgAdmin, db: DB) -> dict:
    if body.dataset not in dataset_names():
        raise bad_request("unknown_dataset", "That test set doesn't exist.")
    dataset, org_id = load_dataset(body.dataset), principal.scope.organization_id
    if missing := await missing_documents(db, principal.scope, dataset):
        raise conflict("missing_documents", "This test set needs documents that aren't in your library. Load the demo library first.", {"missing": missing})
    if await db.scalar(select(EvaluationRun.id).where(EvaluationRun.organization_id == org_id, EvaluationRun.status.in_(("queued", "running"))).limit(1)):
        raise conflict("already_running", "An evaluation is already running. Wait for it to finish.")
    s = get_settings()
    config = body.model_dump(exclude={"dataset"}) | {
        "strategies": list(dict.fromkeys(body.strategies)), "embedding_model": s.embedding_model if s.embedding_provider != "hashing" else "hashing (test only)",
        "reranker_model": s.reranker_model if s.reranker_provider != "lexical" else "lexical (test only)", "rrf_k": s.rrf_k, "candidates": s.retrieval_candidates, "questions": len(dataset["questions"]),
    }
    run = EvaluationRun(id=uuid.uuid4(), organization_id=org_id, created_by=principal.user.id, dataset=body.dataset, config=config, status="queued", summary={})
    db.add(run)
    await db.flush()
    enqueue(db, "evaluate", org_id, run_id=str(run.id))
    audit.record(db, request, "evaluation.started", user=principal.user, organization_id=org_id, resource_type="evaluation", resource_id=run.id, summary=dataset["name"])
    await db.commit()
    await db.refresh(run)
    return _run_out(run)


@router.get("/results")
async def list_results(principal: OrgAdmin, db: DB) -> dict:
    rows = await db.scalars(select(EvaluationRun).where(EvaluationRun.organization_id == principal.scope.organization_id).order_by(EvaluationRun.created_at.desc()).limit(50))
    return {"runs": [_run_out(r) for r in rows]}


async def _load(db, principal, run_id: uuid.UUID) -> tuple[EvaluationRun, list[EvaluationResult]]:
    run = await db.scalar(select(EvaluationRun).where(EvaluationRun.id == run_id, EvaluationRun.organization_id == principal.scope.organization_id))
    if run is None:
        raise not_found("Evaluation")
    rows = await db.scalars(select(EvaluationResult).where(EvaluationResult.run_id == run_id).order_by(EvaluationResult.question_id, EvaluationResult.strategy))
    return run, list(rows)


@router.get("/results/{run_id}")
async def read_result(run_id: uuid.UUID, principal: OrgAdmin, db: DB) -> dict:
    run, rows = await _load(db, principal, run_id)
    return {**_run_out(run), "results": [{k: getattr(r, k) for k in ("strategy", "question_id", "question", "metrics", "retrieved", "answer")} for r in rows]}


@router.get("/results/{run_id}/export")
async def export_result(run_id: uuid.UUID, principal: OrgAdmin, db: DB) -> Response:
    run, rows = await _load(db, principal, run_id)
    keys = sorted({k for r in rows for k in r.metrics})
    body = [[r.strategy, r.question_id, r.question, *(r.metrics.get(k, "") if r.metrics.get(k) is not None else "" for k in keys), r.answer or ""] for r in rows]
    return csv_response([["strategy", "question_id", "question", *keys, "answer"], *body], f"nexus-evaluation-{run.created_at:%Y%m%d-%H%M}.csv")
