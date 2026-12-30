import asyncio
import json
import logging
import uuid
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import exists, func, select, update

from app.agents.llm import LLMError
from app.agents.runner import run_agents
from app.agents.state import Emit, _no_emit
from app.core.config import get_settings
from app.core.deps import DB, Member, Scope
from app.core.errors import AppError, bad_request, not_found
from app.core.rate_limit import rate_limit
from app.db.models import AgentRun, Conversation, Feedback, Message
from app.db.session import session_factory
from app.retrieval.embeddings import ModelUnavailable
from app.schemas import (
    ChatIn,
    ConversationDetail,
    ConversationOut,
    ConversationPatch,
    FeedbackIn,
    MessageOut,
    Page,
)
from app.services import audit
from app.services.access import get_readable_document

router = APIRouter(tags=["chat"])
log = logging.getLogger("nexus.chat")
limited = Depends(rate_limit("chat"))


async def _own_conversation(db, scope: Scope, conversation_id: uuid.UUID) -> Conversation:
    """Conversations are private to their author, including from administrators."""
    conversation = await db.scalar(select(Conversation).where(
        Conversation.id == conversation_id, Conversation.organization_id == scope.organization_id, Conversation.user_id == scope.user_id,
    ))
    if conversation is None:
        raise not_found("Conversation")
    return conversation


async def _begin(db, scope: Scope, body: ChatIn) -> tuple[Conversation, Message, list[dict], list[dict]]:
    """Save the question. Returns the conversation, message, earlier turns and selected documents."""
    selected = []
    for document_id in dict.fromkeys(body.document_ids):
        document = await get_readable_document(db, scope, document_id)
        if document.current_version_id is None:
            raise bad_request("not_ready", f'"{document.title}" is still being processed. Try again when it is ready.')
        selected.append({"id": str(document.id), "title": document.title})
    history: list[dict] = []
    if body.conversation_id:
        conversation = await _own_conversation(db, scope, body.conversation_id)
        rows = await db.scalars(select(Message).where(Message.conversation_id == conversation.id).order_by(Message.created_at.desc()).limit(get_settings().history_turns))
        history = [{"role": m.role, "content": m.content} for m in reversed(rows.all())]
        conversation.updated_at = func.now()
    else:
        title = body.message.splitlines()[0]
        conversation = Conversation(id=uuid.uuid4(), organization_id=scope.organization_id, user_id=scope.user_id, title=title if len(title) <= 80 else title[:77].rstrip() + "...")
        db.add(conversation)
        await db.flush()
    message = Message(id=uuid.uuid4(), conversation_id=conversation.id, role="user", content=body.message, meta={"documents": selected} if selected else {})
    db.add(message)
    await db.commit()
    return conversation, message, history, selected


async def _answer(scope: Scope, conversation_id: uuid.UUID, body: ChatIn, history: list[dict], emit: Emit = _no_emit) -> MessageOut:
    outcome = await run_agents(scope, body.message, history=history, document_ids=list(dict.fromkeys(body.document_ids)), conversation_id=conversation_id, emit=emit)
    message = Message(
        id=uuid.uuid4(), conversation_id=conversation_id, role="assistant", content=outcome.answer, citations=outcome.citations, agent_run_id=outcome.run_id,
        meta={"status": outcome.status, "engine": outcome.engine, "verification": outcome.verification, "metrics": outcome.metrics},
    )
    async with session_factory()() as db:
        if await db.get(Conversation, conversation_id) is None:
            raise not_found("Conversation")  # deleted while the answer was being written
        db.add(message)
        await db.execute(update(Conversation).where(Conversation.id == conversation_id).values(updated_at=func.now()))
        await db.commit()
        await db.refresh(message)
    out = MessageOut.model_validate(message)
    out.steps = outcome.steps
    return out


def _explain(exc: Exception) -> dict:
    if isinstance(exc, AppError):
        return {"code": exc.code, "message": exc.message}
    if isinstance(exc, (LLMError, ModelUnavailable)):
        return {"code": "model_unavailable", "message": str(exc)}
    log.error("chat failed", exc_info=exc)
    return {"code": "internal_error", "message": "The answer could not be completed. Try sending the question again."}


@router.post("/chat", dependencies=[limited])
async def chat(body: ChatIn, principal: Member, db: DB) -> dict:
    conversation, question, history, _ = await _begin(db, principal.scope, body)
    try:
        answer = await _answer(principal.scope, conversation.id, body, history)
    except (LLMError, ModelUnavailable) as exc:
        raise AppError(503, "model_unavailable", str(exc)) from exc
    return {"conversation_id": conversation.id, "user_message_id": question.id, "message": answer}


