"""Download the embedding and reranking models once (about 180 MB), then check that they load."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from app.core.config import get_settings  # noqa: E402
from app.retrieval.embeddings import get_embedder  # noqa: E402
from app.retrieval.reranker import get_reranker  # noqa: E402

s = get_settings()
print(f"Embedding model: {s.embedding_model}")
print(f"  ready, {get_embedder().dimension} dimensions")
print(f"Reranker: {s.reranker_model}")
good, bad = get_reranker().score("How many leave days do I get?", ["Employees receive 25 days of annual leave.", "The printer is on the second floor."])
if good <= bad:
    sys.exit("The reranker loaded but its scores look wrong.")
print("  ready")
print(f"\nLanguage model, downloaded separately by Ollama:\n  ollama pull {s.llm_model}")
