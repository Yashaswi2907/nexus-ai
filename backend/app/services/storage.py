"""Original files on local disk. Keys are generated here and never contain user input."""

import asyncio
import uuid
from pathlib import Path

from app.core.config import get_settings


def _path(key: str) -> Path:
    root = get_settings().storage_dir.resolve()
    path = (root / key).resolve()
    if not path.is_relative_to(root):
        raise ValueError("storage key escapes the storage directory")
    return path


def new_key(organization_id: uuid.UUID, version_id: uuid.UUID, kind: str) -> str:
    return f"{organization_id}/{version_id}.{kind}"


async def save(key: str, data: bytes) -> None:
    def write():
        path = _path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        path.chmod(0o600)

    await asyncio.to_thread(write)


async def read(key: str) -> bytes:
    return await asyncio.to_thread(_path(key).read_bytes)


async def delete(key: str) -> None:
    await asyncio.to_thread(_path(key).unlink, True)
