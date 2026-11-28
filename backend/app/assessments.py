import re
from typing import Annotated
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import provider
from .config import Settings, get_settings
from .database import get_db
from .models import Assessment, Concept, ConceptRelation, Course, Question, Student
from .schemas import (
    AssessmentInput, AssessmentSummary, AssessmentView, BaselineInput, ClassificationDraft, ClassificationInput,
    ClassificationSuggestion, ConceptFields, ConceptView, CourseView, QuestionInput, QuestionView, RelationInput,
    StudentView,
)


router = APIRouter(tags=["evaluaciones"])
DB = Annotated[Session, Depends(get_db)]
Config = Annotated[Settings, Depends(get_settings)]


def get_or_404(db, model, key, *, lock=False):
    item = db.get(model, key, with_for_update=lock)
    if item is None:
        raise HTTPException(404, "Registro no encontrado.")
    return item


def questions_for(db, assessment_id):
    return db.scalars(select(Question).where(Question.assessment_id == assessment_id).order_by(Question.position)).all()


def assessment_view(db, item):
    return AssessmentView(**AssessmentSummary.model_validate(item).model_dump(),
                          questions=[QuestionView.model_validate(q) for q in questions_for(db, item.id)])


@router.get("/classes", response_model=list[CourseView])
def list_classes(db: DB):
    return db.scalars(select(Course).order_by(Course.name, Course.id)).all()


@router.get("/classes/{class_id}/students", response_model=list[StudentView])
def class_students(class_id: str, db: DB):
    get_or_404(db, Course, class_id)
    return db.scalars(select(Student).where(Student.class_id == class_id).order_by(Student.id)).all()


@router.get("/skills", response_model=list[ConceptView])
def skills(db: DB):
    return db.scalars(select(Concept).order_by(Concept.name)).all()


@router.post("/skills/suggestions", response_model=list[ClassificationSuggestion])
def suggest_skills(payload: ClassificationInput, db: DB, settings: Config):
    catalog = {item.id: item for item in skills(db)}
    if not catalog:
        return []
    if settings.demo_mock_ai:
        text = payload.statement.casefold()
        rules = (
            ("traduccion_algebraica", r"escribe|traduce|representa"),
            ("suma_fracciones", r"\d+\s*/\s*\d+\s*\+\s*\d+\s*/\s*\d+"),
            ("propiedad_distributiva", r"desarrolla|expande|distributiva"),
            ("ecuaciones_primer_grado", r"resuelve|despeja"),
        )
        suggestions = [ClassificationDraft(skill_id=skill, reason="Coincide con el patrón del catálogo demo.")
                       for skill, pattern in rules if re.search(pattern, text)]
    else:
        options = [{"id": item.id, "name": item.name, "description": item.description}
                   for item in catalog.values()]
        try:
            suggestions = provider.classify(settings, payload.model_dump(exclude_none=True), options).suggestions
        except (httpx.HTTPError, ValueError):
            raise HTTPException(502, "El proveedor no pudo sugerir una habilidad.") from None
    valid = {draft.skill_id: draft for draft in suggestions if draft.skill_id in catalog}
    return [ClassificationSuggestion(**draft.model_dump(), prerequisites=prerequisites(skill_id, db))
            for skill_id, draft in list(valid.items())[:3]]


@router.post("/skills", response_model=ConceptView, status_code=201)
def create_skill(payload: ConceptView, db: DB):
    item = Concept(**payload.model_dump())
    db.add(item)
    try:
        db.commit()
    except IntegrityError:
        raise HTTPException(409, "Ya existe una habilidad con este identificador.") from None
    return item


@router.put("/skills/{skill_id}", response_model=ConceptView)
def edit_skill(skill_id: str, payload: ConceptFields, db: DB):
    item = get_or_404(db, Concept, skill_id, lock=True)
    for key, value in payload.model_dump().items():
        setattr(item, key, value)
    db.commit()
    return item


@router.delete("/skills/{skill_id}", status_code=204)
def delete_skill(skill_id: str, db: DB):
    db.delete(get_or_404(db, Concept, skill_id, lock=True))
    try:
        db.commit()
    except IntegrityError:
        raise HTTPException(409, "La habilidad está referenciada por una evaluación o por el catálogo.") from None


@router.get("/skills/{skill_id}/prerequisites", response_model=list[ConceptView])
def prerequisites(skill_id: str, db: DB):
    get_or_404(db, Concept, skill_id)
    return db.scalars(select(Concept).join(ConceptRelation, ConceptRelation.prerequisite_id == Concept.id)
                      .where(ConceptRelation.target_id == skill_id).order_by(Concept.id)).all()


@router.put("/skills/{skill_id}/prerequisites/{prerequisite_id}", status_code=204)
def set_prerequisite(skill_id: str, prerequisite_id: str, payload: RelationInput, db: DB):
    if skill_id == prerequisite_id:
        raise HTTPException(422, "Selecciona dos conceptos distintos.")
    for key in sorted((skill_id, prerequisite_id)):
        get_or_404(db, Concept, key, lock=True)
    link = db.get(ConceptRelation, (skill_id, prerequisite_id))
    if link is None:
        link = ConceptRelation(target_id=skill_id, prerequisite_id=prerequisite_id)
        db.add(link)
    link.relation_type = payload.relation_type
    db.commit()


