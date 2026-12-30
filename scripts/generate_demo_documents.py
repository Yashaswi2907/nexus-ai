"""Render demo_content.py into real PDF, DOCX, XLSX and CSV files in demo-data/."""

import csv
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from demo_content import DOCUMENTS, NOTICE  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "demo-data"


def write_pdf(doc: dict, path: Path) -> None:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    ink = colors.HexColor("#171B18")
    body = ParagraphStyle("body", fontName="Helvetica", fontSize=10.5, leading=15.5, textColor=ink, spaceAfter=7)
    small = ParagraphStyle("small", parent=body, fontSize=8.5, leading=12, textColor=colors.HexColor("#5C5D56"))
    title = ParagraphStyle("title", parent=body, fontName="Helvetica-Bold", fontSize=23, leading=28, spaceAfter=6)
    heading = ParagraphStyle("heading", parent=body, fontName="Helvetica-Bold", fontSize=13.5, leading=18, spaceBefore=16, spaceAfter=6)
    cell = ParagraphStyle("cell", parent=body, fontSize=9, leading=12, spaceAfter=0)

    def footer(canvas, template):
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(colors.HexColor("#5C5D56"))
        canvas.drawString(22 * mm, 12 * mm, f"{doc['title']} (synthetic demo document)")
        canvas.drawRightString(188 * mm, 12 * mm, f"Page {canvas.getPageNumber()}")

    story = [Paragraph(doc["title"], title), Paragraph(doc["meta"], small), Paragraph(NOTICE, small), Spacer(1, 8)]
    for name, blocks in doc["sections"]:
        flow = [Paragraph(name, heading)]
        for block in blocks:
            if isinstance(block, str):
                flow.append(Paragraph(block, body))
            else:
                table = Table([[Paragraph(c, cell) for c in row] for row in block], colWidths=[166 * mm / len(block[0])] * len(block[0]), hAlign="LEFT")
                table.setStyle(TableStyle([
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#B9B6AB")), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#EAE5D8")),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]))
                flow += [table, Spacer(1, 8)]
        story += [KeepTogether(flow[:2]), *flow[2:]]
    SimpleDocTemplate(str(path), pagesize=A4, leftMargin=22 * mm, rightMargin=22 * mm, topMargin=20 * mm, bottomMargin=22 * mm, title=doc["title"],
                      author="Meridian Works (fictional)", invariant=1).build(story, onFirstPage=footer, onLaterPages=footer)


def write_docx(doc: dict, path: Path) -> None:
    from docx import Document

    d = Document()
    d.core_properties.title, d.core_properties.author = doc["title"], "Meridian Works (fictional)"
    d.add_heading(doc["title"], 0)
    d.add_paragraph(doc["meta"])
    d.add_paragraph(NOTICE)
    for i, (name, blocks) in enumerate(doc["sections"]):
        if i == len(doc["sections"]) // 2:
            d.add_page_break()
        d.add_heading(name, 1)
        for block in blocks:
            if isinstance(block, str):
                d.add_paragraph(block)
            else:
                table = d.add_table(rows=0, cols=len(block[0]), style="Light Grid Accent 1")
                for row in block:
                    for c, value in zip(table.add_row().cells, row, strict=True):
                        c.text = value
                d.add_paragraph()
    d.save(path)


def write_xlsx(doc: dict, path: Path) -> None:
    from openpyxl import Workbook
    from openpyxl.styles import Font

    book = Workbook()
    book.remove(book.active)
    for name, rows in doc["sheets"].items():
        sheet = book.create_sheet(name)
        for row in rows:
            sheet.append(row)
        for c in sheet[1]:
            c.font = Font(bold=True)
        for column in sheet.columns:
            sheet.column_dimensions[column[0].column_letter].width = min(60, max(len(str(c.value or "")) for c in column) + 3)
    book.save(path)


def main() -> None:
    OUT.mkdir(exist_ok=True)
    for doc in DOCUMENTS:
        path = OUT / doc["file"]
        kind = path.suffix[1:]
        if kind == "csv":
            with path.open("w", newline="", encoding="utf-8") as f:
                csv.writer(f).writerows(doc["table"])
        else:
            {"pdf": write_pdf, "docx": write_docx, "xlsx": write_xlsx}[kind](doc, path)
        print("wrote", path.name)
    manifest = [{k: d[k] for k in ("file", "title", "department", "access")} for d in DOCUMENTS]
    (OUT / "manifest.json").write_text(json.dumps({"notice": NOTICE, "documents": manifest}, indent=2) + "\n")


if __name__ == "__main__":
    main()
