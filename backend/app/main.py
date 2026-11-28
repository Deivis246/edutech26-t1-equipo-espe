from fastapi import APIRouter, Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from . import assessments, comparison, diagnosis, n8n_callbacks, submissions
from .access import teacher_access
from .assessments import Config, DB
from .config import get_settings
from .models import Course


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="FALLARAÍZ API", version="0.1.0")
    app.add_middleware(CORSMiddleware,
                       allow_origins=[origin.strip() for origin in settings.cors_origins.split(",") if origin.strip()],
                       allow_methods=["GET", "POST", "PUT", "PATCH"], allow_headers=["Content-Type", "Authorization"])

    @app.get("/health")
    def health(config: Config):
        return {"status": "ok", "ai_mode": "provider" if config.gemini_api_key or not config.demo_mock_ai else "demo",
                "orchestrator": "n8n" if config.n8n_webhook_url else "local"}

    @app.get("/health/ready")
    def readiness(config: Config, db: DB):
        db.scalar(select(Course.id).limit(1))
        return health(config)

    public = APIRouter(prefix="/api", dependencies=[Depends(teacher_access)])
    for resource in (assessments, submissions, diagnosis, comparison):
        public.include_router(resource.router)
    app.include_router(public)

    app.include_router(n8n_callbacks.router)
    return app


app = create_app()
