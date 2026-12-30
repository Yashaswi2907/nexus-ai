"""Claim extraction, support checks and citation numbering. Pure functions, no model needed."""

import re

from app.agents.guard import REDACTED, sanitize
from app.agents.state import Claim
from app.core.text import containment, numbers, sentences, terms
from app.retrieval.pipeline import Evidence

REF = re.compile(r"\[\s*(S\d+(?:\s*[,;]\s*S\d+)*)\s*\]", re.IGNORECASE)
_BULLET = re.compile(r"^\s*(?:[-*•]|\d+[.)])\s+")
_HEDGE = re.compile(
    r"\b(documents?|evidence|passages?|sources?|policy|policies)\b.{0,40}\b(do(es)? not|don't|doesn't|did not|is silent|are silent|not) (say|state|mention|specify|cover|include|address|contain)"
    r"|\b(not enough|insufficient|no) (information|evidence|detail)", re.IGNORECASE,
)
SUPPORTED, WEAK = 0.6, 0.3


def refs_in(text: str) -> list[str]:
    found = [r.strip().upper() for group in REF.findall(text) for r in re.split(r"[,;]", group)]
    return list(dict.fromkeys(found))


def without_refs(text: str) -> str:
    return re.sub(r"\s+([.,;:!?])", r"\1", REF.sub("", text)).strip()


def split_answer(answer: str) -> list[list[str]]:
    """Lines of sentences. A citation placed after a full stop stays with the sentence before it."""
    lines = []
    for line in answer.splitlines():
        line = re.sub(r"([.!?])\s*((?:\[\s*S\d+[^\]]*\]\s*)+)", lambda m: f" {m[2].strip()}{m[1]} ", line)
        lines.append(sentences(line))
    return lines


def is_factual(sentence: str) -> bool:
    plain = _BULLET.sub("", without_refs(sentence)).strip("*# ")
    return not (plain.endswith(":") or len(terms(plain)) < 2 or _HEDGE.search(plain))


def evidence_text(e: Evidence) -> str:
    return f"{e.title}. {e.section}. {sanitize(e.text)}"


def check_sentence(sentence: str, evidence: dict[str, Evidence]) -> Claim:
    """Citations must exist, every number must appear in the cited text, and most words must be there."""
    cited = refs_in(sentence)
    plain = _BULLET.sub("", without_refs(sentence)).strip()
    if not is_factual(sentence):
        return Claim(text=sentence, sources=[r for r in cited if r in evidence], status="not_a_claim", support=1.0)
    if REDACTED in sentence:
        return Claim(text=sentence, sources=[], status="unsupported", reason="Quotes a passage that was removed for safety")
    unknown = [r for r in cited if r not in evidence]
    valid = [r for r in cited if r in evidence]
    if not valid:
        # Attribute an uncited or wrongly cited sentence only when one passage clearly contains it.
        best = max(evidence, key=lambda r: containment(plain, evidence_text(evidence[r])), default=None)
        if best and containment(plain, evidence_text(evidence[best])) >= 0.75 and numbers(plain) <= numbers(evidence_text(evidence[best])):
            valid = [best]
        else:
            reason = f"Cites {', '.join(unknown)}, which doesn't exist" if unknown else "Has no source"
            return Claim(text=sentence, sources=[], status="unsupported", reason=reason)
    source = "\n".join(evidence_text(evidence[r]) for r in valid)
    support = containment(plain, source)
    missing = numbers(plain) - numbers(source)
    if missing:
        return Claim(text=sentence, sources=valid, status="unsupported", support=support, reason=f"{', '.join(sorted(missing))} is not in the cited source")
    if support >= SUPPORTED:
        return Claim(text=sentence, sources=valid, status="supported", support=support)
    return Claim(text=sentence, sources=valid, status="unsupported", support=support, reason="The cited source doesn't clearly say this")


def check_answer(answer: str, evidence: dict[str, Evidence]) -> list[list[Claim]]:
    return [[check_sentence(s, evidence) for s in line] for line in split_answer(answer)]


def rebuild(lines: list[list[Claim]]) -> str:
    """Supported sentences only, each carrying its validated references."""
    out: list[str] = []
    for line in lines:
        kept = []
        for c in line:
            if c.status == "unsupported":
                continue
            text = without_refs(c.text)
            if c.sources:
                tag = "".join(f"[{s}]" for s in c.sources)
                text = f"{text[:-1].rstrip()} {tag}{text[-1]}" if text[-1:] in ".!?" else f"{text} {tag}"
            kept.append(text)
        if kept or (not line and out and out[-1]):
            out.append(" ".join(kept))
    # A lead-in such as "Key changes:" is meaningless once everything under it has been removed.
    cleaned = [ln for i, ln in enumerate(out) if not (ln.rstrip("* ").endswith(":") and not any(x.strip() for x in out[i + 1 : i + 3]))]
    return "\n".join(cleaned).strip()


def number_citations(answer: str, evidence: dict[str, Evidence]) -> tuple[str, list[dict]]:
    """Turn internal [S3] references into reader-facing [1], [2] in order of appearance."""
    order: dict[str, int] = {}
    for ref in refs_in(answer):
        if ref in evidence:
            order.setdefault(ref, len(order) + 1)

    def swap(match: re.Match) -> str:
        nums = [order[r] for r in refs_in(match.group(0)) if r in order]
        return "".join(f"[{n}]" for n in nums)

    text = REF.sub(swap, answer)
    citations = [
        {
            "number": n, "chunk_id": e.chunk_id, "document_id": e.document_id, "version_id": e.version_id, "version_number": e.version_number, "title": e.title,
            "file_type": e.file_type, "page_number": e.page_number, "section": e.section, "passage": sanitize(e.text), "score": e.score, "ranks": e.ranks,
        }
        for ref, n in order.items() for e in [evidence[ref]]
    ]
    return text, citations
