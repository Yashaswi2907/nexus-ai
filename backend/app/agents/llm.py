"""Local model access through Ollama's HTTP API."""

import json
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from app.core.config import get_settings

log = logging.getLogger("nexus.llm")
T = TypeVar("T", bound=BaseModel)
OnToken = Callable[[str], Awaitable[None]]


class LLMError(RuntimeError):
    pass


@dataclass
class Usage:
    prompt_tokens: int = 0
    completion_tokens: int = 0


_tags_cache: tuple[float, list[dict] | None] = (0.0, None)


async def installed_models(max_age: float = 10) -> list[dict] | None:
    """Models Ollama has downloaded, or None when Ollama can't be reached."""
    global _tags_cache
    stamp, models = _tags_cache
    if time.monotonic() - stamp < max_age and stamp:
        return models
    try:
        async with httpx.AsyncClient(timeout=3, trust_env=False) as http:
            response = await http.get(f"{get_settings().ollama_url}/api/tags")
            response.raise_for_status()
            models = [{"name": m["name"], "size": m.get("size", 0)} for m in response.json().get("models", [])]
    except (httpx.HTTPError, ValueError, KeyError):
        models = None
    _tags_cache = (time.monotonic(), models)
    return models


def clear_cache() -> None:
    global _tags_cache
    _tags_cache = (0.0, None)


async def is_ready(model: str) -> bool:
    names = {m["name"] for m in await installed_models() or []}
    return model in names or f"{model}:latest" in names


class OllamaChat:
    def __init__(self, model: str, usage: Usage | None = None):
        self.model = model
        self.usage = usage or Usage()

    async def chat(self, system: str, user: str, *, schema: dict | None = None, on_token: OnToken | None = None, max_tokens: int | None = None) -> str:
        s = get_settings()
        body = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "stream": True,
            "keep_alive": "10m",
            "options": {"temperature": 0.1, "num_ctx": s.llm_context_tokens, "num_predict": max_tokens or s.llm_max_output_tokens},
        }
        if schema:
            body["format"] = schema
        text = ""
        try:
            timeout = httpx.Timeout(s.llm_timeout_seconds, connect=5)
            async with httpx.AsyncClient(timeout=timeout, trust_env=False) as http, http.stream("POST", f"{s.ollama_url}/api/chat", json=body) as response:
                if response.status_code != 200:
                    detail = (await response.aread()).decode(errors="replace")[:300]
                    raise LLMError(f"Ollama returned {response.status_code}: {detail}")
                async for line in response.aiter_lines():
                    if not line:
                        continue
                    event = json.loads(line)
                    if event.get("error"):
                        raise LLMError(event["error"])
                    piece = event.get("message", {}).get("content", "")
                    if piece:
                        text += piece
                        if on_token:
                            await on_token(piece)
                    if event.get("done"):
                        self.usage.prompt_tokens += event.get("prompt_eval_count", 0)
                        self.usage.completion_tokens += event.get("eval_count", 0)
        except httpx.TimeoutException as exc:
            raise LLMError(f"{self.model} took longer than {s.llm_timeout_seconds:.0f} seconds to respond") from exc
        except (httpx.HTTPError, json.JSONDecodeError) as exc:
            raise LLMError(f"Could not talk to Ollama: {exc}") from exc
        return text.strip()

    async def structured(self, system: str, user: str, output: type[T], max_tokens: int = 500) -> T | None:
        """Schema-constrained output. None means the model failed, and the caller uses its rule-based path."""
        try:
            return output.model_validate_json(await self.chat(system, user, schema=output.model_json_schema(), max_tokens=max_tokens))
        except (LLMError, ValidationError) as exc:
            log.warning("structured output failed (%s): %s", output.__name__, str(exc)[:300])
            return None
