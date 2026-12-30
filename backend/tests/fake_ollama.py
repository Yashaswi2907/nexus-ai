"""A test double for Ollama's HTTP API: same endpoints, same streaming NDJSON format.

It isn't a language model. Tests queue the text it should return, which makes it possible
to check how the agents handle good answers, hallucinations, malformed JSON and crashes."""

import asyncio
import json
from collections.abc import Callable

import uvicorn


class FakeOllama:
    def __init__(self, model: str = "llama3.2:3b"):
        self.model = model
        self.requests: list[dict] = []
        self.answers: list[str | Callable[[dict], str]] = []
        self.structured: dict[str, dict | str | Callable[[dict], dict]] = {}
        self.fail_after_tokens: int | None = None

    async def app(self, scope, receive, send):
        if scope["type"] == "lifespan":
            while True:
                message = await receive()
                await send({"type": message["type"] + ".complete"})
                if message["type"] == "lifespan.shutdown":
                    return
        body = b""
        while True:
            message = await receive()
            body += message.get("body", b"")
            if not message.get("more_body"):
                break
        await send({"type": "http.response.start", "status": 200, "headers": [(b"content-type", b"application/x-ndjson")]})
        if scope["path"] == "/api/tags":
            await send({"type": "http.response.body", "body": json.dumps({"models": [{"name": self.model, "size": 1}]}).encode()})
            return
        request = json.loads(body)
        self.requests.append(request)
        reply = self._reply(request)
        pieces = [reply[i : i + 12] for i in range(0, len(reply), 12)]
        for n, piece in enumerate(pieces):
            if self.fail_after_tokens is not None and "format" not in request and n >= self.fail_after_tokens:
                await send({"type": "http.response.body", "body": json.dumps({"error": "model runner crashed"}).encode() + b"\n"})
                return
            line = {"message": {"role": "assistant", "content": piece}, "done": False}
            await send({"type": "http.response.body", "body": json.dumps(line).encode() + b"\n", "more_body": True})
        done = {"message": {"role": "assistant", "content": ""}, "done": True, "prompt_eval_count": 100, "eval_count": 20}
        await send({"type": "http.response.body", "body": json.dumps(done).encode() + b"\n"})

    def _reply(self, request: dict) -> str:
        if schema := request.get("format"):
            value = self.structured.get(schema["title"])
            value = value(request) if callable(value) else value
            return value if isinstance(value, str) else json.dumps(value if value is not None else {"unexpected": True})
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        return answer(request) if callable(answer) else answer

    def prompts(self) -> str:
        return "\n".join(m["content"] for r in self.requests for m in r["messages"])

    async def start(self):
        self._server = uvicorn.Server(uvicorn.Config(self.app, host="127.0.0.1", port=0, log_level="error", interface="asgi3"))
        self._task = asyncio.create_task(self._server.serve())
        while not self._server.started:
            await asyncio.sleep(0.01)
        self.url = f"http://127.0.0.1:{self._server.servers[0].sockets[0].getsockname()[1]}"

    async def stop(self):
        self._server.should_exit = True
        await self._task
