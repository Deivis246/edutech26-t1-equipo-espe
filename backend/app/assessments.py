import logging
import re
from typing import Annotated
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Depends, HTTPException, UploadFile
from pydantic import Field
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import local_ocr, provider
from .config import Settings, get_settings
from .database import get_db
from .models import (
    DEMO_TEACHER_ID, Analysis, Assessment, Concept, ConceptRelation, Course, Finding, GroupMember, Intervention,
    Question, Student, StudentActivityGrade, Submission,
)
from .schemas import (
    AssessmentInput, AssessmentSummary, AssessmentView, BaselineInput, ClassificationDraft, ClassificationInput,
    ClassificationSuggestion, ConceptFields, ConceptView, CourseInput, CourseView, QuestionInput, QuestionView,
    RelationInput, StudentInput, StudentStatusInput, StudentView, TheoreticalPhotoDraft,
)
from .storage import validate_upload


router = APIRouter(tags=["evaluaciones"])
logger = logging.getLogger(__name__)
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


@router.post("/classes", response_model=CourseView, status_code=201)
def create_class(payload: CourseInput, db: DB):
    course = Course(id=f"curso-{uuid4().hex[:12]}", name=payload.name, subject=payload.subject,
                    teacher_id=DEMO_TEACHER_ID)
    db.add(course)
    db.commit()
    return course


@router.put("/classes/{class_id}", response_model=CourseView)
def update_class(class_id: str, payload: CourseInput, db: DB):
    course = get_or_404(db, Course, class_id, lock=True)
    course.name = payload.name
    course.subject = payload.subject
    db.commit()
    return course


@router.delete("/classes/{class_id}", status_code=204)
def delete_class(class_id: str, db: DB):
    course = get_or_404(db, Course, class_id, lock=True)
    conflict = "Este curso tiene estudiantes o evaluaciones asociados. Solo se pueden eliminar cursos vacíos."
    has_students = db.scalar(select(Student.id).where(Student.class_id == class_id).limit(1)) is not None
    has_assessments = db.scalar(select(Assessment.id).where(Assessment.class_id == class_id).limit(1)) is not None
    if has_students or has_assessments:
        raise HTTPException(409, conflict)
    db.delete(course)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if getattr(exc.orig, "sqlstate", None) == "23503":
            raise HTTPException(409, conflict) from exc
        raise


def _compose_display_name(values: dict[str, str]) -> str:
    return " ".join(
        values[key] for key in ("nombre1", "nombre2", "apellido1", "apellido2") if values.get(key)
    )


@router.get("/classes/{class_id}/students", response_model=list[StudentView])
def class_students(class_id: str, db: DB, include_inactive: bool = True):
    get_or_404(db, Course, class_id)
    query = select(Student).where(Student.class_id == class_id)
    if not include_inactive:
        query = query.where(Student.active.is_(True))
    return db.scalars(query.order_by(Student.apellido1, Student.nombre1, Student.id)).all()


@router.post("/classes/{class_id}/students", response_model=StudentView, status_code=201)
def create_student(class_id: str, payload: StudentInput, db: DB):
    get_or_404(db, Course, class_id)
    values = payload.model_dump()
    display_name = _compose_display_name(values)
    student = Student(id=f"est-{uuid4().hex[:12]}", class_id=class_id, display_name=display_name, **values)
    db.add(student)
    db.commit()
    return student


@router.put("/students/{student_id}", response_model=StudentView)
def update_student(student_id: str, payload: StudentInput, db: DB):
    student = get_or_404(db, Student, student_id, lock=True)
    values = payload.model_dump()
    for key, value in values.items():
        setattr(student, key, value)
    student.display_name = _compose_display_name(values)
    db.commit()
    return student


@router.patch("/students/{student_id}/status", response_model=StudentView)
def toggle_student_status(student_id: str, payload: StudentStatusInput, db: DB):
    student = get_or_404(db, Student, student_id, lock=True)
    student.active = payload.active
    db.commit()
    return student


@router.delete("/students/{student_id}", status_code=204)
def delete_student(student_id: str, db: DB):
    student = get_or_404(db, Student, student_id, lock=True)
    has_submission = db.scalar(select(Submission.id).where(Submission.student_id == student_id).limit(1))
    has_group = db.scalar(select(GroupMember.group_id).where(GroupMember.student_id == student_id).limit(1))
    has_grades = db.scalar(select(StudentActivityGrade.id).where(StudentActivityGrade.student_id == student_id).limit(1))
    has_intervention = any(
        student_id in (item.participant_ids or []) for item in db.scalars(select(Intervention))
    )
    if has_submission or has_group or has_grades or has_intervention:
        raise HTTPException(
            409,
            "Este estudiante tiene entregas, notas o historial registrado. Desactívalo para conservar sus registros.",
        )
    db.delete(student)
    db.commit()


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
            ("trinomio_cuadrado_perfecto", r"trinomio\s+cuadrado\s+perfecto"),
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
    if item.grade_scale is not None and payload.grade_scale is None:
        raise HTTPException(422, "Indica la nota máxima.")
    validate_allocation(db, id, payload.grade_scale)
    if payload.class_id != item.class_id:
        raise HTTPException(422, "El curso de una evaluación existente es fijo.")
    values = payload.model_dump() | {"subtopic": payload.subtopic or ""}
    changed = any(getattr(item, key) != value for key, value in values.items())
    for key, value in values.items():
        setattr(item, key, value)
    if changed:
        item.configuration_version += 1
    db.commit()
    return assessment_view(db, item)


