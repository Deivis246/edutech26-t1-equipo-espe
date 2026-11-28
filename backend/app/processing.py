import logging
from datetime import timedelta
from uuid import UUID

import httpx

from . import provider
from .assessments import get_or_404, questions_for
from .database import database
from .findings import extra_candidates, replace_findings
from .grading import ENGINE_VERSION, grade
from .models import Analysis, Submission, now
from .schemas import TypedAnswer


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
        fail_attempt(settings, submission_id, attempt_id, only_pending=True)


def process_submission(settings, submission_id: UUID, attempt_id: UUID):
    factory = database(settings)
    with factory.begin() as session:
        item = get_or_404(session, Submission, submission_id, lock=True)
        if item.attempt_id != attempt_id or item.processing_status != "pending":
            return item.processing_status
        item.processing_status = "processing"
        item.updated_at = now()
    try:
        with factory.begin() as session:
            item = session.get(Submission, submission_id)
            questions = questions_for(session, item.assessment_id)
            expected_ids = {question.id for question in questions}
            if item.source == "typed":
                parsed = [TypedAnswer.model_validate(value) for value in item.typed_answers]
                answers = {value.question_id: (value.text, None, False) for value in parsed}
            else:
                extracted = provider.extract(settings, settings.local_upload_dir / item.file_ref,
                                             item.file_mime, questions)
                answers = {}
                for value in extracted.answers:
                    if value.question_id not in expected_ids:
                        continue
                    if value.question_id in answers:
                        text, confidence, _ = answers[value.question_id]
                        answers[value.question_id] = (text, confidence, True)
                    else:
                        ambiguous = value.ambiguous or not value.text or value.confidence < settings.ocr_confidence_threshold
                        answers[value.question_id] = (value.text, value.confidence, ambiguous)
            ready = []
            for question in questions:
                text, confidence, ambiguous = answers.get(question.id, ("", None, True))
                ready.append((question, text, confidence, grade(question, text, ambiguous=ambiguous)))
            proposals = extra_candidates(settings, session, [(q, text, result) for q, text, _, result in ready])
            session.refresh(item, with_for_update=True)
            if item.attempt_id != attempt_id or item.processing_status != "processing":
                return item.processing_status
            for question, text, confidence, result in ready:
                analysis = Analysis(submission_id=item.id, question_id=question.id, recognized_text=text,
                                    confidence=confidence, skill=question.skill, max_score=question.max_score,
                                    rubric_version=question.rubric_version, engine_version=ENGINE_VERSION)
                apply_grade(analysis, result)
                session.add(analysis)
                session.flush()
                replace_findings(session, analysis, question, result, proposals.get(question.id, []))
            item.processing_status = "needs_review" if any(row[3].review_required for row in ready) else "completed"
            item.updated_at = now()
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
