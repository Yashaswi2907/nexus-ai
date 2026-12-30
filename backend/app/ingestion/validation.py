"""Checks an upload before anything tries to parse it. The declared MIME type is never trusted."""

import io
import re
import zipfile
from pathlib import PurePosixPath

from app.core.errors import bad_request

ALLOWED = {"pdf", "docx", "txt", "csv", "xlsx"}
_REQUIRED_MEMBER = {"docx": "word/document.xml", "xlsx": "xl/workbook.xml"}
_MAX_UNPACKED = 250 * 1024 * 1024
_MAX_RATIO = 200
MEDIA_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "txt": "text/plain; charset=utf-8",
    "csv": "text/csv; charset=utf-8",
}


def safe_file_name(name: str | None) -> str:
    base = PurePosixPath((name or "document").replace("\\", "/")).name
    base = re.sub(r"[^\w .()\-]", "_", base).strip(" .") or "document"
    stem, dot, ext = base.rpartition(".")
    return f"{stem[:180]}.{ext}" if dot else base[:180]


def validate_file(name: str, data: bytes, max_bytes: int) -> str:
    """Return the file type, or raise an error that says how to fix the problem."""
    kind = name.rpartition(".")[2].lower()
    if kind not in ALLOWED:
        raise bad_request("unsupported_type", f"{name} can't be used. Upload a PDF, DOCX, TXT, CSV or XLSX file.")
    if not data:
        raise bad_request("empty_file", f"{name} is empty.")
    if len(data) > max_bytes:
        raise bad_request("file_too_large", f"{name} is larger than the {max_bytes // (1024 * 1024)} MB limit.")
    mismatch = bad_request("content_mismatch", f"{name} isn't a valid {kind.upper()} file. Open it in its original app and export it again.")
    if kind == "pdf":
        if b"%PDF-" not in data[:1024]:
            raise mismatch
    elif kind in _REQUIRED_MEMBER:
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                infos = archive.infolist()
        except zipfile.BadZipFile:
            raise mismatch from None
        names = {i.filename for i in infos}
        if _REQUIRED_MEMBER[kind] not in names:
            raise mismatch
        if any(n.lower().endswith("vbaproject.bin") for n in names):
            raise bad_request("macros_not_allowed", f"{name} contains macros. Save it without macros and upload it again.")
        unpacked = sum(i.file_size for i in infos)
        if unpacked > _MAX_UNPACKED or unpacked > _MAX_RATIO * max(len(data), 10_000):
            raise bad_request("archive_too_large", f"{name} expands to an unsafe size and was rejected.")
    else:
        if b"\x00" in data and not data.startswith((b"\xff\xfe", b"\xfe\xff")):
            raise mismatch
    return kind
