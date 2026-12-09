from datetime import timezone
from uuid import UUID, uuid4

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import ValidationError
from sqlalchemy import case, delete, select
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile as FormUpload

from .assessments import Config, DB, get_or_404, questions_for
from .findings import extra_candidates, replace_findings
from .grading import ENGINE_VERSION, THEORETICAL_ENGINE_VERSION, Grade, display_transcription, grade
from .models import Analysis, Assessment, Finding, Question, Student, Submission, now
from .processing import STALE_AFTER, apply_grade, dispatch_submission, grade_file_answer, index_file_answers, process_submission
from .schemas import AnalysisReview, AnalysisView, SubmissionAnalysis, SubmissionInput, SubmissionView
from .storage import delete_upload, is_remote_ref, local_upload_path, read_upload_bytes, store_upload


router = APIRouter(tags=["entregas"])

outdated_engine = Analysis.engine_version != case(
    (Question.question_type == "theoretical", THEORETICAL_ENGINE_VERSION), else_=ENGINE_VERSION,
)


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
    stored_ref = None
    try:
        db.flush()
        if upload:
            stored_ref, item.file_mime = store_upload(settings, item.id, upload)
            item.file_ref = stored_ref
        db.commit()
    except IntegrityError:
        db.rollback()
        delete_upload(settings, stored_ref)
        raise HTTPException(409, "Ya existe una entrega para este estudiante y evaluación.") from None
    except Exception:
        db.rollback()
        delete_upload(settings, stored_ref)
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
    if item.source == "typed":
        if settings.use_sync_tasks and not settings.n8n_webhook_url:
            await run_in_threadpool(dispatch_submission, settings, item.id, item.attempt_id)
        else:
            tasks.add_task(dispatch_submission, settings, item.id, item.attempt_id)
    return submission_view(item)


@router.get("/assessments/{id}/submissions", response_model=list[SubmissionView])
def list_submissions(id: UUID, db: DB):
    assessment = get_or_404(db, Assessment, id)
    rows = db.scalars(select(Submission).where(Submission.assessment_id == id).order_by(Submission.submitted_at)).all()
    if not rows:
        return []
    records = db.execute(select(Analysis.submission_id, Analysis.score, outdated_engine)
                         .join(Question, Question.id == Analysis.question_id)
                         .where(Analysis.submission_id.in_([item.id for item in rows]))).all()
    scores: dict[UUID, list[float | None]] = {}
    old_engine_ids = set()
    for submission_id, score, outdated in records:
        scores.setdefault(submission_id, []).append(score)
        if outdated:
            old_engine_ids.add(submission_id)
    max_score = sum(question.max_score for question in questions_for(db, id))
    scale = assessment.grade_scale or max_score
    result = []
    for item in rows:
        view = submission_view(item)
        item_scores = scores.get(item.id, [])
        total = None
        if item.processing_status == "completed" and item_scores and all(value is not None for value in item_scores) and max_score:
            total = round(sum(item_scores) * scale / max_score, 4)
        needs_regrade = item.source == "file" and (0 < item.graded_version < assessment.configuration_version
            or item.id in old_engine_ids) \
            and item.processing_status in {"completed", "needs_review", "failed"}
        result.append(view.model_copy(update={"total_score": total, "max_score": scale,
                                             "needs_regrade": needs_regrade}))
    return result


@router.delete("/submissions/{id}", status_code=204)
def delete_submission(id: UUID, db: DB, settings: Config):
    item = get_or_404(db, Submission, id, lock=True)
    if item.processing_status == "processing":
        raise HTTPException(409, "Espera a que termine la calificación antes de borrar esta entrega.")
    assessment_id = item.assessment_id
    file_ref = item.file_ref
    analysis_ids = list(db.scalars(select(Analysis.id).where(Analysis.submission_id == id)))
    if analysis_ids:
        db.execute(delete(Finding).where(Finding.analysis_id.in_(analysis_ids)))
        db.execute(delete(Analysis).where(Analysis.id.in_(analysis_ids)))
    db.delete(item)
    db.flush()
    from .diagnosis import sync_groups
    sync_groups(db, assessment_id)
    db.commit()
    delete_upload(settings, file_ref)


