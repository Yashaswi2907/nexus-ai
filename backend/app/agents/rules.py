"""Rule-based behaviour for each agent.

Used when Ollama isn't available ("extractive" mode) and when a small local model
returns something unusable. Answers built here only quote sentences from the evidence."""

import math
import re

from app.agents.guard import REDACTED, sanitize
from app.agents.state import Finding, Plan, ResearchNotes
from app.core.text import containment, numbers, sentences, terms
from app.retrieval.pipeline import Evidence
from app.retrieval.reranker import rerank_scores

_GREETING = re.compile(r"^\W*(hi|hello|hey|good (morning|afternoon|evening)|thanks?( you)?|thank you.*|ok(ay)?|bye|goodbye|who are you|what can you do)\W*$", re.IGNORECASE)
_COMPARE = re.compile(r"\b(compare|comparison|differ(s|ence|ences|ent)?|versus|vs\.?|chang(ed|es)|contradict\w*|conflict(s|ing)?|inconsisten\w*)\b", re.IGNORECASE)
_SUMMARY = re.compile(r"\b(summari[sz]e|summary|overview|key points|main points|tl;?dr)\b", re.IGNORECASE)
_FOLLOW_UP = re.compile(r"\b(it|its|that|this|those|these|they|them|their|there|same|he|she|one|ones)\b", re.IGNORECASE)
_CONTINUES = re.compile(r"^\W*(and|but|what about|how about|also|then|so|why|when|who|where)\b", re.IGNORECASE)
_CLAUSE = re.compile(r"\?\s+|;\s+|,?\s+(?:and|also)\s+(?=(?:what|how|who|when|where|which|why|is|are|can|do|does)\b)", re.IGNORECASE)

_PROCEDURE = re.compile(r"\b(how (do|can|should) (i|we|you)|how to|steps?|procedure|process for|walk me through)\b", re.IGNORECASE)
_YEAR = re.compile(r"\b(?:19|20)\d\d\b")
_COMPARE_WORDS = set(terms("compare comparison differ different difference differences versus changed changes change contradict conflict highlight identify find list between two version versions document documents report reports"))

CAPABILITIES = (
    "I answer questions using the documents you have access to, and show the exact passage behind each statement. "
    "Ask about a policy, compare two documents, or choose a document and ask for a summary."
)


def understand(question: str, history: list[dict]) -> Plan:
    """Classify the request and make a follow-up question self-contained."""
    if _GREETING.match(question):
        return Plan(intent="conversational", standalone_question=question)
    standalone = question
    previous = next((m["content"] for m in reversed(history) if m["role"] == "user" and not _GREETING.match(m["content"])), None)
    short = len(question.split()) <= 14
    if previous and short and (_FOLLOW_UP.search(question) or _CONTINUES.match(question)) and len(terms(question)) <= 6:
        carried = [w for w in re.findall(r"[\w\-]+", previous) if terms(w)]
        standalone = f"{question.rstrip('?. ')} ({' '.join(carried[:14])})?"
    intent = "comparison" if _COMPARE.search(question) else "summary" if _SUMMARY.search(question) else "question"
    return Plan(intent=intent, standalone_question=standalone)


def decompose(question: str) -> list[str]:
    parts = [p.strip(" ?.,") for p in _CLAUSE.split(question)]
    parts = [p for p in parts if len(terms(p)) >= 2]
    return parts[:4] if len(parts) > 1 else []


def broaden(question: str) -> str:
    """The retry query: content words only, which helps when phrasing hid the topic."""
    words = [w for w in re.findall(r"[\w\-]+", question) if terms(w)]
    return " ".join(dict.fromkeys(words)) or question


def align(evidence: dict[str, Evidence]) -> list[tuple[str, str, str, str]]:
    """Sentences from different documents that make the same point with different numbers."""
    items = [(ref, e.document_id, s) for ref, e in evidence.items() for s in sentences(sanitize(e.text)) if REDACTED not in s and len(terms(s)) >= 4]
    pairs, used = [], set()
    scored = []
    for i, (ra, da, sa) in enumerate(items):
        for j, (rb, db, sb) in enumerate(items[i + 1 :], i + 1):
            if da != db and numbers(sa) != numbers(sb) and (numbers(sa) or numbers(sb)):
                overlap = min(containment(sa, sb), containment(sb, sa))
                if overlap >= 0.4:
                    scored.append((overlap, i, j, ra, sa, rb, sb))
    for _, i, j, ra, sa, rb, sb in sorted(scored, key=lambda s: -s[0]):
        if i not in used and j not in used:
            used |= {i, j}
            pairs.append((ra, sa, rb, sb))
    return pairs


def research(evidence: dict[str, Evidence]) -> ResearchNotes:
    differences = [
        Finding(statement=f'{evidence[ra].title}: "{sa}" / {evidence[rb].title}: "{sb}"', sources=[ra, rb]) for ra, sa, rb, sb in align(evidence)
    ]
    return ResearchNotes(contradictions=differences)


