"""Small, dependency-free text helpers shared by retrieval, verification and comparison."""

import re

_SENTENCE = re.compile(r"(?<=[.!?])[\"')\]]*\s+(?=[A-Z0-9\"'(\[])")
_ABBREVIATION = re.compile(r"\b(?:e\.g|i\.e|etc|vs|No|Dr|Mr|Ms|Mrs|Inc|Ltd|approx|Sec|Art)\.$")
_WORD = re.compile(r"[a-z0-9]+(?:[.,'][a-z0-9]+)*")
STOPWORDS = frozenset(
    """a an and any are as at be been being but by can could did do does for from had has have he her his how i if in into is it
    its may me might more most must my no nor not of on or our per shall she should so some such than that the their them then
    there these they this those to too up us was we were what when where which who whom why will with would you your about
    tell show give please explain describe according many much also only during each all""".split()
)
_NUMBER_WORDS = {w: str(i) for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve".split())}


def sentences(text: str) -> list[str]:
    out: list[str] = []
    for line in text.splitlines():
        parts = _SENTENCE.split(line.strip())
        for part in parts:
            if out and _ABBREVIATION.search(out[-1]) and part and part is not parts[0]:
                out[-1] += " " + part
            elif part.strip():
                out.append(part.strip())
    return out


def stem(word: str) -> str:
    for suffix in ("ations", "ation", "ments", "ment", "ingly", "ings", "ing", "edly", "ies", "ed", "es", "s", "ly"):
        if word.endswith(suffix) and len(word) - len(suffix) >= 4:
            word = word[: -len(suffix)] + ("y" if suffix == "ies" else "")
            break
    return word[:-1] if word.endswith("e") and len(word) > 4 else word


def terms(text: str) -> list[str]:
    """Content words, lightly stemmed, with number words normalised ("three" -> "3")."""
    words = (w.replace(",", "").replace("'s", "") for w in _WORD.findall(text.lower()))
    return [stem(_NUMBER_WORDS.get(w, w)) for w in words if w not in STOPWORDS]


def numbers(text: str) -> set[str]:
    return {t.rstrip(".") for t in terms(text) if any(c.isdigit() for c in t)}


def containment(claim: str, source: str) -> float:
    """Share of the claim's content words that occur in the source."""
    c = set(terms(claim))
    return len(c & set(terms(source))) / len(c) if c else 0.0


def estimate_tokens(text: str) -> int:
    return max(1, round(len(text) / 4))