@router.post("/assessments/{id}/grade", status_code=202)
def grade_submissions(id: UUID, db: DB, settings: Config, tasks: BackgroundTasks):
    assessment = get_or_404(db, Assessment, id)
    if assessment.status != "published":
        raise HTTPException(409, "Publica la evaluación antes de mandar las entregas a calificar.")
    rows = db.scalars(select(Submission).where(Submission.assessment_id == id)).all()
    queued = []
    for item in rows:
        if item.source != "file" or item.processing_status not in {"pending", "failed"}:
            continue
        if item.processing_status == "failed":
            item.attempt_id, item.failure, item.updated_at = uuid4(), None, now()
            item.processing_status = "pending"
        queued.append((item.id, item.attempt_id, item.graded_version > 0))
    if not queued:
        raise HTTPException(409, "No hay archivos pendientes para mandar a calificar.")
    db.commit()
    for submission_id, attempt_id, regrade in queued:
        if settings.use_sync_tasks and not settings.n8n_webhook_url:
            process_submission(settings, submission_id, attempt_id, regrade=regrade)
        else:
            tasks.add_task(process_submission, settings, submission_id, attempt_id, regrade=regrade)
    return {"queued": len(queued)}


@router.post("/assessments/{id}/regrade", status_code=202)
def regrade_submissions(id: UUID, db: DB, settings: Config, tasks: BackgroundTasks):
    assessment = get_or_404(db, Assessment, id, lock=True)
    if assessment.status != "published":
        raise HTTPException(409, "Publica la evaluación antes de recalificar entregas.")
    rows = db.scalars(select(Submission).where(Submission.assessment_id == id).with_for_update()).all()
    old_engine_ids = set(db.scalars(select(Analysis.submission_id)
        .join(Question, Question.id == Analysis.question_id)
        .where(Analysis.submission_id.in_([item.id for item in rows]), outdated_engine)).all()) if rows else set()
    queued = []
    for item in rows:
        stale_rubric = 0 < item.graded_version < assessment.configuration_version
        stale_engine = item.id in old_engine_ids
        if item.source != "file" or not (stale_rubric or stale_engine) \
                or item.processing_status not in {"completed", "needs_review", "failed"}:
            continue
        item.attempt_id, item.failure, item.updated_at = uuid4(), None, now()
        item.processing_status = "processing"
        queued.append((item.id, item.attempt_id))
    if not queued:
        raise HTTPException(409, "No hay entregas anteriores que necesiten recalificación.")
    db.commit()
    for submission_id, attempt_id in queued:
        if settings.use_sync_tasks and not settings.n8n_webhook_url:
            process_submission(settings, submission_id, attempt_id, regrade=True)
        else:
            tasks.add_task(process_submission, settings, submission_id, attempt_id, regrade=True)
    return {"queued": len(queued)}


@router.get("/submissions/{id}/file")
def original_file(id: UUID, db: DB, settings: Config):
    item = get_or_404(db, Submission, id)
    if not item.file_ref:
        raise HTTPException(404, "Esta entrega no tiene un archivo disponible.")
    headers = {"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", "Content-Security-Policy": "sandbox"}
    if is_remote_ref(item.file_ref):
        content = read_upload_bytes(settings, item.file_ref)
        return Response(content=content, media_type=item.file_mime or "application/octet-stream", headers=headers)
    path = settings.local_upload_dir / item.file_ref
    if not path.is_file():
        raise HTTPException(404, "Esta entrega no tiene un archivo disponible.")
    return FileResponse(path, media_type=item.file_mime, filename=path.name,
                        content_disposition_type="inline", headers=headers)


