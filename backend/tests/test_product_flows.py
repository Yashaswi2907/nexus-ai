"""Documents, search, agents, conversations, administration and evaluation, through the API."""

import json
import uuid

import pytest
from sqlalchemy import func, select

from app.core.config import get_settings
from app.db.models import AgentRun, DocumentChunk, Job
from app.evaluation import runner as evaluation
from app.ingestion import pipeline
from app.ingestion.worker import drain
from app.observability import requests as request_metrics
from app.retrieval import vector_store
from tests.conftest import make_pdf

API = "/api/v1"
PLAN = {"complexity": "simple", "needs_comparison": False, "sub_questions": []}


def approve_all(request: dict) -> dict:
    statements = request["messages"][1]["content"].split("STATEMENTS\n")[1]
    return {"supported": [True] * len(statements.splitlines())}


async def stream(person, body: dict) -> list[dict]:
    r = await person.post(f"{API}/chat/stream", json=body)
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
    return [json.loads(line[6:]) for line in r.text.splitlines() if line.startswith("data: ")]


# --- documents ---


async def test_upload_index_search_delete(admin, travel_pdf, db):
    doc = await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    version = doc["latest_version"]
    assert (version["status"], version["page_count"]) == ("ready", 4) and version["chunk_count"] >= 4
    hit = (await admin.post(f"{API}/search", json={"query": "daily meal allowance"})).json()["hits"][0]
    assert hit["page_number"] == 2 and hit["section"] == "2. Meals" and "60 USD" in hit["text"]
    assert hit["ranks"]["dense"] and hit["ranks"]["lexical"]
    content = (await admin.get(f"{API}/documents/{doc['id']}/content")).json()
    assert content["total_pages"] == 4 and content["pages"][1]["page_number"] == 2
    download = await admin.get(f"{API}/documents/{doc['id']}/download")
    assert download.content == travel_pdf and "attachment" in download.headers["content-disposition"]
    before = (await vector_store.health())["vectors"]
    assert (await admin.delete(f"{API}/documents/{doc['id']}")).status_code == 204
    assert (await admin.post(f"{API}/search", json={"query": "daily meal allowance"})).json()["hits"] == []
    await drain()
    assert (await vector_store.health())["vectors"] == before - version["chunk_count"]
    assert await db.scalar(select(func.count()).where(DocumentChunk.document_id == uuid.UUID(doc["id"]))) == 0


async def test_duplicates_are_reported_with_the_existing_document(admin, travel_pdf):
    doc = await admin.upload("travel.pdf", travel_pdf)
    r = (await admin.post(f"{API}/documents/upload", files=[("files", ("copy.pdf", travel_pdf))])).json()[0]
    assert not r["ok"] and r["error"]["code"] == "duplicate_document" and r["error"]["details"]["document_id"] == doc["id"]


async def test_new_version_replaces_the_old_one_in_search_but_keeps_it_comparable(admin):
    ref = uuid.uuid4().hex
    v1 = await admin.upload("rules.txt", f"# Limits\n\nThe spending limit is 100 USD per trip.\n\nReference {ref}.".encode(), access_level="organization")
    r = await admin.post(f"{API}/documents/{v1['id']}/versions", files={"file": ("rules.txt", f"# Limits\n\nThe spending limit is 250 USD per trip.\n\nReference {ref}.".encode())})
    assert r.status_code == 201
    await drain()
    doc = (await admin.get(f"{API}/documents/{v1['id']}")).json()
    assert [v["version_number"] for v in doc["versions"]] == [2, 1] and doc["current_version_id"] == doc["versions"][0]["id"]
    text = " ".join(h["text"] for h in (await admin.post(f"{API}/search", json={"query": "spending limit per trip"})).json()["hits"])
    assert "250 USD" in text and "100 USD" not in text
    result = (await admin.post(f"{API}/compare", json={"document_ids": [doc["id"], doc["id"]], "version_ids": [doc["versions"][1]["id"], doc["versions"][0]["id"]]})).json()
    assert result["comparisons"][0]["counts"] == {"common": 1, "changed": 1, "added": 0, "removed": 0}


