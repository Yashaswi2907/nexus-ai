"""Tests run against a real PostgreSQL database and an in-process Qdrant.

Set TEST_DATABASE_URL to a database that may be wiped. Model weights aren't needed:
the hashing embedder and lexical reranker stand in, and Ollama is replaced by a small
HTTP server that speaks its protocol (see fake_ollama.py)."""

import io
import os
import tempfile
import uuid
from pathlib import Path

os.environ.update({
    "ENVIRONMENT": "test", "DATABASE_URL": os.environ.get("TEST_DATABASE_URL", "postgresql+asyncpg://nexus:nexus@localhost:5432/nexus_test"),
    "QDRANT_URL": ":memory:", "STORAGE_DIR": tempfile.mkdtemp(prefix="nexus-test-"), "JWT_SECRET": "test-secret-that-is-long-enough-for-hs256", "RATE_LIMIT_ENABLED": "false",
    "OLLAMA_URL": "http://127.0.0.1:9", "LOG_LEVEL": "ERROR", "RUN_WORKER_IN_API": "false",
})
if not os.environ.get("RUN_MODEL_TESTS"):
    os.environ.update({"EMBEDDING_PROVIDER": "hashing", "RERANKER_PROVIDER": "lexical"})
os.environ.pop("REDIS_URL", None)

import httpx
import pytest
import pytest_asyncio
from alembic import command
from alembic.config import Config
from sqlalchemy import text

from app.agents import llm
from app.core.config import get_settings
from app.db.session import dispose, engine, session_factory
from app.ingestion.worker import drain
from app.main import app
from app.retrieval import vector_store
from tests.fake_ollama import FakeOllama

BACKEND = Path(__file__).resolve().parent.parent
PASSWORD = "Correct-horse-9"


def _migrate():
    config = Config(str(BACKEND / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    command.upgrade(config, "head")


@pytest_asyncio.fixture(scope="session", autouse=True)
async def database():
    import asyncio

    async with engine().begin() as c:
        await c.execute(text("DROP SCHEMA public CASCADE"))
        await c.execute(text("CREATE SCHEMA public"))
    await asyncio.to_thread(_migrate)  # the real migrations, so they are tested too
    yield
    await vector_store.close()
    await dispose()


class Person:
    """A signed-in user with their own HTTP client."""

    def __init__(self, client: httpx.AsyncClient, session: dict):
        self.http, self.session = client, session
        self.use(session)

    def use(self, session: dict) -> None:
        self.session = session
        self.http.headers["Authorization"] = f"Bearer {session['access_token']}"

    @property
    def user(self) -> dict:
        return self.session["user"]

    def __getattr__(self, name):
        return getattr(self.http, name)

    async def upload(self, name: str, data: bytes, **form) -> dict:
        r = await self.http.post("/api/v1/documents/upload", files=[("files", (name, data))], data=form or {"access_level": "restricted"})
        assert r.status_code == 207, r.text
        item = r.json()[0]
        assert item["ok"], item
        await drain()
        return (await self.http.get(f"/api/v1/documents/{item['document']['id']}")).json()


def new_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


@pytest_asyncio.fixture
async def anonymous():
    async with new_client() as c:
        yield c


@pytest_asyncio.fixture
async def people():
    """Factory: await people(), await people(org="Acme"), await people(invited_by=admin, role=..., department_id=...)."""
    clients = []

    async def make(org: str | None = None, invited_by: Person | None = None, role: str = "employee", department_id: str | None = None) -> Person:
        client = new_client()
        clients.append(client)
        body = {"email": f"{uuid.uuid4().hex[:12]}@example.com", "full_name": "Test Person", "password": PASSWORD}
        if invited_by:
            r = await invited_by.post("/api/v1/admin/invitations", json={"email": body["email"], "role": role, "department_id": department_id})
            assert r.status_code == 201, r.text
            body["invitation_token"] = r.json()["invitation_token"]
        r = await client.post("/api/v1/auth/register", json=body)
        assert r.status_code == 201, r.text
        person = Person(client, r.json())
        if org:
            r = await person.post("/api/v1/organizations", json={"name": org})
            assert r.status_code == 201, r.text
            person.use(r.json())
        return person

    yield make
    for c in clients:
        await c.aclose()


@pytest_asyncio.fixture
async def admin(people) -> Person:
    return await people(org=f"Org {uuid.uuid4().hex[:6]}")


@pytest_asyncio.fixture
async def db():
    async with session_factory()() as session:
        yield session


@pytest_asyncio.fixture
async def ollama(monkeypatch):
    server = FakeOllama()
    await server.start()
    monkeypatch.setattr(get_settings(), "ollama_url", server.url)
    llm.clear_cache()
    yield server
    await server.stop()
    llm.clear_cache()


@pytest.fixture(autouse=True)
def _fresh_model_cache():
    llm.clear_cache()


def make_pdf(sections: list[tuple[str, list[str]]], title: str = "Test policy") -> bytes:
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate

    out, styles = io.BytesIO(), getSampleStyleSheet()
    story = [Paragraph(title, styles["Title"])]
    for i, (heading, paragraphs) in enumerate(sections):
        if i:
            story.append(PageBreak())
        story.append(Paragraph(heading, styles["Heading2"]))
        story += [Paragraph(p, styles["BodyText"]) for p in paragraphs]
    SimpleDocTemplate(out).build(story)
    return out.getvalue()


TRAVEL_PDF_SECTIONS = [
    ("1. Booking travel", ["Employees must book flights at least fourteen days before departure.", "Economy class is required for flights shorter than six hours."]),
    ("2. Meals", ["The daily meal allowance is 60 USD in North America.", "Alcohol is not reimbursed."]),
    ("3. Expense reports", ["Expense reports must be submitted within 30 days of returning.", "Receipts are required for every expense above 25 USD."]),
]


@pytest.fixture
def travel_pdf() -> bytes:
    # A unique line keeps each test's file from being a duplicate of another's.
    return make_pdf([*TRAVEL_PDF_SECTIONS, ("4. Reference", [f"Document reference {uuid.uuid4().hex}."])], "Business Travel Policy")
