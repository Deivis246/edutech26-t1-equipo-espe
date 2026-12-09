import logging
from datetime import timedelta
from uuid import UUID

import httpx
from sqlalchemy import delete, select

from . import provider
from .assessments import get_or_404, questions_for
from .database import database
from .findings import extra_candidates, replace_findings
from .grading import ENGINE_VERSION, THEORETICAL_ENGINE_VERSION, Grade, display_transcription, grade
from .models import Analysis, Assessment, Finding, Submission, now
from .schemas import TypedAnswer
from .storage import local_upload_path


logger = logging.getLogger(__name__)
STALE_AFTER = timedelta(minutes=5)


def fail_attempt(settings, submission_id: UUID, attempt_id: UUID, *, only_pending=False):
    with database(settings).begin() as session:
        item = get_or_404(session, Submission, submission_id, lock=True)
        statuses = {"pending"} if only_pending else {"pending", "processing"}
        if item.attempt_id == attempt_id and item.processing_status in statuses:
            item.processing_status = "failed"
            item.failure = "No se pudo procesar la entrega. Puedes reintentar."
            item.updated_at = now()
        return item.processing_status


def n8n_dispatch(settings, action: str, payload: dict):
    url = f"{settings.n8n_webhook_url.rstrip('/')}/fallaraiz/{action}"
    response = httpx.post(url, json=payload, timeout=10, follow_redirects=False,
                          headers={"x-fallaraiz-webhook": settings.n8n_webhook_token.get_secret_value()})
    response.raise_for_status()


def dispatch_submission(settings, submission_id: UUID, attempt_id: UUID):
    if not settings.n8n_webhook_url:
        process_submission(settings, submission_id, attempt_id)
        return
    try:
        n8n_dispatch(settings, "process-submission",
                     {"submission_id": str(submission_id), "attempt_id": str(attempt_id)})
    except httpx.HTTPError as exc:
        logger.warning("No se pudo entregar el trabajo a n8n (%s)", type(exc).__name__)
        process_submission(settings, submission_id, attempt_id)


def index_file_answers(extracted, question_ids):
    answers = {}
    for answer in extracted.answers:
        if answer.question_id in question_ids:
            previous = answers.get(answer.question_id)
            answers[answer.question_id] = previous.model_copy(update={"ambiguous": True}) if previous else answer
    return answers


def grade_file_answer(settings, question, answer):
    if answer is None or not answer.text.strip():
        return grade(question, "", review_reason="No se identificó una respuesta para esta pregunta. Comprueba el archivo original.")
    if answer.ambiguous:
        return grade(question, answer.text, review_reason="Hay símbolos dudosos o líneas que no se pudieron asignar con seguridad a esta pregunta. Comprueba el archivo original.")
    if answer.confidence < settings.ocr_confidence_threshold:
        return grade(question, answer.text, review_reason="La lectura del archivo fue poco clara. Confirma la transcripción con el archivo original.")
    return grade(question, answer.text)


def process_submission(settings, submission_id: UUID, attempt_id: UUID, *, regrade=False):
    factory = database(settings)
    with factory.begin() as session:
        item = get_or_404(session, Submission, submission_id, lock=True)
        allowed_statuses = {"pending", "processing"} if regrade else {"pending"}
        if item.attempt_id != attempt_id or item.processing_status not in allowed_statuses:
            return item.processing_status
        item.processing_status = "processing"
        item.updated_at = now()
    try:
        with factory.begin() as session:
            item = session.get(Submission, submission_id)
            assessment = session.get(Assessment, item.assessment_id)
            configuration_version = assessment.configuration_version
            questions = questions_for(session, item.assessment_id)
            expected_ids = {question.id for question in questions}
            previous = {}
            if regrade:
                previous_rows = session.scalars(select(Analysis).where(Analysis.submission_id == item.id)).all()
                previous = {record.question_id: record for record in previous_rows if record.question_id in expected_ids}
                obsolete_ids = [record.id for record in previous_rows if record.question_id not in expected_ids]
                if obsolete_ids:
                    session.execute(delete(Finding).where(Finding.analysis_id.in_(obsolete_ids)))
                    session.execute(delete(Analysis).where(Analysis.id.in_(obsolete_ids)))
            if item.source == "typed":
                parsed = [TypedAnswer.model_validate(value) for value in item.typed_answers]
                answers = {value.question_id: value for value in parsed}
            else:
                with local_upload_path(settings, item.file_ref) as file_path:
                    extracted = provider.extract(settings, file_path, item.file_mime, questions)
                answers = index_file_answers(extracted, expected_ids)
            ready = []
            for question in questions:
                answer = answers.get(question.id)
                text = answer.text if answer else ""
                confidence = answer.confidence if answer and item.source == "file" else None
                previous_analysis = previous.get(question.id)
                corrected_text = previous_analysis.corrected_text if previous_analysis else None
                theoretical = question.question_type == "theoretical"
                if (theoretical and previous_analysis is not None and previous_analysis.reviewed_at is not None
                        and previous_analysis.score is not None and previous_analysis.rubric_version == question.rubric_version
                        and previous_analysis.teacher_note and previous_analysis.evidence == previous_analysis.teacher_note):
                    result = Grade(previous_analysis.score, False, previous_analysis.evidence, None, [])
                elif corrected_text is not None:
                    result = grade(question, corrected_text)
                elif item.source == "file":
                    result = grade_file_answer(settings, question, answer)
                else:
                    result = grade(question, text)
                visible_text = display_transcription(text) if item.source == "file" and not theoretical else text
                ready.append((question, visible_text, confidence, result, previous_analysis, corrected_text))
            proposals = extra_candidates(settings, session, [(q, corrected if corrected is not None else text, result)
                                                               for q, text, _, result, _, corrected in ready])
            session.refresh(item, with_for_update=True)
            if item.attempt_id != attempt_id or item.processing_status != "processing":
                return item.processing_status
            for question, text, confidence, result, analysis, corrected_text in ready:
                version = THEORETICAL_ENGINE_VERSION if question.question_type == "theoretical" else ENGINE_VERSION
                if analysis is None:
                    analysis = Analysis(submission_id=item.id, question_id=question.id, recognized_text=text,
                                        confidence=confidence, skill=question.skill, max_score=question.max_score,
                                        rubric_version=question.rubric_version, engine_version=version)
                else:
                    analysis.recognized_text = text
                    analysis.corrected_text = corrected_text
                    analysis.confidence = confidence
                    analysis.skill = question.skill
                    analysis.max_score = question.max_score
                    analysis.rubric_version = question.rubric_version
                    analysis.engine_version = version
                apply_grade(analysis, result)
                session.add(analysis)
                session.flush()
                replace_findings(session, analysis, question, result, proposals.get(question.id, []))
            item.processing_status = "needs_review" if any(row[3].review_required for row in ready) else "completed"
            item.graded_version = configuration_version
            item.updated_at = now()
            from .diagnosis import sync_groups
            sync_groups(session, item.assessment_id)
            return item.processing_status
    except Exception as exc:
        logger.error("Fallo al procesar entrega %s (%s)", submission_id, type(exc).__name__)
        return fail_attempt(settings, submission_id, attempt_id)


def apply_grade(analysis: Analysis, result):
    analysis.score = result.score
    analysis.review_required = result.review_required
    analysis.error_category = result.error_category
    analysis.evidence = result.evidence
    analysis.criteria_results = [criterion.model_dump() for criterion in result.criteria_results]