async def test_reindex_and_rename(admin, travel_pdf):
    doc = await admin.upload("travel.pdf", travel_pdf)
    r = await admin.patch(f"{API}/documents/{doc['id']}", json={"title": "Voyage handbook"})
    assert r.json()["title"] == "Voyage handbook"
    await drain()
    assert (await admin.post(f"{API}/search", json={"query": "voyage handbook"})).json()["hits"]
    assert (await admin.post(f"{API}/documents/{doc['id']}/reindex")).json() == {"queued": 1}
    await drain()
    assert (await admin.get(f"{API}/documents/{doc['id']}")).json()["latest_version"]["status"] == "ready"


async def test_failed_processing_is_explained(admin):
    r = await admin.post(f"{API}/documents/upload", files=[("files", ("broken.pdf", b"%PDF-1.7 " + uuid.uuid4().bytes))])
    await drain()
    version = (await admin.get(f"{API}/documents/{r.json()[0]['document']['id']}")).json()["latest_version"]
    assert version["status"] == "failed" and "PDF" in version["error"]


async def test_temporary_failures_are_retried(admin, db, monkeypatch):
    async def unavailable(_):
        raise ConnectionError("Qdrant is restarting")

    monkeypatch.setattr(pipeline, "embed_texts", unavailable)
    r = await admin.post(f"{API}/documents/upload", files=[("files", ("a.txt", f"Some text {uuid.uuid4()}".encode()))])
    await drain()
    version_id = r.json()[0]["document"]["latest_version"]["id"]
    job = await db.scalar(select(Job).where(Job.payload["version_id"].astext == version_id))
    assert (job.status, job.attempts) == ("queued", 1) and "restarting" in job.error


async def test_listing_filters_and_pagination(admin):
    for i in range(3):
        await admin.upload(f"note {i}.txt", f"Note {i} {uuid.uuid4()}".encode())
    await admin.upload("sheet.csv", f"a,b\n1,{uuid.uuid4()}\n".encode())
    page = (await admin.get(f"{API}/documents", params={"page_size": 2, "sort": "title"})).json()
    assert page["total"] == 4 and [d["title"] for d in page["items"]] == ["note 0", "note 1"]
    assert (await admin.get(f"{API}/documents", params={"file_type": "csv", "status": "ready"})).json()["total"] == 1
    assert (await admin.get(f"{API}/documents", params={"q": "note 2"})).json()["total"] == 1
    assert (await admin.get(f"{API}/documents", params={"q": "%"})).json()["total"] == 0  # wildcards are literal


# --- agents, without a language model ---


async def test_answer_quotes_evidence_with_page_citations(admin, travel_pdf):
    await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    events = await stream(admin, {"message": "What is the daily meal allowance in North America?"})
    kinds = [e["type"] for e in events]
    assert kinds[:2] == ["conversation", "run"] and kinds[-1] == "message"
    finished = [e["key"] for e in events if e["type"] == "step" and e["status"] == "done"]
    assert finished == ["understand", "plan", "retrieve", "generate", "verify"]
    assert all(e["duration_ms"] >= 0 for e in events if e["type"] == "step" and e["status"] == "done")
    message = events[-1]["message"]
    assert "60 USD" in message["content"] and "[1]" in message["content"]
    assert message["citations"][0]["page_number"] == 2 and message["meta"]["status"] == "verified" and message["meta"]["engine"] == "extractive"


async def test_follow_up_uses_the_conversation(admin, travel_pdf):
    await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    first = (await admin.post(f"{API}/chat", json={"message": "When must expense reports be submitted?"})).json()
    second = (await admin.post(f"{API}/chat", json={"message": "And are receipts required for it?", "conversation_id": first["conversation_id"]})).json()
    assert "25 USD" in second["message"]["content"]
    detail = (await admin.get(f"{API}/conversations/{first['conversation_id']}")).json()
    assert [m["role"] for m in detail["messages"]] == ["user", "assistant"] * 2 and detail["messages"][1]["steps"]


async def test_abstains_after_bounded_retries(admin, travel_pdf, db):
    await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    r = (await admin.post(f"{API}/chat", json={"message": "Which zebra won the volcano lottery?"})).json()["message"]
    assert r["meta"]["status"] == "abstained" and r["citations"] == []
    run = await db.get(AgentRun, uuid.UUID(r["agent_run_id"]))
    assert [s["key"] for s in run.steps].count("retrieve") == 1 + get_settings().max_retrieval_retries and run.retries == 1


