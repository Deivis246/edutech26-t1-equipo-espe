import os
from functools import lru_cache

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.exc import ArgumentError, DBAPIError, InterfaceError, OperationalError
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool

from .config import Settings, get_settings


@lru_cache
def session_factory(url: str) -> sessionmaker[Session]:
    if url.startswith(("postgres://", "postgresql://")):
        url = "postgresql+psycopg://" + url.split("://", 1)[1]
    kwargs = {"poolclass": NullPool} if os.getenv("VERCEL") else {"pool_pre_ping": True}
    return sessionmaker(create_engine(url, **kwargs), expire_on_commit=False)


def database(settings: Settings):
    if not settings.database_url:
        raise HTTPException(503, "Falta configurar DATABASE_URL en .env. Usa docker compose up --build o configura PostgreSQL para el arranque manual.")
    try:
        return session_factory(settings.database_url)
    except ArgumentError as error:
        raise HTTPException(503, "DATABASE_URL no es válida. Revisa la dirección de PostgreSQL en .env.") from error


def get_db():
    try:
        with database(get_settings())() as session:
            yield session
    except DBAPIError as error:
        if getattr(error.orig, "sqlstate", None) in {"42P01", "42703"}:
            raise HTTPException(503, "La base todavía no tiene el esquema esperado. Ejecuta python -m database.init_demo --seed desde la raíz.") from error
        if error.connection_invalidated or isinstance(error, (OperationalError, InterfaceError)):
            raise HTTPException(503, "No se pudo acceder a PostgreSQL. Comprueba que esté activo y revisa DATABASE_URL.") from error
        raise