def validate_allocation(db, exam_id, scale, *, adding=0, replacing=None, publishing=False):
    if scale is None:
        return
    assigned = sum(q.max_score for q in questions_for(db, exam_id) if q.id != replacing)
    remaining = scale - assigned - adding
    if remaining < -1e-8:
        raise HTTPException(422, f"El puntaje excede la nota máxima por {-remaining:g} puntos.")
    if publishing and remaining > 1e-8:
        raise HTTPException(422, f"Faltan {remaining:g} puntos por asignar antes de publicar.")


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


@router.post("/assessments/{id}/procedure-photo")
def procedure_photo(id: UUID, db: DB, settings: Config, file: UploadFile):
    get_or_404(db, Assessment, id)
    if file.content_type not in {"image/png", "image/jpeg"}:
        raise HTTPException(415, "Elige una imagen JPG o PNG.")
    validate_upload(file, settings.max_upload_mb)
    try:
        return local_ocr.extract_question_photo(file.file, file.content_type)
    except (ValueError, OSError) as exc:
        raise HTTPException(422, "No se pudo leer la imagen. Prueba con otro JPG o PNG y procura que los campos se distingan.") from exc


@router.post("/assessments/{id}/theoretical-photo", response_model=list[TheoreticalPhotoDraft])
def theoretical_photo(id: UUID, db: DB, settings: Config, file: UploadFile):
    get_or_404(db, Assessment, id)
    if file.content_type not in {"image/png", "image/jpeg"}:
        raise HTTPException(415, "Elige una imagen JPG o PNG.")
    validate_upload(file, settings.max_upload_mb)
    try:
        drafts = local_ocr.extract_theoretical_photo(file.file, file.content_type)
    except (ValueError, OSError, RuntimeError) as exc:
        raise HTTPException(422, "No se pudo leer la foto. Prueba con una imagen más clara.") from exc
    if not drafts:
        raise HTTPException(422, "No se reconocieron preguntas. Escribe Pregunta, Respuesta y Puntaje de arriba abajo en cada bloque.")
    return drafts


def save_new_questions(db, exam, payloads):
    validate_allocation(db, exam.id, exam.grade_scale, adding=sum(payload.max_score for payload in payloads))
    for skill in {payload.skill for payload in payloads}:
        get_or_404(db, Concept, skill)
    last_position = db.scalar(select(func.coalesce(func.max(Question.position), 0))
                              .where(Question.assessment_id == exam.id))
    if last_position + len(payloads) > 30:
        raise HTTPException(422, "La evaluación admite hasta 30 preguntas.")
    questions = [Question(assessment_id=exam.id, position=position, **payload.model_dump())
                 for position, payload in enumerate(payloads, last_position + 1)]
    db.add_all(questions)
    exam.configuration_version += 1
    db.commit()
    return questions


@router.post("/assessments/{id}/questions", response_model=QuestionView, status_code=201)
def add_question(id: UUID, payload: QuestionInput, db: DB):
    exam = get_or_404(db, Assessment, id, lock=True)
    question, = save_new_questions(db, exam, [payload])
    return question


@router.post("/assessments/{id}/questions/batch", response_model=list[QuestionView], status_code=201)
def add_questions(id: UUID, payload: Annotated[list[QuestionInput], Field(min_length=1, max_length=30)], db: DB):
    return save_new_questions(db, get_or_404(db, Assessment, id, lock=True), payload)


@router.put("/questions/{id}", response_model=QuestionView)
def edit_question(id: UUID, payload: QuestionInput, db: DB):
    question = get_or_404(db, Question, id)
    exam = get_or_404(db, Assessment, question.assessment_id, lock=True)
    validate_allocation(db, exam.id, exam.grade_scale, adding=payload.max_score, replacing=id)
    db.refresh(question)
    get_or_404(db, Concept, payload.skill)
    values = payload.model_dump()
    changed = any(getattr(question, key) != value for key, value in values.items())
    for key, value in values.items():
        setattr(question, key, value)
    if changed:
        question.rubric_version += 1
        exam.configuration_version += 1
    db.commit()
    return question


@router.delete("/questions/{id}", status_code=204)
def delete_question(id: UUID, db: DB):
    question = get_or_404(db, Question, id)
    exam = get_or_404(db, Assessment, question.assessment_id, lock=True)
    analyses = db.scalars(select(Analysis).where(Analysis.question_id == id)).all()
    analysis_ids = [analysis.id for analysis in analyses]
    if analysis_ids:
        db.execute(delete(Finding).where(Finding.analysis_id.in_(analysis_ids)))
        db.execute(delete(Analysis).where(Analysis.id.in_(analysis_ids)))
    exam.configuration_version += 1
    db.delete(get_or_404(db, Question, id, lock=True))
    db.commit()


@router.post("/assessments/{id}/publish", response_model=AssessmentView)
def publish(id: UUID, db: DB):
    item = get_or_404(db, Assessment, id, lock=True)
    if not questions_for(db, id):
        raise HTTPException(422, "Agrega al menos una pregunta antes de publicar.")
    if item.status == "draft":
        validate_allocation(db, id, item.grade_scale, publishing=True)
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