@router.delete("/skills/{skill_id}/prerequisites/{prerequisite_id}", status_code=204)
def remove_prerequisite(skill_id: str, prerequisite_id: str, db: DB):
    db.delete(get_or_404(db, ConceptRelation, (skill_id, prerequisite_id), lock=True))
    db.commit()


@router.get("/assessments", response_model=list[AssessmentSummary])
def list_assessments(db: DB, class_id: str | None = None):
    query = select(Assessment).order_by(Assessment.created_at.desc(), Assessment.id)
    if class_id is not None:
        get_or_404(db, Course, class_id)
        query = query.where(Assessment.class_id == class_id)
    return db.scalars(query).all()


@router.post("/assessments", response_model=AssessmentView, status_code=201)
def create_assessment(payload: AssessmentInput, db: DB):
    get_or_404(db, Course, payload.class_id)
    item = Assessment(**(payload.model_dump() | {"subtopic": payload.subtopic or ""}))
    db.add(item)
    db.commit()
    return assessment_view(db, item)


@router.get("/assessments/{id}", response_model=AssessmentView)
def read_assessment(id: UUID, db: DB):
    return assessment_view(db, get_or_404(db, Assessment, id))


@router.put("/assessments/{id}", response_model=AssessmentView)
def edit_assessment(id: UUID, payload: AssessmentInput, db: DB):
    item = get_or_404(db, Assessment, id, lock=True)
    require_draft(item)
    if payload.class_id != item.class_id:
        raise HTTPException(422, "El curso de una evaluación existente es fijo.")
    for key, value in (payload.model_dump() | {"subtopic": payload.subtopic or ""}).items():
        setattr(item, key, value)
    db.commit()
    return assessment_view(db, item)


def require_draft(assessment: Assessment):
    if assessment.status != "draft":
        raise HTTPException(409, "La evaluación publicada tiene una rúbrica fija.")


@router.delete("/assessments/{id}", status_code=204)
def delete_assessment(id: UUID, db: DB):
    item = get_or_404(db, Assessment, id, lock=True)
    require_draft(item)
    for question in questions_for(db, id):
        db.delete(question)
    db.flush()
    db.delete(item)
    db.commit()


@router.post("/assessments/{id}/questions", response_model=QuestionView, status_code=201)
def add_question(id: UUID, payload: QuestionInput, db: DB):
    require_draft(get_or_404(db, Assessment, id, lock=True))
    get_or_404(db, Concept, payload.skill)
    position = db.scalar(select(func.coalesce(func.max(Question.position), 0)).where(Question.assessment_id == id)) + 1
    if position > 30:
        raise HTTPException(422, "La evaluación admite hasta 30 preguntas.")
    question = Question(assessment_id=id, position=position, **payload.model_dump())
    db.add(question)
    db.commit()
    return question


@router.put("/questions/{id}", response_model=QuestionView)
def edit_question(id: UUID, payload: QuestionInput, db: DB):
    question = get_or_404(db, Question, id)
    require_draft(get_or_404(db, Assessment, question.assessment_id, lock=True))
    db.refresh(question)
    get_or_404(db, Concept, payload.skill)
    for key, value in payload.model_dump().items():
        setattr(question, key, value)
    question.rubric_version += 1
    db.commit()
    return question


@router.delete("/questions/{id}", status_code=204)
def delete_question(id: UUID, db: DB):
    question = get_or_404(db, Question, id)
    require_draft(get_or_404(db, Assessment, question.assessment_id, lock=True))
    db.delete(get_or_404(db, Question, id, lock=True))
    db.commit()


@router.post("/assessments/{id}/publish", response_model=AssessmentView)
def publish(id: UUID, db: DB):
    item = get_or_404(db, Assessment, id, lock=True)
    if not questions_for(db, id):
        raise HTTPException(422, "Agrega al menos una pregunta antes de publicar.")
    item.status = "published"
    db.commit()
    return assessment_view(db, item)


@router.post("/assessments/{id}/reassessment-link", response_model=AssessmentView)
def link_followup(id: UUID, payload: BaselineInput, db: DB):
    if id == payload.baseline_assessment_id:
        raise HTTPException(422, "La reevaluación debe ser distinta de la inicial.")
    for key in sorted((id, payload.baseline_assessment_id)):
        get_or_404(db, Assessment, key, lock=True)
    followup = db.get(Assessment, id)
    baseline = db.get(Assessment, payload.baseline_assessment_id)
    if baseline.status != "published" or baseline.baseline_assessment_id is not None:
        raise HTTPException(422, "Selecciona una evaluación inicial publicada.")
    if baseline.class_id != followup.class_id or baseline.subject.casefold() != followup.subject.casefold():
        raise HTTPException(422, "Las evaluaciones deben pertenecer al mismo curso y asignatura.")
    if followup.baseline_assessment_id == baseline.id:
        return assessment_view(db, followup)
    if followup.baseline_assessment_id is not None or db.scalar(
        select(Assessment.id).where(Assessment.baseline_assessment_id == id).limit(1)
    ):
        raise HTTPException(409, "La evaluación ya es parte de otro vínculo.")
    followup.baseline_assessment_id = baseline.id
    db.commit()
    return assessment_view(db, followup)
