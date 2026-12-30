"""Turn each supported format into pages of structured blocks.

A block is {"type": "heading" | "paragraph" | "table", "text": str, "section": str}.
Page numbers are real for PDFs. DOCX has no fixed pages, so explicit and last-rendered
page breaks are counted; each XLSX sheet counts as one page."""

import csv
import io
import re
import statistics
from collections import Counter
from dataclasses import dataclass, field

from app.core.config import get_settings


class ParseError(Exception):
    """The message is shown to the person who uploaded the file."""


@dataclass
class Page:
    number: int
    blocks: list[dict] = field(default_factory=list)


_WS = re.compile(r"[ \t\u00a0]+")
_NUMBERED = re.compile(r"^\d+(\.\d+)*\.?\s+[A-Z][^.!?]{2,90}$")
_PAGE_NO = re.compile(r"^(page\s+)?\d+(\s*(of|/)\s*\d+)?$", re.IGNORECASE)


def clean(text: str) -> str:
    text = text.replace("\u00ad", "").replace("\ufb01", "fi").replace("\ufb02", "fl").replace("\x00", "")
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)
    lines = [_WS.sub(" ", line).strip() for line in text.splitlines()]
    return "\n".join(line for line in lines if line)


def table_text(rows: list[list]) -> str:
    """One line per row, with column names repeated so a row still makes sense on its own."""
    rows = [[_WS.sub(" ", str(c if c is not None else "")).replace("\n", " ").strip() for c in r] for r in rows]
    rows = [r for r in rows if any(r)]
    if not rows:
        return ""
    if len(rows) == 1:
        return " | ".join(c for c in rows[0] if c)
    header = rows[0]
    return "\n".join("; ".join(f"{h}: {c}" if h else c for h, c in zip(header, r, strict=False) if c) + "." for r in rows[1:])


def _finish(pages: list[Page]) -> list[Page]:
    section = ""
    for page in pages:
        for block in page.blocks:
            if block["type"] == "heading":
                section = block["text"][:300]
            block.setdefault("section", section)
    if not any(p.blocks for p in pages):
        raise ParseError("No text could be extracted. If this is a scan, run text recognition (OCR) on it and upload it again.")
    return pages


def _pdf_blocks(lines: list[dict], tables: list, body: float, repeated: set[str]) -> list[dict]:
    """Group positioned lines into headings and paragraphs, with tables in reading order."""
    items: list[tuple[float, dict]] = [(bbox[1], {"type": "table", "text": table_text(rows)}) for bbox, rows in tables]
    paragraph: list[str] = []
    start = previous_bottom = 0.0
    last_heading = None

    def flush():
        nonlocal paragraph
        if paragraph:
            items.append((start, {"type": "paragraph", "text": clean("\n".join(paragraph)).replace("\n", " ")}))
            paragraph = []

    for ln in lines:
        text = ln["text"]
        if not text or _PAGE_NO.match(text) or re.sub(r"\d+", "#", text) in repeated:
            continue
        is_heading = len(text) < 120 and not text.endswith((".", ";", ",")) and (
            ln["size"] > body * 1.12 or (ln["bold"] and len(text) < 90 and ln["size"] >= body * 0.98)
        )
        if is_heading:
            flush()
            if last_heading and last_heading[0] == ln["size"] and ln["top"] - last_heading[1] < ln["size"] * 0.6:
                items[-1][1]["text"] += " " + text  # a heading wrapped onto two lines
            else:
                items.append((ln["top"], {"type": "heading", "text": text}))
            last_heading = (ln["size"], ln["bottom"])
            continue
        last_heading = None
        starts_item = re.match(r"^([•\-–▪◦*]|\(?[a-z0-9]{1,3}[.)])\s", text)
        gap = (ln["top"] - previous_bottom) / ln["size"]
        continues = text[0].islower() and paragraph and not paragraph[-1].endswith((".", "!", "?", ":"))
        if paragraph and (starts_item or gap > (1.6 if continues else 0.75)):
            flush()
        if not paragraph:
            start = ln["top"]
        paragraph.append(text)
        previous_bottom = ln["bottom"]
    flush()
    return [b for _, b in sorted(items, key=lambda i: i[0]) if b["text"]]


