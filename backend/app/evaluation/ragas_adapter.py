"""Optional RAGAS scoring with a local judge. Needs: pip install -e ".[ragas]" and a running Ollama.

RAGAS makes several model calls per answer, so it is slow on a laptop and off by default."""

import importlib.util
import logging
import os

from app.core.config import get_settings

log = logging.getLogger("nexus.ragas")
# RAGAS reports usage to its maintainers unless told not to. Nothing here may leave the machine.
os.environ["RAGAS_DO_NOT_TRACK"] = "true"


def is_installed() -> bool:
    return all(importlib.util.find_spec(m) for m in ("ragas", "langchain_ollama", "langchain_huggingface"))


async def score(question: str, answer: str, contexts: list[str], model: str) -> dict[str, float]:
    from langchain_huggingface import HuggingFaceEmbeddings
    from langchain_ollama import ChatOllama
    from ragas.dataset_schema import SingleTurnSample
    from ragas.embeddings import LangchainEmbeddingsWrapper
    from ragas.llms import LangchainLLMWrapper
    from ragas.metrics import Faithfulness, ResponseRelevancy

    s = get_settings()
    judge = LangchainLLMWrapper(ChatOllama(model=model, base_url=s.ollama_url, temperature=0))
    embeddings = LangchainEmbeddingsWrapper(HuggingFaceEmbeddings(model_name=s.embedding_model))
    sample = SingleTurnSample(user_input=question, response=answer, retrieved_contexts=contexts)
    out = {}
    for name, metric in {"ragas_faithfulness": Faithfulness(llm=judge), "ragas_answer_relevancy": ResponseRelevancy(llm=judge, embeddings=embeddings)}.items():
        try:
            out[name] = float(await metric.single_turn_ascore(sample))
        except Exception as exc:  # a small judge often returns malformed output; report no score rather than a made-up one
            log.warning("ragas metric %s failed: %s", name, exc)
    return out