@router.post("/chat/stream", dependencies=[limited])
async def chat_stream(body: ChatIn, principal: Member, db: DB, request: Request) -> StreamingResponse:
    """Server-sent events: conversation, run, step, token, draft_reset, notice, message, error.

    Every step event is emitted by the graph node itself, when it starts and when it ends."""
    scope = principal.scope
    conversation, question, history, _ = await _begin(db, scope, body)
    queue: asyncio.Queue[dict | None] = asyncio.Queue()

    async def work() -> None:
        try:
            message = await _answer(scope, conversation.id, body, history, queue.put)
            await queue.put({"type": "message", "message": message.model_dump(mode="json")})
        except Exception as exc:
            await queue.put({"type": "error", **_explain(exc), "request_id": request.state.request_id})
        finally:
            queue.put_nowait(None)

    async def events() -> AsyncIterator[str]:
        task = asyncio.create_task(work())
        try:
            first = {"type": "conversation", "conversation_id": str(conversation.id), "title": conversation.title, "user_message_id": str(question.id)}
            yield f"data: {json.dumps(first)}\n\n"
            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=15)
                except TimeoutError:
                    yield ": keep-alive\n\n"  # a laptop model can think for a while
                    continue
                if event is None:
                    break
                yield f"data: {json.dumps(event, default=str)}\n\n"
        finally:
            task.cancel()  # the reader left, so stop using the model

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"})


@router.get("/conversations")
async def list_conversations(
    principal: Member, db: DB, q: Annotated[str | None, Query(max_length=200)] = None, saved: bool | None = None,
    page: Annotated[int, Query(ge=1)] = 1, page_size: Annotated[int, Query(ge=1, le=100)] = 30,
) -> Page[ConversationOut]:
    scope = principal.scope
    query = select(Conversation).where(Conversation.organization_id == scope.organization_id, Conversation.user_id == scope.user_id)
    if saved is not None:
        query = query.where(Conversation.is_saved == saved)
    if q:
        pattern = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        query = query.where(Conversation.title.ilike(pattern) | exists().where(Message.conversation_id == Conversation.id, Message.content.ilike(pattern)))
    total = await db.scalar(select(func.count()).select_from(query.subquery()))
    rows = await db.scalars(query.order_by(Conversation.updated_at.desc()).offset((page - 1) * page_size).limit(page_size))
    return Page(items=[ConversationOut.model_validate(c) for c in rows], total=total or 0, page=page, page_size=page_size)


@router.get("/conversations/{conversation_id}")
async def read_conversation(conversation_id: uuid.UUID, principal: Member, db: DB) -> ConversationDetail:
    conversation = await _own_conversation(db, principal.scope, conversation_id)
    rows = await db.execute(
        select(Message, Feedback, AgentRun.steps).outerjoin(Feedback, (Feedback.message_id == Message.id) & (Feedback.user_id == principal.user.id))
        .outerjoin(AgentRun, AgentRun.id == Message.agent_run_id).where(Message.conversation_id == conversation_id).order_by(Message.created_at)
    )
    messages = []
    for message, feedback, steps in rows:
        out = MessageOut.model_validate({**{k: getattr(message, k) for k in ("id", "role", "content", "citations", "meta", "agent_run_id", "created_at")}, "steps": steps or []})
        out.feedback = {"rating": feedback.rating, "comment": feedback.comment} if feedback else None
        messages.append(out)
    return ConversationDetail(**ConversationOut.model_validate(conversation).model_dump(), messages=messages)


@router.patch("/conversations/{conversation_id}")
async def update_conversation(conversation_id: uuid.UUID, body: ConversationPatch, principal: Member, db: DB) -> ConversationOut:
    conversation = await _own_conversation(db, principal.scope, conversation_id)
    values = body.model_dump(exclude_none=True)
    if values:
        # Renaming or saving shouldn't move a conversation to the top of the list.
        await db.execute(update(Conversation).where(Conversation.id == conversation_id).values(**values, updated_at=Conversation.updated_at))
        await db.commit()
        await db.refresh(conversation)
    return ConversationOut.model_validate(conversation)


@router.delete("/conversations/{conversation_id}", status_code=204)
async def delete_conversation(conversation_id: uuid.UUID, principal: Member, db: DB) -> None:
    await db.delete(await _own_conversation(db, principal.scope, conversation_id))
    await db.commit()


@router.put("/messages/{message_id}/feedback")
async def give_feedback(message_id: uuid.UUID, body: FeedbackIn, request: Request, principal: Member, db: DB) -> dict:
    message = await db.scalar(select(Message).where(Message.id == message_id, Message.role == "assistant"))
    if message is None:
        raise not_found("Message")
    await _own_conversation(db, principal.scope, message.conversation_id)
    row = await db.scalar(select(Feedback).where(Feedback.message_id == message_id, Feedback.user_id == principal.user.id))
    if row is None:
        row = Feedback(organization_id=principal.scope.organization_id, message_id=message_id, user_id=principal.user.id)
        db.add(row)
    row.rating, row.comment = body.rating, body.comment
    audit.record(db, request, "answer.rated", user=principal.user, organization_id=principal.scope.organization_id, resource_type="message", resource_id=message_id, summary=body.rating)
    await db.commit()
    return {"rating": row.rating, "comment": row.comment}