def _logit(p: float) -> float:
    p = min(max(p, 1e-6), 1 - 1e-6)
    return math.log(p / (1 - p))


def _wrong_year(question: str, e: Evidence) -> bool:
    """A question about 2026 shouldn't be answered from a document titled 2024."""
    asked, titled = set(_YEAR.findall(question)), set(_YEAR.findall(e.title))
    return bool(asked and titled and not asked & titled)


async def _best_sentences(question: str, evidence: dict[str, Evidence], limit: int) -> list[tuple[float, str, str]]:
    usable = {r: e for r, e in evidence.items() if not _wrong_year(question, e)} or evidence
    pool: list[tuple[str, str, float]] = []
    seen: set[str] = set()
    for ref, e in usable.items():
        for s in sentences(sanitize(e.text)):
            key = " ".join(terms(s))
            if REDACTED in s or len(terms(s)) < 3 or key in seen or s.endswith("?"):
                continue
            seen.add(key)
            pool.append((ref, s, containment(question, f"{e.title} {e.section} {s}")))
    pool = sorted(pool, key=lambda p: -p[2])[:40]
    scores = await rerank_scores(question, [f"{usable[r].title}. {usable[r].section}. {s}" for r, s, _ in pool])
    ranked = sorted(((score, ref, s) for score, (ref, s, _) in zip(scores, pool, strict=True)), key=lambda t: -t[0])
    if not ranked:
        return []
    # Reranker scores bunch up near 1, so "close to the best" is judged on the log-odds scale.
    best = _logit(ranked[0][0])
    return [r for r in ranked if _logit(r[0]) >= best - 2.0][:limit]


async def _pick_differences(question: str, evidence: dict[str, Evidence], limit: int = 6) -> list[tuple[str, str, str, str]]:
    """All differences for "what changed?", or only the relevant ones when the question names a topic."""
    pairs = align(evidence)
    title_words = {t for e in evidence.values() for t in terms(e.title)}
    topic = [t for t in dict.fromkeys(terms(question)) if t not in title_words and t not in _COMPARE_WORDS]
    if not pairs or not topic:
        return pairs[:limit]
    wanted = " ".join(w for w in re.findall(r"[\w\-]+", question) if set(terms(w)) & set(topic))
    scores = await rerank_scores(wanted, [f"{sa} {sb}" for _, sa, _, sb in pairs])
    best = max(_logit(s) for s in scores)
    keep = [(s, p) for s, p in zip(scores, pairs, strict=True) if _logit(s) >= best - 1.6]
    return [p for _, p in sorted(keep, key=lambda k: -k[0])][:limit]


def _cite(sentence: str, ref: str) -> str:
    return f"{sentence[:-1].rstrip()} [{ref}]{sentence[-1]}" if sentence[-1:] in ".!?" else f"{sentence} [{ref}]."


async def extractive_answer(plan: Plan, evidence: dict[str, Evidence]) -> str:
    """Compose an answer entirely from quoted sentences."""
    question = plan.standalone_question
    if plan.intent == "comparison":
        groups: dict[str, list[str]] = {}
        for ra, sa, rb, sb in await _pick_differences(question, evidence):
            topic = re.sub(r"^[0-9.]+ *", "", evidence[ra].section) or "Difference"
            for ref, s in sorted([(ra, sa), (rb, sb)], key=lambda p: evidence[p[0]].title):
                groups.setdefault(topic, []).append(f"- {evidence[ref].title}: {_cite(s, ref)}")
        if groups:
            return "\n\n".join(f"**{topic}:**\n" + "\n".join(lines) for topic, lines in groups.items())
    if plan.intent == "summary":
        lines = []
        for ref, e in evidence.items():
            first = next((s for s in sentences(sanitize(e.text)) if REDACTED not in s and len(terms(s)) >= 4), None)
            if first:
                topic = re.sub(r"^[0-9.]+ *", "", e.section)
                lines.append(f"- **{topic}:** {_cite(first, ref)}" if topic else f"- {_cite(first, ref)}")
        return "\n".join(lines[:10])
    if _PROCEDURE.search(question) and evidence and not plan.sub_questions:
        ref, e = next(iter(evidence.items()))  # for "how do I", the whole best passage in order beats loose sentences
        steps = [s for s in sentences(sanitize(e.text)) if REDACTED not in s and len(terms(s)) >= 3][:7]
        if len(steps) > 1:
            return "\n".join(f"- {_cite(s, ref)}" for s in steps)
    groups = plan.sub_questions or [question]
    used: set[str] = set()
    blocks = []
    for part in groups:
        picked = [(ref, s) for _, ref, s in await _best_sentences(part, evidence, 2 if len(groups) > 1 else 3) if s not in used]
        used |= {s for _, s in picked}
        if picked:
            text = "\n".join(f"- {_cite(s, ref)}" for ref, s in picked) if len(picked) > 1 else _cite(picked[0][1], picked[0][0])
            blocks.append(f"**{part[0].upper()}{part[1:]}:**\n{text}" if len(groups) > 1 else text)
    return "\n\n".join(blocks)
