from pathlib import Path
from uuid import UUID

from fastapi import HTTPException, UploadFile


FORMATS = {
    "image/png": (".png", b"\x89PNG\r\n\x1a\n"),
    "image/jpeg": (".jpg", b"\xff\xd8\xff"),
    "application/pdf": (".pdf", b"%PDF-"),
}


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
