from functools import lru_cache

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from .config import Settings, get_settings


@lru_cache
def session_factory(url: str) -> sessionmaker[Session]:
    if url.startswith(("postgres://", "postgresql://")):
        url = "postgresql+psycopg://" + url.split("://", 1)[1]
    return sessionmaker(create_engine(url, pool_pre_ping=True), expire_on_commit=False)


def database(settings: Settings):
    if not settings.database_url:
        raise HTTPException(503, "Falta configurar DATABASE_URL.")
    return session_factory(settings.database_url)


def get_db():
    with database(get_settings())() as session:
        yield session
