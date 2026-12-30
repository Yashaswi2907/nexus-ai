"""Metric definitions. Each is a pure function so the numbers can be checked by hand."""

from collections.abc import Sequence

from app.core.config import get_settings


def matches(expected: dict, title: str, text: str) -> bool:
    return expected["document"] == title and expected["contains"].lower() in " ".join(text.split()).lower()


def recall_at_k(found_per_expected: Sequence[bool]) -> float | None:
    """Share of the expected facts present in the top K passages."""
    return sum(found_per_expected) / len(found_per_expected) if found_per_expected else None


def precision_at_k(relevance: Sequence[bool], k: int) -> float:
    """Share of the K slots filled with a relevant passage."""
    return sum(relevance[:k]) / k if k else 0.0


def reciprocal_rank(relevance: Sequence[bool]) -> float:
    return next((1 / rank for rank, hit in enumerate(relevance, 1) if hit), 0.0)


def faithfulness(verification: dict) -> float | None:
    """Share of the first complete draft's statements that the evidence supported."""
    return verification["supported"] / verification["total"] if verification.get("total") else None


def citation_accuracy(citations: list[dict], expected: list[dict]) -> float | None:
    """Share of cited passages that the dataset marks as relevant. Independent of our own verifier."""
    if not citations or not expected:
        return None
    return sum(any(matches(x, c["title"], c["passage"]) for x in expected) for c in citations) / len(citations)


def cosine(a: Sequence[float], b: Sequence[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    norm = (sum(x * x for x in a) * sum(y * y for y in b)) ** 0.5
    return max(0.0, dot / norm) if norm else 0.0


def estimated_cost(compute_ms: float) -> float:
    """Electricity only: assumed watts x time x price. An estimate, and labelled as one in the interface."""
    s = get_settings()
    return s.inference_watts / 1000 * (compute_ms / 3_600_000) * s.electricity_price_per_kwh


def mean(values) -> float | None:
    present = [v for v in values if v is not None]
    return sum(present) / len(present) if present else None
