from datetime import timezone
from uuid import UUID, uuid4

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile as FormUpload

from .assessments import Config, DB, get_or_404, questions_for
from .findings import extra_candidates, replace_findings
from .grading import Grade, grade
from .models import Analysis, Assessment, Finding, Question, Student, Submission, now
from .processing import STALE_AFTER, apply_grade, dispatch_submission
from .schemas import AnalysisReview, AnalysisView, SubmissionAnalysis, SubmissionInput, SubmissionView
from .storage import save_upload


router = APIRouter(tags=["entregas"])


def submission_view(item: Submission):
    return SubmissionView.model_validate(item).model_copy(
        update={"file_url": f"/api/submissions/{item.id}/file" if item.file_ref else None}
    )


def register(db, settings, assessment_id, student_id, answers=None, upload: UploadFile | None = None):
    assessment = get_or_404(db, Assessment, assessment_id)
    student = get_or_404(db, Student, student_id)
    if assessment.status != "published" or assessment.class_id != student.class_id:
        raise HTTPException(422, "Selecciona una evaluación publicada y un estudiante del curso.")
    if answers is not None:
        expected = {q.id for q in questions_for(db, assessment_id)}
        provided = {item.question_id for item in answers}
        if len(provided) != len(answers) or provided != expected:
            raise HTTPException(422, "Envía una respuesta por pregunta. Puedes indicar una respuesta en blanco.")
    item = Submission(id=uuid4(), assessment_id=assessment_id, student_id=student_id,
                      source="file" if upload else "typed",
                      typed_answers=[value.model_dump(mode="json") for value in (answers or [])])
    db.add(item)
    path = None
    try:
        db.flush()
        if upload:
            path = save_upload(settings.local_upload_dir, item.id, upload, settings.max_upload_mb)
            item.file_ref, item.file_mime = path.name, upload.content_type
        db.commit()
    except IntegrityError:
        db.rollback()
        if path:
            path.unlink(missing_ok=True)
        raise HTTPException(409, "Ya existe una entrega para este estudiante y evaluación.") from None
    except Exception:
        db.rollback()
        if path:
            path.unlink(missing_ok=True)
        raise
    return item


def input_errors(exc: ValidationError):
    return [{"loc": ["body", *error["loc"]], "msg": error["msg"], "type": error["type"]}
            for error in exc.errors(include_input=False)]


@router.post("/submissions", response_model=SubmissionView, status_code=202, openapi_extra={
    "requestBody": {"required": True, "content": {
        "application/json": {"schema": {"type": "object", "required": ["assessment_id", "student_id", "answers"],
            "properties": {"assessment_id": {"type": "string", "format": "uuid"}, "student_id": {"type": "string"},
                           "answers": {"type": "array", "items": {"type": "object", "required": ["question_id"],
                                       "properties": {"question_id": {"type": "string", "format": "uuid"},
                                                      "text": {"type": "string", "default": ""}}}}}}},
        "multipart/form-data": {"schema": {"type": "object", "required": ["assessment_id", "student_id", "file"],
           "properties": {"assessment_id": {"type": "string", "format": "uuid"}, "student_id": {"type": "string"},
                          "file": {"type": "string", "format": "binary"}}}},
    }}
})
async def create_submission(request: Request, db: DB, settings: Config, tasks: BackgroundTasks):
    kind = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if kind == "application/json":
        try:
            payload = SubmissionInput.model_validate_json(await request.body())
        except ValidationError as exc:
            raise HTTPException(422, input_errors(exc)) from None
        item = await run_in_threadpool(register, db, settings, payload.assessment_id,
                                       payload.student_id, payload.answers)
    elif kind == "multipart/form-data":
        async with request.form(max_files=1, max_fields=2) as form:
            upload = form.get("file")
            if not isinstance(upload, FormUpload) or len(form.multi_items()) != 3:
                raise HTTPException(422, "Incluye assessment_id, student_id y file.")
            try:
                assessment_id = UUID(str(form.get("assessment_id")))
            except ValueError:
                raise HTTPException(422, "Identificador de evaluación inválido.") from None
            item = await run_in_threadpool(register, db, settings, assessment_id, str(form.get("student_id")),
                                           upload=upload)
    else:
        raise HTTPException(415, "Usa application/json o multipart/form-data.")
    tasks.add_task(dispatch_submission, settings, item.id, item.attempt_id)
    return submission_view(item)


@router.get("/assessments/{id}/submissions", response_model=list[SubmissionView])
def list_submissions(id: UUID, db: DB):
    get_or_404(db, Assessment, id)
    rows = db.scalars(select(Submission).where(Submission.assessment_id == id).order_by(Submission.submitted_at))
    return [submission_view(item) for item in rows]