async def test_comparison_uses_both_documents(admin):
    for year, days in ((2024, "two"), (2026, "three")):
        await admin.upload(f"Remote Work Policy {year}.pdf", make_pdf([("Remote days", [f"Eligible employees may work remotely up to {days} days per week."]), ("Other", [f"Ref {uuid.uuid4().hex}."])], f"Remote Work Policy {year}"), access_level="organization")
    r = (await admin.post(f"{API}/chat", json={"message": "Compare the 2024 and 2026 remote work policies"})).json()["message"]
    assert "two days" in r["content"] and "three days" in r["content"] and len({c["document_id"] for c in r["citations"]}) == 2
    assert "research" in [s["key"] for s in r["steps"]]


async def test_summary_reads_the_selected_document(admin, travel_pdf):
    doc = await admin.upload("travel.pdf", travel_pdf)
    r = (await admin.post(f"{API}/chat", json={"message": "Summarize this document", "document_ids": [doc["id"]]})).json()["message"]
    assert "fourteen days" in r["content"] and "60 USD" in r["content"] and "30 days" in r["content"]


# --- agents, with a (scripted) language model ---


@pytest.fixture
def model(ollama):
    ollama.structured = {"_PlanOutput": PLAN, "_Judgement": approve_all, "ResearchNotes": {"findings": [], "agreements": [], "contradictions": []}, "_Rewrite": {"standalone_question": "What is the meal allowance?"}}
    return ollama


async def test_llm_answer_streams_and_counts_tokens(admin, travel_pdf, model):
    await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    model.answers = ["The daily meal allowance is 60 USD in North America [S1]."]
    events = await stream(admin, {"message": "What is the daily meal allowance?"})
    assert "".join(e["text"] for e in events if e["type"] == "token") == model.answers[0]
    meta = events[-1]["message"]["meta"]
    assert meta["engine"] == "ollama:llama3.2:3b" and meta["status"] == "verified"
    assert meta["metrics"]["prompt_tokens"] == 100 * len(model.requests) and meta["metrics"]["completion_tokens"] == 20 * len(model.requests)


async def test_hallucination_triggers_a_rewrite_with_feedback(admin, travel_pdf, model):
    await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    model.answers = ["The daily meal allowance is 95 USD [S1].", "The daily meal allowance is 60 USD [S1]."]
    events = await stream(admin, {"message": "What is the daily meal allowance?"})
    assert any(e["type"] == "draft_reset" for e in events) and "95 is not in the cited source" in model.prompts()
    message = events[-1]["message"]
    assert message["content"] == "The daily meal allowance is 60 USD [1]." and message["meta"]["metrics"]["retries"] == 1


async def test_persistent_hallucination_is_removed(admin, travel_pdf, model):
    await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    model.answers = ["The daily meal allowance is 60 USD [S1]. Employees also receive 500 USD for clothing [S1]."]
    message = (await admin.post(f"{API}/chat", json={"message": "What is the daily meal allowance?"})).json()["message"]
    assert "500" not in message["content"] and message["meta"]["status"] == "partial"
    assert message["meta"]["verification"]["removed"][0]["reason"]
    assert sum("format" not in r for r in model.requests) == 1 + get_settings().max_generation_retries


async def test_model_abstention_is_respected(admin, travel_pdf, model):
    await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    model.answers = ["INSUFFICIENT_EVIDENCE"]
    message = (await admin.post(f"{API}/chat", json={"message": "Is there a meal allowance for dogs?"})).json()["message"]
    assert message["meta"]["status"] == "abstained" and "INSUFFICIENT" not in message["content"]


async def test_model_crash_falls_back_to_quoting(admin, travel_pdf, model):
    await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    model.answers, model.fail_after_tokens = ["The daily meal allowance is something long enough to stream."], 2
    events = await stream(admin, {"message": "What is the daily meal allowance?"})
    assert any(e["type"] == "notice" for e in events)
    message = events[-1]["message"]
    assert "60 USD" in message["content"] and message["meta"]["engine"] == "extractive"


async def test_malformed_structured_output_uses_the_rules(admin, travel_pdf, model):
    await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    model.structured = {k: "{not json" for k in model.structured}
    model.answers = ["The daily meal allowance is 60 USD in North America [S1]."]
    message = (await admin.post(f"{API}/chat", json={"message": "What is the daily meal allowance?"})).json()["message"]
    assert message["meta"]["status"] == "verified"


