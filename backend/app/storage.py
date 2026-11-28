from contextlib import contextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlparse
from uuid import UUID

import httpx
from fastapi import HTTPException, UploadFile


FORMATS = {
    "image/png": (".png", b"\x89PNG\r\n\x1a\n"),
    "image/jpeg": (".jpg", b"\xff\xd8\xff"),
    "application/pdf": (".pdf", b"%PDF-"),
}
BLOB_API_BASE = "https://blob.vercel-storage.com"


def is_remote_ref(file_ref: str | None) -> bool:
    return bool(file_ref and file_ref.startswith(("http://", "https://")))


def validate_upload(upload: UploadFile, limit_mb: int):
    rule = FORMATS.get(upload.content_type)
    if rule is None:
        raise HTTPException(415, "Carga un archivo PNG, JPG o PDF.")
    extension, signature = rule
    upload.file.seek(0)
    if upload.file.read(len(signature)) != signature:
        raise HTTPException(415, "El contenido no coincide con el tipo de archivo.")
    upload.file.seek(0, 2)
    if upload.file.tell() > limit_mb * 1024 * 1024:
        raise HTTPException(413, f"El archivo supera {limit_mb} MB.")
    upload.file.seek(0)
    return extension


def save_upload(root: Path, submission_id: UUID, upload: UploadFile, limit_mb: int):
    extension = validate_upload(upload, limit_mb)
    root.mkdir(parents=True, exist_ok=True)
    path = root / (submission_id.hex + extension)
    try:
        with path.open("xb") as destination:
            for chunk in iter(lambda: upload.file.read(65536), b""):
                destination.write(chunk)
    except FileExistsError:
        raise HTTPException(409, "Ya existe un archivo para esta entrega.") from None
    except OSError:
        path.unlink(missing_ok=True)
        raise
    return path


def _blob_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", "x-api-version": "7"}


def _local_path(root: Path, file_ref: str) -> Path:
    resolved_root = root.resolve()
    candidate = (resolved_root / file_ref).resolve()
    if candidate.parent != resolved_root or not candidate.is_file():
        raise HTTPException(404, "Esta entrega no tiene un archivo disponible.")
    return candidate


def store_upload(settings, submission_id: UUID, upload: UploadFile) -> tuple[str, str]:
    if not settings.use_blob_storage:
        path = save_upload(settings.local_upload_dir, submission_id, upload, settings.max_upload_mb)
        return path.name, upload.content_type
    extension = validate_upload(upload, settings.max_upload_mb)
    token = settings.blob_read_write_token.get_secret_value()
    content = upload.file.read()
    headers = {
        **_blob_headers(token),
        "x-content-type": upload.content_type,
        "x-add-random-suffix": "0",
        "x-vercel-blob-access": "private",
    }
    response = httpx.put(
        f"{BLOB_API_BASE}/submissions/{submission_id.hex}{extension}",
        content=content,
        headers=headers,
        timeout=30,
    )
    response.raise_for_status()
    return response.json()["url"], upload.content_type


def read_upload_bytes(settings, file_ref: str) -> bytes:
    if not is_remote_ref(file_ref):
        return _local_path(settings.local_upload_dir, file_ref).read_bytes()
    headers = {}
    if settings.blob_read_write_token:
        headers["Authorization"] = f"Bearer {settings.blob_read_write_token.get_secret_value()}"
    response = httpx.get(file_ref, headers=headers, timeout=30, follow_redirects=True)
    if response.status_code == 404:
        raise HTTPException(404, "Esta entrega no tiene un archivo disponible.")
    response.raise_for_status()
    return response.content


def delete_upload(settings, file_ref: str | None) -> None:
    if not file_ref:
        return
    if not is_remote_ref(file_ref):
        root = settings.local_upload_dir.resolve()
        candidate = (root / file_ref).resolve()
        if candidate.parent == root:
            candidate.unlink(missing_ok=True)
        return
    if not settings.blob_read_write_token:
        return
    try:
        httpx.post(
            f"{BLOB_API_BASE}/delete",
            json={"urls": [file_ref]},
            headers=_blob_headers(settings.blob_read_write_token.get_secret_value()),
            timeout=15,
        )
    except httpx.HTTPError:
        pass


@contextmanager
def local_upload_path(settings, file_ref: str):
    if not is_remote_ref(file_ref):
        yield settings.local_upload_dir / file_ref
        return
    suffix = Path(urlparse(file_ref).path).suffix or ".bin"
    payload = read_upload_bytes(settings, file_ref)
    tmp = NamedTemporaryFile(delete=False, suffix=suffix)
    try:
        tmp.write(payload)
        tmp.close()
        yield Path(tmp.name)
    finally:
        Path(tmp.name).unlink(missing_ok=True)
