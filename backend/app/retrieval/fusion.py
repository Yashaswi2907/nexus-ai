"""Ways to combine the dense and lexical rankings."""

from collections import defaultdict
from collections.abc import Hashable, Sequence


def reciprocal_rank_fusion(rankings: Sequence[Sequence[Hashable]], k: int = 60) -> list[tuple[Hashable, float]]:
    """RRF(d) = sum over rankings of 1 / (k + rank(d)), with ranks starting at 1."""
    scores: dict[Hashable, float] = defaultdict(float)
    for ranking in rankings:
        for rank, item in enumerate(ranking, start=1):
            scores[item] += 1.0 / (k + rank)
    return sorted(scores.items(), key=lambda kv: kv[1], reverse=True)


def weighted_score_fusion(
    dense: list[tuple[Hashable, float]], lexical: list[tuple[Hashable, float]], dense_weight: float = 0.5
) -> list[tuple[Hashable, float]]:
    """Min-max normalise each list, then blend. The baseline RRF is benchmarked against."""
    scores: dict[Hashable, float] = defaultdict(float)
    for results, weight in ((dense, dense_weight), (lexical, 1 - dense_weight)):
        if not results:
            continue
        values = [s for _, s in results]
        low, spread = min(values), max(values) - min(values)
        for item, score in results:
            scores[item] += weight * ((score - low) / spread if spread else 1.0)
    return sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
