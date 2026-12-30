"""Structure-aware chunking: chunks never cross a section or page boundary, so every
citation can name one page and one section."""

from dataclasses import dataclass

from app.core.config import get_settings
from app.core.text import estimate_tokens, sentences
from app.ingestion.parsers import Page


@dataclass
class Chunk:
    ordinal: int
    page_number: int
    section: str
    content: str
    token_count: int


def _split(text: str, limit: int, is_table: bool) -> list[str]:
    if len(text) <= limit:
        return [text]
    units = text.splitlines() if is_table else sentences(text)
    pieces: list[str] = []
    joiner = "\n" if is_table else " "
    for unit in units:
        while len(unit) > limit:  # a single enormous sentence or row
            cut = unit.rfind(" ", 0, limit)
            cut = cut if cut > limit // 2 else limit
            pieces.append(unit[:cut])
            unit = unit[cut:].strip()
        if pieces and len(pieces[-1]) + len(unit) + 1 <= limit:
            pieces[-1] += joiner + unit
        else:
            pieces.append(unit)
    return pieces


def chunk_pages(pages: list[Page]) -> list[Chunk]:
    s = get_settings()
    chunks: list[Chunk] = []
    buffer: list[str] = []
    key: tuple[int, str] | None = None

    def flush() -> None:
        nonlocal buffer
        if buffer and key:
            content = "\n".join(buffer)
            chunks.append(Chunk(len(chunks), key[0], key[1], content, estimate_tokens(content)))
        buffer = []

    for page in pages:
        for block in page.blocks:
            if block["type"] == "heading":
                continue  # the heading travels as the chunk's section
            if key != (page.number, block["section"]):
                flush()
                key = (page.number, block["section"])
            for piece in _split(block["text"], s.chunk_max_chars, block["type"] == "table"):
                size = sum(len(b) + 1 for b in buffer)
                if buffer and (size + len(piece) > s.chunk_max_chars or size >= s.chunk_target_chars):
                    # Carry the last sentence over when a section continues, to keep references intact.
                    tail = sentences(buffer[-1])[-1] if block["type"] == "paragraph" else ""
                    flush()
                    if 0 < len(tail) < 220 and len(tail) + len(piece) < s.chunk_max_chars:
                        buffer = [tail]
                buffer.append(piece)
    flush()
    if not chunks:  # headings only
        text = "\n".join(b["text"] for p in pages for b in p.blocks)
        chunks.append(Chunk(0, pages[0].number, "", text[: s.chunk_max_chars], estimate_tokens(text)))
    return chunks