@router.get("/submissions/{id}/file", response_class=FileResponse)
def original_file(id: UUID, db: DB, settings: Config):
    item = get_or_404(db, Submission, id)
    path = settings.local_upload_dir / item.file_ref if item.file_ref else None
    if not path or not path.is_file():
        raise HTTPException(404, "Esta entrega no tiene un archivo disponible.")
    return FileResponse(path, media_type=item.file_mime, filename=path.name,
                        content_disposition_type="inline",
                        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
                                 "Content-Security-Policy": "sandbox"})


@router.post("/submissions/{id}/retry", response_model=SubmissionView, status_code=202)
def retry(id: UUID, db: DB, settings: Config, tasks: BackgroundTasks):
    item = get_or_404(db, Submission, id, lock=True)
    timestamp = item.updated_at if item.updated_at.tzinfo else item.updated_at.replace(tzinfo=timezone.utc)
    stalled = item.processing_status in {"pending", "processing"} and now() - timestamp > STALE_AFTER
    if item.processing_status != "failed" and not stalled:
        raise HTTPException(409, "Solo se pueden reintentar entregas fallidas o detenidas.")
    item.attempt_id, item.updated_at = uuid4(), now()
    item.processing_status, item.failure = "pending", None
    db.commit()
    tasks.add_task(dispatch_submission, settings, item.id, item.attempt_id)
    return submission_view(item)


@router.get("/submissions/{id}/analysis", response_model=SubmissionAnalysis)
def submission_analysis(id: UUID, db: DB):
    item = get_or_404(db, Submission, id)
    if item.processing_status in {"completed", "needs_review"}:
        results = db.scalars(select(Analysis).join(Question, Question.id == Analysis.question_id)
                             .where(Analysis.submission_id == id).order_by(Question.position)).all()
    else:
        results = []
    max_score = sum(q.max_score for q in questions_for(db, item.assessment_id))
    return SubmissionAnalysis(submission=submission_view(item), max_score=max_score,
                              total_score=sum(record.score for record in results) if results and
                              all(record.score is not None for record in results) else None,
                              results=[AnalysisView.model_validate(record) for record in results])


@router.post("/analysis/{id}/review", response_model=AnalysisView)
def review(id: UUID, payload: AnalysisReview, db: DB, settings: Config):
    record = get_or_404(db, Analysis, id)
    item = get_or_404(db, Submission, record.submission_id)
    get_or_404(db, Assessment, item.assessment_id, lock=True)
    db.refresh(item, with_for_update=True)
    db.refresh(record, with_for_update=True)
    if item.processing_status not in {"completed", "needs_review"}:
        raise HTTPException(409, "La entrega todavía no se puede revisar.")
    question = get_or_404(db, Question, record.question_id)
    text = record.corrected_text if record.corrected_text is not None else record.recognized_text
    changed = payload.corrected_text is not None and payload.corrected_text != text
    resolving = record.review_required and payload.corrected_text is not None
    if not changed and not resolving and payload.score is None:
        if record.review_required:
            raise HTTPException(422, "Confirma la transcripción o indica un puntaje manual con justificación.")
        record.teacher_note, record.reviewed_at = payload.note, now()
        db.commit()
        return record

    if changed and db.scalar(select(Finding.id).where(Finding.analysis_id == record.id,
                                                       Finding.status == "accepted").limit(1)):
        raise HTTPException(409, "Revoca los hallazgos aceptados en esta respuesta antes de cambiar la transcripción.")
    if changed or resolving:
        text = payload.corrected_text
        record.corrected_text = text
    result = grade(question, text)
    if payload.score is not None:
        if payload.score > record.max_score or not payload.note:
            raise HTTPException(422, "El puntaje manual debe estar dentro de la rúbrica y tener una justificación.")
        outcome = Grade(payload.score, False, payload.note, result.error_category, result.criteria_results)
    else:
        outcome = result
    if changed or resolving:
        proposals = extra_candidates(settings, db, [(question, text, result)])
        replace_findings(db, record, question, result, proposals.get(question.id, []))
    apply_grade(record, outcome)
    record.teacher_note, record.reviewed_at = payload.note, now()
    db.flush()
    remaining = db.scalar(select(Analysis.id).where(Analysis.submission_id == item.id,
                                                   Analysis.review_required.is_(True)).limit(1))
    item.processing_status = "needs_review" if remaining else "completed"
    item.updated_at = now()
    db.commit()
    return record