def parse_pdf(data: bytes) -> list[Page]:
    import pdfplumber
    from pdfminer.pdfdocument import PDFPasswordIncorrect

    limit = get_settings().max_pages
    try:
        pdf = pdfplumber.open(io.BytesIO(data))
    except PDFPasswordIncorrect:
        raise ParseError("The PDF is password protected. Remove the password and upload it again.") from None
    except Exception as exc:
        if "Password" in repr(exc):
            raise ParseError("The PDF is password protected. Remove the password and upload it again.") from None
        raise ParseError("The PDF is damaged and could not be opened.") from exc
    raw: list[tuple[int, list[dict], list]] = []
    with pdf:
        if len(pdf.pages) > limit:
            raise ParseError(f"The PDF has more than {limit} pages. Split it and upload the parts.")
        for number, page in enumerate(pdf.pages, 1):
            tables = [(t.bbox, t.extract()) for t in page.find_tables()]
            lines = []
            for line in page.extract_text_lines(return_chars=True):
                mid = (line["top"] + line["bottom"]) / 2
                if any(b[1] <= mid <= b[3] and line["x0"] < b[2] and line["x1"] > b[0] for b, _ in tables):
                    continue
                sizes = [c["size"] for c in line["chars"]]
                bold = sum("bold" in c["fontname"].lower() for c in line["chars"]) > len(sizes) * 0.7
                lines.append({"text": line["text"].strip(), "size": statistics.median(sizes), "bold": bold, "top": line["top"], "bottom": line["bottom"]})
            raw.append((number, lines, tables))
            page.close()
    every_line = [ln for _, lines, _ in raw for ln in lines if ln["text"]]
    if not every_line and not any(t for _, _, t in raw):
        raise ParseError("No text could be extracted. If this is a scan, run text recognition (OCR) on it and upload it again.")
    body = statistics.median([ln["size"] for ln in every_line for _ in range(len(ln["text"]) // 10 + 1)]) if every_line else 10
    # Running headers and footers repeat on most pages; digits are masked so "Page 3" matches "Page 4".
    repeated: set[str] = set()
    if len(raw) >= 2:
        seen = Counter(k for _, lines, _ in raw for k in {re.sub(r"\d+", "#", ln["text"]) for ln in lines[:2] + lines[-2:]})
        repeated = {k for k, n in seen.items() if n >= max(2, len(raw) * 0.6)}
    return _finish([Page(number, _pdf_blocks(lines, tables, body, repeated)) for number, lines, tables in raw])


def parse_docx(data: bytes) -> list[Page]:
    from docx import Document as open_docx
    from docx.oxml.ns import qn
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    try:
        doc = open_docx(io.BytesIO(data))
    except Exception as exc:
        raise ParseError("The Word document is damaged and could not be opened.") from exc
    pages = [Page(1)]
    for element in doc.element.body.iterchildren():
        if element.tag == qn("w:p"):
            breaks = [b for b in element.iter(qn("w:br")) if b.get(qn("w:type")) == "page"]
            if breaks or element.find(".//" + qn("w:lastRenderedPageBreak")) is not None:
                pages.append(Page(len(pages) + 1))
            p = Paragraph(element, doc)
            text = clean(p.text).replace("\n", " ")
            if text:
                style = (p.style.name or "").lower() if p.style is not None else ""
                pages[-1].blocks.append({"type": "heading" if style.startswith(("heading", "title")) else "paragraph", "text": text})
        elif element.tag == qn("w:tbl"):
            text = table_text([[c.text for c in row.cells] for row in Table(element, doc).rows])
            if text:
                pages[-1].blocks.append({"type": "table", "text": text})
    return _finish(pages)


def decode(data: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-16") if data[:2] in (b"\xff\xfe", b"\xfe\xff") else ("utf-8-sig", "cp1252"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("latin-1")


def parse_txt(data: bytes) -> list[Page]:
    pages = []
    for number, raw in enumerate(decode(data).split("\f"), 1):
        page = Page(number)
        for part in re.split(r"\n\s*\n", raw.replace("\r\n", "\n")):
            lines = clean(part).splitlines()
            if not lines:
                continue
            first = lines[0]
            is_heading = first.startswith("#") or (len(first) < 90 and (_NUMBERED.match(first) or (first.isupper() and len(first) > 3)))
            if is_heading:
                page.blocks.append({"type": "heading", "text": first.lstrip("# ").strip()})
                lines = lines[1:]
            if lines:
                page.blocks.append({"type": "paragraph", "text": " ".join(lines)})
        pages.append(page)
    return _finish(pages)


def _rows_to_blocks(rows: list[list], section: str, group: int = 12) -> list[dict]:
    rows = [r for r in rows if any(c not in (None, "") for c in r)]
    if not rows:
        return []
    header, body = rows[0], rows[1:]
    if not body:
        return [{"type": "table", "text": table_text(rows), "section": section}]
    return [{"type": "table", "text": table_text([header, *body[i : i + group]]), "section": section} for i in range(0, len(body), group)]


def parse_csv(data: bytes) -> list[Page]:
    text = decode(data)
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    try:
        rows = list(csv.reader(io.StringIO(text), dialect))
    except csv.Error as exc:
        raise ParseError("The CSV file could not be read. Check for unbalanced quotes.") from exc
    return _finish([Page(1, _rows_to_blocks(rows, "Table data"))])


def parse_xlsx(data: bytes) -> list[Page]:
    from openpyxl import load_workbook

    try:
        book = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as exc:
        raise ParseError("The workbook is damaged or password protected and could not be opened.") from exc
    pages = [Page(n, _rows_to_blocks([list(r) for r in sheet.iter_rows(values_only=True)], sheet.title)) for n, sheet in enumerate(book.worksheets, 1)]
    book.close()
    return _finish(pages)


PARSERS = {"pdf": parse_pdf, "docx": parse_docx, "txt": parse_txt, "csv": parse_csv, "xlsx": parse_xlsx}


def parse(kind: str, data: bytes) -> list[Page]:
    return PARSERS[kind](data)
