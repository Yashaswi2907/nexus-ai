"""Cross-encoder reranking: reads the query and passage together, unlike embeddings."""

import asyncio
import threading
from typing import Protocol

from app.core.config import get_settings
from app.core.text import containment
from app.retrieval.embeddings import ModelUnavailable


class Reranker(Protocol):
    name: str

    def score(self, query: str, passages: list[str]) -> list[float]: ...


class LexicalReranker:
    """Word overlap, for tests and CI where no model weights are available."""

    name = "lexical-overlap"

    def score(self, query: str, passages: list[str]) -> list[float]:
        return [containment(query, p) for p in passages]


class CrossEncoderReranker:
    def __init__(self, model: str, device: str):
        try:
            import torch
            from sentence_transformers import CrossEncoder

            self._model = CrossEncoder(model, device=device, max_length=512)
            self._sigmoid = torch.nn.Sigmoid()
        except ImportError as exc:
            raise ModelUnavailable('Install the local models with: pip install -e ".[ml]"') from exc
        except Exception as exc:
            raise ModelUnavailable(f"Reranker {model} could not be loaded. Run scripts/download_models.py once while online. ({exc})") from exc
        self.name = model

    def score(self, query: str, passages: list[str]) -> list[float]:
        pairs = [(query, p) for p in passages]
        return [float(s) for s in self._model.predict(pairs, activation_fn=self._sigmoid, batch_size=16, show_progress_bar=False)]


_instance: Reranker | None = None
_lock = threading.Lock()


def get_reranker() -> Reranker:
    global _instance
    with _lock:
        if _instance is None:
            s = get_settings()
            _instance = LexicalReranker() if s.reranker_provider == "lexical" else CrossEncoderReranker(s.reranker_model, s.model_device)
        return _instance


async def rerank_scores(query: str, passages: list[str]) -> list[float]:
    return await asyncio.to_thread(lambda: get_reranker().score(query, passages)) if passages else []
