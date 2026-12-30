"""Clause-level comparison of two document versions.

Deterministic by design: every line is a real sentence from one of the files,
so the result needs no verification step and works without a language model."""

import re
import uuid
from difflib import SequenceMatcher

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.guard import sanitize
from app.core.text import sentences, terms
from app.db.models import DocumentPage

SAME, CHANGED = 0.97, 0.42


def similarity(a: str, b: str) -> float:
    if a == b:
        return 1.0
    ta, tb = terms(a), terms(b)
    if not ta or not tb:
        return 0.0
    overlap = 2 * len(set(ta) & set(tb)) / (len(set(ta)) + len(set(tb)))
    if overlap < 0.25:
        return overlap
    ratio = SequenceMatcher(None, ta, tb, autojunk=False).ratio()
    return min(0.96, max(ratio, overlap)) if ta != tb else 1.0


def word_diff(a: str, b: str) -> list[dict]:
    wa, wb = a.split(), b.split()
    return [
        {"op": op, "base": " ".join(wa[i1:i2]), "target": " ".join(wb[j1:j2])}
        for op, i1, i2, j1, j2 in SequenceMatcher(None, wa, wb, autojunk=False).get_opcodes()
    ]


def _heading_key(heading: str) -> str:
    return re.sub(r"^\W*\d+(\.\d+)*\.?\s*", "", heading).strip().lower()


async def load_sections(db: AsyncSession, version_id: uuid.UUID) -> dict[str, dict]:
    pages = (await db.scalars(select(DocumentPage).where(DocumentPage.version_id == version_id).order_by(DocumentPage.page_number))).all()
    sections: dict[str, dict] = {}
    for page in pages:
        for block in page.blocks:
            if block["type"] == "heading":
                continue
            entry = sections.setdefault(_heading_key(block["section"]), {"title": block["section"] or "Introduction", "clauses": []})
            entry["clauses"] += [{"text": sanitize(s), "page": page.page_number, "section": block["section"]} for s in sentences(block["text"])]
    return sections


def _pair_sections(base: dict, target: dict) -> list[tuple[str | None, str | None]]:
    pairs: list[tuple[str | None, str | None]] = [(k, k) for k in base if k in target]
    left, right = [k for k in base if k not in target], [k for k in target if k not in base]
    for key in left:
        best = max(right, key=lambda r: SequenceMatcher(None, key, r).ratio(), default=None)
        if best is not None and SequenceMatcher(None, key, best).ratio() > 0.6:
            right.remove(best)
            pairs.append((key, best))
        else:
            pairs.append((key, None))
    pairs += [(None, r) for r in right]
    position = {k: i for i, k in enumerate(target)} | {}
    return sorted(pairs, key=lambda p: position.get(p[1], list(base).index(p[0]) if p[0] in base else 0) if p[1] or p[0] else 0)


def diff_clauses(base: list[dict], target: list[dict]) -> list[dict]:
    scored = sorted(
        ((similarity(b["text"], t["text"]), i, j) for i, b in enumerate(base) for j, t in enumerate(target)), key=lambda s: -s[0]
    )
    match_b: dict[int, tuple[int, float]] = {}
    used_t: set[int] = set()
    for score, i, j in scored:
        if score < CHANGED:
            break
        if i not in match_b and j not in used_t:
            match_b[i] = (j, score)
            used_t.add(j)
    by_target = {j: (i, score) for i, (j, score) in match_b.items()}
    rows = []
    for j, t in enumerate(target):
        if j not in by_target:
            rows.append({"kind": "added", "base": None, "target": t})
            continue
        i, score = by_target[j]
        kind = "common" if score >= SAME else "changed"
        row = {"kind": kind, "base": base[i], "target": t}
        if kind == "changed":
            row["diff"] = word_diff(base[i]["text"], t["text"])
        rows.append(row)
    rows += [{"kind": "removed", "base": b, "target": None} for i, b in enumerate(base) if i not in match_b]
    return rows


async def compare_versions(db: AsyncSession, base_version: uuid.UUID, target_version: uuid.UUID) -> dict:
    base, target = await load_sections(db, base_version), await load_sections(db, target_version)
    counts = {"common": 0, "changed": 0, "added": 0, "removed": 0}
    sections = []
    for b, t in _pair_sections(base, target):
        rows = diff_clauses(base[b]["clauses"] if b is not None else [], target[t]["clauses"] if t is not None else [])
        for row in rows:
            counts[row["kind"]] += 1
        if rows:
            sections.append({"title": target[t]["title"] if t is not None else base[b]["title"], "rows": rows})
    total = sum(counts.values())
    return {"counts": counts, "similarity": round(counts["common"] / total, 3) if total else 0.0, "sections": sections}
