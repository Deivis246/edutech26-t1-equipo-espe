from secrets import compare_digest
from typing import Annotated

from fastapi import Depends, HTTPException, Security
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer

from .config import Settings, get_settings


def matches(secret, provided: str | None) -> bool:
    return secret is not None and provided is not None and compare_digest(
        secret.get_secret_value().encode("utf-8"), provided.encode("utf-8")
    )


def teacher_access(
    settings: Annotated[Settings, Depends(get_settings)],
    auth: Annotated[HTTPAuthorizationCredentials | None, Security(HTTPBearer(auto_error=False))],
):
    if settings.demo_api_token and not matches(settings.demo_api_token, auth.credentials if auth else None):
        raise HTTPException(401, "Se requiere el acceso de docente.", headers={"WWW-Authenticate": "Bearer"})


def internal_access(
    settings: Annotated[Settings, Depends(get_settings)],
    token: Annotated[str | None, Security(APIKeyHeader(name="x-internal-token", auto_error=False))],
):
    if not matches(settings.internal_api_token, token):
        raise HTTPException(401, "Credencial interna inválida.")