async def test_missing_model_can_be_configured_as_an_error(admin, monkeypatch):
    monkeypatch.setattr(get_settings(), "llm_fallback", "error")
    r = await admin.post(f"{API}/chat", json={"message": "What is the meal allowance?"})
    assert r.status_code == 503 and "ollama pull" in r.json()["error"]["message"]


# --- conversations ---


async def test_conversation_management_and_feedback(admin):
    chat = (await admin.post(f"{API}/chat", json={"message": "Hello"})).json()
    url = f"{API}/conversations/{chat['conversation_id']}"
    assert (await admin.patch(url, json={"title": "Renamed", "is_saved": True})).json()["is_saved"]
    assert (await admin.get(f"{API}/conversations", params={"saved": True, "q": "renam"})).json()["total"] == 1
    feedback = f"{API}/messages/{chat['message']['id']}/feedback"
    await admin.put(feedback, json={"rating": "helpful"})
    await admin.put(feedback, json={"rating": "incorrect", "comment": "Wrong page"})
    assert (await admin.get(url)).json()["messages"][1]["feedback"] == {"rating": "incorrect", "comment": "Wrong page"}
    assert (await admin.get(f"{API}/analytics/overview")).json()["feedback"] == {"helpful": 0, "partially_correct": 0, "incorrect": 1}
    assert (await admin.delete(url)).status_code == 204
    assert (await admin.get(url)).status_code == 404


# --- administration and measurement ---


async def test_analytics_start_empty_and_then_count_real_activity(admin, people, travel_pdf):
    empty = (await admin.get(f"{API}/analytics/overview", params={"days": 7})).json()
    assert empty["totals"]["questions"] == 0 and empty["totals"]["average_latency_ms"] is None and len(empty["daily"]) == 7
    doc = await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    person = await people(invited_by=admin)
    await person.post(f"{API}/chat", json={"message": "What is the daily meal allowance?"})
    full = (await admin.get(f"{API}/analytics/overview", params={"days": 7})).json()
    assert full["totals"]["questions"] == 1 and full["daily"][-1]["questions"] == 1 and full["scope"] == "organization"
    assert full["most_cited"] == [{"document_id": doc["id"], "title": "travel", "answers": 1}]
    assert (await person.get(f"{API}/analytics/overview")).json()["scope"] == "you"


async def test_days_follow_the_readers_time_zone(admin):
    from datetime import datetime
    from zoneinfo import ZoneInfo

    await admin.post(f"{API}/chat", json={"message": "Which zebra won the lottery?"})
    for zone in ("Pacific/Kiritimati", "Pacific/Pago_Pago"):  # 25 hours apart, so always different dates
        daily = (await admin.get(f"{API}/analytics/overview", params={"days": 3, "tz": zone})).json()["daily"]
        assert daily[-1] == {"date": datetime.now(ZoneInfo(zone)).date().isoformat(), "questions": 1, "answered": 0}
    assert (await admin.get(f"{API}/analytics/overview", params={"tz": "Mars/Olympus"})).status_code == 400


async def test_monitoring_reports_measured_requests_and_steps(admin, travel_pdf):
    await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    await admin.post(f"{API}/chat", json={"message": "What is the daily meal allowance?"})
    await admin.get(f"{API}/documents/{uuid.uuid4()}")
    await request_metrics.flush()
    data = (await admin.get(f"{API}/admin/monitoring")).json()
    assert data["requests"]["rejected"] >= 1 and data["requests"]["total"] == data["requests"]["successful"] + data["requests"]["rejected"] + data["requests"]["failed"]
    assert {"Finding evidence", "Verifying the answer"} <= {s["label"] for s in data["steps"]} and data["ingestion"]["ready"] == 1
    assert any(r["route"] == "/api/v1/documents/{document_id}" for r in data["routes"])


async def test_audit_log_records_and_exports(admin, travel_pdf):
    doc = await admin.upload("travel.pdf", travel_pdf)
    await admin.delete(f"{API}/documents/{doc['id']}")
    logs = (await admin.get(f"{API}/admin/audit-logs", params={"action": "document"})).json()
    assert [i["action"] for i in logs["items"]] == ["document.deleted", "document.uploaded"] and logs["items"][0]["request_id"]
    export = await admin.get(f"{API}/admin/audit-logs/export")
    assert "document.deleted" in export.text and export.headers["content-type"].startswith("text/csv")


