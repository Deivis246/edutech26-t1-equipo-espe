from fastapi import APIRouter, Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from . import assessments, assistant, comparison, diagnosis, n8n_callbacks, provider, students_overview, submissions
from .access import teacher_access
from .assessments import Config, DB, get_or_404
from .config import get_settings
from .models import DEMO_TEACHER_ID, Course, TeacherProfile
from .schemas import TeacherProfileView


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="FALLARAÍZ API", version="0.1.0")
    app.add_middleware(CORSMiddleware,
                       allow_origins=[origin.strip() for origin in settings.cors_origins.split(",") if origin.strip()],
                       allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
                       allow_headers=["Content-Type", "Authorization"])

    @app.get("/health")
    def health(config: Config):
        providers = [f"{name}:{model}" for name, model in provider.configured_text_providers(config)]
        return {
            "status": "ok",
            "ai_mode": "provider" if config.has_text_ai or not config.demo_mock_ai else "demo",
            "orchestrator": "n8n" if config.n8n_webhook_url else "local",
            "ai_providers": providers,
        }

    @app.get("/health/ready")
    def readiness(config: Config, db: DB):
        db.scalar(select(Course.id).limit(1))
        return health(config)

    public = APIRouter(prefix="/api", dependencies=[Depends(teacher_access)])

    @public.get("/teacher/profile", response_model=TeacherProfileView, tags=["docente"])
    def teacher_profile(db: DB):
        return get_or_404(db, TeacherProfile, DEMO_TEACHER_ID)

    for resource in (assessments, submissions, diagnosis, comparison, students_overview, assistant):
        public.include_router(resource.router)
    app.include_router(public)

    app.include_router(n8n_callbacks.router)
    return app


app = create_app()
