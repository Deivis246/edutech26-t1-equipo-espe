from uuid import UUID

from fastapi import APIRouter, Depends, FastAPI, HTTPException

from .access import internal_access
from .assessments import Config
from .diagnosis import generate_recommendations
from .processing import fail_attempt, process_submission
from .schemas import RecommendationView


router = APIRouter(prefix="/api/internal", dependencies=[Depends(internal_access)], tags=["n8n"])


@router.post("/submissions/{id}/attempts/{attempt_id}/run")
def run_submission(id: UUID, attempt_id: UUID, config: Config):
    status = process_submission(config, id, attempt_id)
    if status == "failed":
        raise HTTPException(502, "No se pudo procesar la entrega.")
    return {"processing_status": status}


@router.post("/submissions/{id}/attempts/{attempt_id}/failed")
def mark_failed(id: UUID, attempt_id: UUID, config: Config):
    return {"processing_status": fail_attempt(config, id, attempt_id, only_pending=True)}


@router.post("/assessments/{id}/recommendations/run", response_model=list[RecommendationView])
def run_recommendations(id: UUID, config: Config):
    return generate_recommendations(config, id)


app = FastAPI(title="Callbacks de n8n", docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(router)