async def test_departments_and_settings(admin):
    dep = (await admin.post(f"{API}/admin/departments", json={"name": "Finance"})).json()
    assert (await admin.post(f"{API}/admin/departments", json={"name": "finance"})).status_code == 409
    doc = await admin.upload("budget.txt", f"Budget {uuid.uuid4()}".encode(), access_level="department", department_id=dep["id"])
    assert (await admin.delete(f"{API}/admin/departments/{dep['id']}")).status_code == 204
    assert (await admin.get(f"{API}/documents/{doc['id']}")).json()["access_level"] == "restricted"
    r = (await admin.patch(f"{API}/admin/settings", json={"strategy": "hybrid", "top_k": 4})).json()
    assert (r["strategy"], r["top_k"], r["ollama_reachable"]) == ("hybrid", 4, False)
    services = {s["name"]: s["status"] for s in (await admin.get(f"{API}/admin/health")).json()["services"]}
    assert services["PostgreSQL"] == services["Qdrant"] == "ok" and services["Ollama"] == "off"


async def test_evaluation_measures_the_real_pipeline(admin, monkeypatch, travel_pdf):
    dataset = {"id": "tiny", "name": "Tiny", "description": "", "questions": [
        {"id": "t1", "question": "What is the daily meal allowance?", "expected": [{"document": "travel", "contains": "60 USD"}], "reference": "60 USD"},
        {"id": "t2", "question": "Which zebra won the volcano lottery?", "expected": [], "reference": "Not covered"},
    ]}
    for module in ("app.evaluation.runner", "app.api.v1.evaluations"):
        monkeypatch.setattr(f"{module}.load_dataset", lambda _: dataset)
        monkeypatch.setattr(f"{module}.dataset_names", lambda: ["tiny"])
    assert (await admin.get(f"{API}/evaluations/results")).json() == {"runs": []}
    r = await admin.post(f"{API}/evaluations/run", json={"dataset": "tiny"})
    assert r.status_code == 409 and r.json()["error"]["details"]["missing"] == ["travel"]
    await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    run = (await admin.post(f"{API}/evaluations/run", json={"dataset": "tiny", "include_answers": True, "top_k": 3})).json()
    assert run["status"] == "queued" and (await admin.post(f"{API}/evaluations/run", json={"dataset": "tiny"})).status_code == 409
    await drain()
    done = (await admin.get(f"{API}/evaluations/results/{run['id']}")).json()
    assert done["status"] == "completed", done["error"]
    best = done["summary"]["hybrid_rerank"]
    assert best["recall_at_k"] == 1 and best["mrr"] == 1 and best["abstained_correctly"] == 1 and best["citation_accuracy"] == 1 and best["faithfulness"] == 1
    assert len(done["results"]) == 6 and all(x["metrics"]["retrieval_ms"] > 0 for x in done["results"])
    assert "hybrid_rerank" in (await admin.get(f"{API}/evaluations/results/{run['id']}/export")).text


async def test_the_shipped_dataset_matches_the_demo_documents():
    import sys

    sys.path.insert(0, str(pipeline.__file__).split("/backend/")[0] + "/scripts")
    from demo_content import DOCUMENTS

    text = {d["title"]: json.dumps(d) for d in DOCUMENTS}
    for q in evaluation.load_dataset("demo_library_v1")["questions"]:
        for x in q["expected"]:
            fragment = x["contains"].split(";")[0]  # table rows gain their column names during parsing
            assert fragment in text[x["document"]], (q["id"], fragment)


async def test_super_admin_sees_counts_but_no_content(people, admin, travel_pdf, db):
    from app.db.models import User

    doc = await admin.upload("travel.pdf", travel_pdf, access_level="organization")
    operator = await people()
    (await db.get(User, uuid.UUID(operator.user["id"]))).is_superadmin = True
    await db.commit()
    orgs = (await operator.get(f"{API}/platform/overview")).json()["organizations"]
    org_id = admin.user["active"]["organization_id"]
    assert next(o for o in orgs if o["id"] == org_id)["documents"] == 1
    assert (await operator.get(f"{API}/documents/{doc['id']}")).status_code == 403
    await operator.patch(f"{API}/platform/organizations/{org_id}", json={"is_active": False})
    assert (await admin.get(f"{API}/documents")).status_code == 403
    await operator.patch(f"{API}/platform/organizations/{org_id}", json={"is_active": True})
    assert (await admin.get(f"{API}/documents")).status_code == 200
