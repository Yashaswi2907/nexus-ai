"""Local embedding models behind one small interface.

"hashing" needs no model download. It is a bag-of-words projection for tests and CI,
not a semantic model, and must be chosen explicitly: there is no silent fallback,
because vectors from different models can't be compared."""

import asyncio
import hashlib
import logging
import threading
from typing import Protocol

import numpy as np

from app.core.config import get_settings
from app.core.text import terms

log = logging.getLogger("nexus.embeddings")


class ModelUnavailable(RuntimeError):
    pass


class Embedder(Protocol):
    name: str
    dimension: int

    def encode(self, texts: list[str]) -> np.ndarray: ...


class HashingEmbedder:
    name = "hashing-512"
    dimension = 512

    def encode(self, texts: list[str]) -> np.ndarray:
        out = np.zeros((len(texts), self.dimension), dtype=np.float32)
        for row, text in enumerate(texts):
            for term in terms(text):
                digest = int.from_bytes(hashlib.blake2b(term.encode(), digest_size=8).digest(), "big")
                out[row, digest % self.dimension] += 1.0 if digest >> 63 else -1.0
        norms = np.linalg.norm(out, axis=1, keepdims=True)
        return out / np.where(norms == 0, 1, norms)


class SentenceTransformerEmbedder:
    def __init__(self, model: str, device: str, batch_size: int):
        try:
            from sentence_transformers import SentenceTransformer

            self._model = SentenceTransformer(model, device=device)
        except ImportError as exc:
            raise ModelUnavailable('Install the local models with: pip install -e ".[ml]"') from exc
        except Exception as exc:
            raise ModelUnavailable(f"Embedding model {model} could not be loaded. Run scripts/download_models.py once while online. ({exc})") from exc
        self.name = model
        self.dimension = len(self._model.encode(["dimension probe"])[0])
        self._batch = batch_size
        # BGE models expect an instruction on queries but not on passages.
        self.query_prefix = "Represent this sentence for searching relevant passages: " if "bge-" in model.lower() else ""

    def encode(self, texts: list[str]) -> np.ndarray:
        return self._model.encode(texts, batch_size=self._batch, normalize_embeddings=True, show_progress_bar=False)


_instance: Embedder | None = None
_lock = threading.Lock()


def get_embedder() -> Embedder:
    global _instance
    with _lock:
        if _instance is None:
            s = get_settings()
            if s.embedding_provider == "hashing":
                _instance = HashingEmbedder()
            else:
                log.info("loading embedding model %s", s.embedding_model)
                _instance = SentenceTransformerEmbedder(s.embedding_model, s.model_device, s.embedding_batch_size)
        return _instance


async def embed_texts(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    return (await asyncio.to_thread(lambda: get_embedder().encode(texts))).tolist()


async def embed_query(text: str) -> list[float]:
    def run():
        model = get_embedder()
        return model.encode([getattr(model, "query_prefix", "") + text])[0].tolist()

    return await asyncio.to_thread(run)