@router.post("/submissions/{id}/transcribe")
def transcribe_missing(id: UUID, db: DB, settings: Config):
    from . import provider
    item = get_or_404(db, Submission, id)
    if item.source != "file" or not item.file_ref or item.processing_status != "needs_review":
        raise HTTPException(409, "Selecciona una entrega con archivo pendiente de revisión.")
    attempt_id = item.attempt_id
    assessment = get_or_404(db, Assessment, item.assessment_id)
    configuration_version = assessment.configuration_version
    questions = {question.id: question for question in questions_for(db, assessment.id)}
    try:
        with local_upload_path(settings, item.file_ref) as file_path:
            extracted = provider.extract(settings, file_path, item.file_mime, list(questions.values()))
    except (OSError, ValueError, RuntimeError) as exc:
        raise HTTPException(422, "No se pudo leer el archivo original. Puedes completar la revisión manualmente.") from exc
    available = index_file_answers(extracted, questions)
    db.refresh(assessment, with_for_update=True)
    item = db.get(Submission, id, populate_existing=True, with_for_update=True)
    if (item is None or item.attempt_id != attempt_id or item.processing_status != "needs_review"
            or assessment.configuration_version != configuration_version):
        raise HTTPException(409, "La entrega o la evaluación cambió mientras se leía el archivo. Actualiza la página e inténtalo de nuevo.")
    updated = []
    for record in db.scalars(select(Analysis).where(Analysis.submission_id == id).with_for_update()):
        answer = available.get(record.question_id)
        if answer and answer.text and record.review_required and not record.recognized_text and record.corrected_text is None and record.reviewed_at is None:
            question = questions[record.question_id]
            if record.rubric_version != question.rubric_version:
                raise HTTPException(409, "La rúbrica cambió. Usa «Recalificar pruebas» en Entregas.")
            record.recognized_text = answer.text
            record.confidence = answer.confidence
            record.engine_version = THEORETICAL_ENGINE_VERSION if question.question_type == "theoretical" else ENGINE_VERSION
            result = grade_file_answer(settings, question, answer)
            apply_grade(record, result)
            updated.append((record, question, result))
    if not updated:
        raise HTTPException(422, "No se identificaron nuevas respuestas numeradas. Puedes transcribirlas en Revisar respuesta.")
    proposals = extra_candidates(settings, db, [(question, record.recognized_text, result)
                                               for record, question, result in updated])
    for record, question, result in updated:
        replace_findings(db, record, question, result, proposals.get(question.id, []))
    update_review_status(db, item)
    db.commit()
    return {"updated": len(updated)}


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
    processor = process_submission if item.source == "file" else dispatch_submission
    regrade_flag = item.source == "file" and item.graded_version > 0
    if settings.use_sync_tasks and not settings.n8n_webhook_url:
        if regrade_flag:
            processor(settings, item.id, item.attempt_id, regrade=True)
        else:
            processor(settings, item.id, item.attempt_id)
    elif regrade_flag:
        tasks.add_task(processor, settings, item.id, item.attempt_id, regrade=True)
    else:
        tasks.add_task(processor, settings, item.id, item.attempt_id)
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
    scale = db.get(Assessment, item.assessment_id).grade_scale or max_score
    total = None
    if max_score and results and all(record.score is not None for record in results):
        total = round(sum(record.score for record in results) * scale / max_score, 4)
    return SubmissionAnalysis(submission=submission_view(item), max_score=scale, total_score=total,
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
    result = grade(question, text)
    if changed or resolving:
        record.corrected_text = text if question.question_type == "theoretical" else display_transcription(text)
    if payload.score is not None:
        if payload.score > record.max_score or not payload.note:
            raise HTTPException(422, "El puntaje manual debe estar dentro de la rúbrica y tener una justificación.")
        outcome = Grade(payload.score, False, payload.note, result.error_category, result.criteria_results)
    else:
        outcome = result
    if changed or resolving:
        proposals = extra_candidates(settings, db, [(question, record.corrected_text, result)])
        replace_findings(db, record, question, result, proposals.get(question.id, []))
    apply_grade(record, outcome)
    record.teacher_note, record.reviewed_at = payload.note, now()
    update_review_status(db, item)
    db.commit()
    return record


def update_review_status(db, item):
    db.flush()
    remaining = db.scalar(select(Analysis.id).where(Analysis.submission_id == item.id,
                                                   Analysis.review_required.is_(True)).limit(1))
    item.processing_status = "needs_review" if remaining else "completed"
    item.updated_at = now()
    from .diagnosis import sync_groups
    sync_groups(db, item.assessment_id)
