"""Query expansion and context compression that need no model call."""

import re

from app.core.text import containment, sentences

# Workplace abbreviations people type but documents rarely use (and the reverse).
_EXPANSIONS = {
    "wfh": "remote work home",
    "pto": "paid time off annual leave vacation",
    "vacation": "annual leave",
    "holiday": "annual leave public holiday",
    "mfa": "multi-factor authentication",
    "2fa": "multi-factor authentication",
    "sso": "single sign-on",
    "pii": "personal data",
    "gdpr": "personal data protection",
    "dsar": "data subject access request",
    "sev1": "severity 1 critical",
    "sev-1": "severity 1 critical",
    "rca": "root cause analysis post-incident review",
    "onboarding": "new employee joining",
    "maternity": "parental leave",
    "paternity": "parental leave",
    "sick": "sick leave illness",
    "quit": "resignation notice termination",
    "laptop": "device equipment",
    "pr": "pull request code review",
    "ci": "continuous integration pipeline",
    "retention": "retain keep deletion period",
}


def expand(query: str) -> str:
    """Extra terms for the lexical search only; the dense query stays as written."""
    words = re.findall(r"[a-z0-9\-]+", query.lower())
    extra = [_EXPANSIONS[w] for w in dict.fromkeys(words) if w in _EXPANSIONS]
    return " ".join([query, *extra])


def compress(query: str, text: str, budget: int) -> str:
    """Keep the sentences closest to the question, in their original order, within a character budget."""
    if len(text) <= budget:
        return text
    parts = sentences(text)
    order = sorted(range(len(parts)), key=lambda i: containment(query, parts[i]), reverse=True)
    keep: set[int] = set()
    used = 0
    for i in order:
        if used + len(parts[i]) + 1 > budget and keep:
            continue
        keep.add(i)
        used += len(parts[i]) + 1
        if used >= budget:
            break
    out = []
    for i in sorted(keep):
        if out and i - 1 not in keep:
            out.append("[...]")
        out.append(parts[i])
    return " ".join(out)[: budget + 200]
