"""Create the demo organization, its people and its document library.

    python scripts/seed_data.py            create anything missing, keep the rest
    python scripts/seed_data.py --reset    delete the demo organization first

Documents go through the same ingestion pipeline as an upload, and the sample
conversation is produced by the real agents, so nothing here is pre-written."""

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from sqlalchemy import select  # noqa: E402

from app.agents.runner import run_agents  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.core.deps import Scope  # noqa: E402
from app.core.errors import AppError  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.db.models import (  # noqa: E402
    Conversation,
    Department,
    Document,
    DocumentVersion,
    Membership,
    Message,
    Organization,
    User,
)
from app.db.session import dispose, session_factory  # noqa: E402
from app.ingestion.worker import drain  # noqa: E402
from app.retrieval import vector_store  # noqa: E402
from app.services.documents import add_file, enqueue  # noqa: E402

DEMO = ROOT / "demo-data"
ORG_NAME, ORG_SLUG = "Meridian Works (Demo)", "meridian-works-demo"
PASSWORD = os.environ.get("DEMO_PASSWORD", "NexusDemo!2026")
DEPARTMENTS = ["Engineering", "Legal", "People Operations", "Security"]
PEOPLE = [
    ("admin@nexus.example", "Amara Osei", "org_admin", "Legal", False),
    ("manager@nexus.example", "Tomas Lindqvist", "department_manager", "Engineering", False),
    ("employee@nexus.example", "Lena Ortiz", "employee", "People Operations", False),
    ("superadmin@nexus.example", "Platform Operator", None, None, True),
]


async def reset() -> None:
    async with session_factory()() as db:
        organization = await db.scalar(select(Organization).where(Organization.slug == ORG_SLUG, Organization.is_demo))
        if organization:
            keys = (await db.scalars(select(DocumentVersion.storage_key).where(DocumentVersion.organization_id == organization.id))).all()
            versions = (await db.scalars(select(DocumentVersion.id).where(DocumentVersion.organization_id == organization.id))).all()
            for version_id in versions:
                await vector_store.delete_version(version_id)
            await db.delete(organization)
            for user in await db.scalars(select(User).where(User.email.in_([p[0] for p in PEOPLE]))):
                await db.delete(user)
            await db.commit()
            for key in keys:
                (get_settings().storage_dir / key).unlink(missing_ok=True)
            print("Removed the previous demo organization")


async def seed_people(db) -> tuple[Organization, dict[str, Department], dict[str, User]]:
    organization = await db.scalar(select(Organization).where(Organization.slug == ORG_SLUG))
    if organization is None:
        organization = Organization(name=ORG_NAME, slug=ORG_SLUG, is_demo=True, settings={})
        db.add(organization)
        await db.flush()
    departments = {d.name: d for d in await db.scalars(select(Department).where(Department.organization_id == organization.id))}
    for name in DEPARTMENTS:
        if name not in departments:
            departments[name] = Department(organization_id=organization.id, name=name, description="")
            db.add(departments[name])
    await db.flush()
    users = {}
    for email, name, role, department, is_super in PEOPLE:
        user = await db.scalar(select(User).where(User.email == email))
        if user is None:
            user = User(email=email, full_name=name, password_hash=hash_password(PASSWORD), is_superadmin=is_super, preferences={})
            db.add(user)
            await db.flush()
            if role:
                db.add(Membership(organization_id=organization.id, user_id=user.id, role=role, department_id=departments[department].id))
        users[email] = user
    await db.commit()
    return organization, departments, users


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--reset", action="store_true")
    parser.add_argument("--queue-only", action="store_true", help="leave indexing to the running worker (needed when Qdrant is embedded in the API)")
    args = parser.parse_args()
    if get_settings().environment == "production" and "DEMO_PASSWORD" not in os.environ:
        sys.exit("Refusing to create accounts with the published demo password in production. Set DEMO_PASSWORD first.")
    if args.reset:
        await reset()
    async with session_factory()() as db:
        organization, departments, users = await seed_people(db)
        admin = Scope(organization.id, users["admin@nexus.example"].id, "org_admin", departments["Legal"].id)
        for item in json.loads((DEMO / "manifest.json").read_text())["documents"]:
            if await db.scalar(select(Document.id).where(Document.organization_id == organization.id, Document.title == item["title"])):
                continue
            try:
                await add_file(
                    db, admin, file_name=item["file"], data=(DEMO / item["file"]).read_bytes(), title=item["title"], access_level=item["access"],
                    department_id=departments[item["department"]].id, description="Synthetic demo document", is_demo=True,
                )
                await db.commit()
                print("Added", item["title"])
            except AppError as exc:
                await db.rollback()
                print("Skipped", item["title"], "-", exc.message)
        pending = (await db.scalars(select(DocumentVersion.id).where(DocumentVersion.organization_id == organization.id, DocumentVersion.status == "failed"))).all()
        for version_id in pending:
            enqueue(db, "ingest", organization.id, version_id=str(version_id))
        await db.commit()
    if not args.queue_only:
        print("Indexing (the first run loads the search models)...")
        await drain()
        await wait_for_other_workers(organization)
        await sample_conversation(organization, users["employee@nexus.example"], departments["People Operations"])
        async with session_factory()() as db:
            for title, status, error in await db.execute(
                select(Document.title, DocumentVersion.status, DocumentVersion.error).join(DocumentVersion, DocumentVersion.document_id == Document.id).where(Document.organization_id == organization.id).order_by(Document.title)
            ):
                print(f"  {status:<10} {title}" + (f"  ({error})" if error else ""))
    print("\nDemo accounts (password for all:", PASSWORD + ")")
    for email, name, role, *_ in PEOPLE:
        print(f"  {email:<28} {name}, {role or 'platform super admin'}")
    await vector_store.close()
    await dispose()


async def wait_for_other_workers(organization: Organization, timeout: float = 600) -> None:
    """A running API may have picked up some of the files. Wait until all of them have finished."""
    for _ in range(int(timeout)):
        async with session_factory()() as db:
            if not await db.scalar(select(DocumentVersion.id).where(DocumentVersion.organization_id == organization.id, DocumentVersion.status.in_(("queued", "processing"))).limit(1)):
                return
        await asyncio.sleep(1)
        await drain()


async def sample_conversation(organization: Organization, user: User, department: Department) -> None:
    async with session_factory()() as db:
        if await db.scalar(select(Conversation.id).where(Conversation.user_id == user.id).limit(1)):
            return
    scope = Scope(organization.id, user.id, "employee", department.id)
    questions = ["How many days per week can I work remotely under the 2026 policy?", "How far in advance do I have to request it?"]
    async with session_factory()() as db:
        conversation = Conversation(organization_id=organization.id, user_id=user.id, title="Sample: remote work in 2026", is_demo=True, is_saved=True)
        db.add(conversation)
        await db.commit()
        history: list[dict] = []
        for question in questions:
            result = await run_agents(scope, question, history=history, conversation_id=conversation.id)
            db.add(Message(conversation_id=conversation.id, role="user", content=question))
            await db.flush()
            db.add(Message(
                conversation_id=conversation.id, role="assistant", content=result.answer, citations=result.citations, agent_run_id=result.run_id,
                meta={"status": result.status, "engine": result.engine, "verification": result.verification, "metrics": result.metrics},
            ))
            await db.commit()
            history += [{"role": "user", "content": question}, {"role": "assistant", "content": result.answer}]
    print("Created a sample conversation")


if __name__ == "__main__":
    asyncio.run(main())
