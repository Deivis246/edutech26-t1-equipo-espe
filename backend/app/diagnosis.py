import logging
from collections import defaultdict
from uuid import UUID

import httpx
from fastapi import APIRouter, BackgroundTasks, HTTPException
from sqlalchemy import delete, select

from . import provider
from .assessments import Config, DB, get_or_404
from .database import database
from .findings import FINDING_ERROR_CATEGORIES, extra_candidates, replace_findings
from .grading import Grade, lines
from .models import (
    Analysis, Assessment, Concept, Finding, Group, GroupMember, Intervention, Question, Recommendation, Submission, now,
)
from .processing import n8n_dispatch
from .schemas import (
    DiagnosisView, FindingDecision, FindingEvidence, FindingView, GroupDecision, GroupView, InterventionInput,
    InterventionView, RecommendationEdit, RecommendationView,
)
from .study_resources import resource_search, resources_for


router = APIRouter(tags=["diagnóstico y refuerzo"])
logger = logging.getLogger(__name__)
AUTO_GROUP_CONFIDENCE = 0.75


def finding_rows(db, assessment_id, *, eligible=False):
    query = select(Finding, Analysis, Submission, Concept).join(
        Analysis, Analysis.id == Finding.analysis_id,
    ).join(Submission, Submission.id == Analysis.submission_id).join(Concept, Concept.id == Finding.concept_id).where(
        Submission.assessment_id == assessment_id, Submission.processing_status.in_(("completed", "needs_review")),
    )
    if eligible:
        query = query.where(
            Finding.status != "rejected", Finding.concept_id != "general", Analysis.review_required.is_(False),
            ((Finding.status == "accepted") | (Finding.confidence >= AUTO_GROUP_CONFIDENCE)),
        )
    return db.execute(query.order_by(Finding.finding_type, Submission.student_id, Finding.id)).all()


def finding_view(finding, analysis, submission, concept, assessment=None):
    if concept.id == "general":
        label = "Causa por confirmar"
    elif concept.id == "comprension_teorica" and assessment is not None:
        label = f"Deficiencia en: {assessment.topic}"
    else:
        label = f"Posible dificultad: {concept.name}"
    resources = resources_for(concept.id)
    if concept.id == "comprension_teorica" and assessment is not None and not resources:
        query = f"{assessment.topic} {assessment.subject}".strip()
        resources = [resource_search("video", query), resource_search("lesson", query)]
    return FindingView(
        id=finding.id, analysis_id=finding.analysis_id, student_id=submission.student_id,
        finding_type=finding.finding_type, concept_id=finding.concept_id,
        label=label,
        evidence=FindingEvidence(question_id=analysis.question_id, step=finding.step,
                                 observed_issue=finding.observed_issue),
        resources=resources,
        relationship=finding.relationship, confidence=finding.confidence,
        verification_activity=finding.verification_activity, status=finding.status,
        teacher_note=finding.teacher_note, decided_at=finding.decided_at,
    )


@router.get("/assessments/{id}/findings", response_model=list[FindingView])
def list_findings(id: UUID, db: DB):
    assessment = get_or_404(db, Assessment, id)
    return [finding_view(*row, assessment=assessment) for row in finding_rows(db, id)]


def findings_by_concept(db, assessment_id):
    grouped = defaultdict(list)
    for row in finding_rows(db, assessment_id, eligible=True):
        grouped[row[0].concept_id].append(row)
    return grouped


def group_members(db, group_id):
    return db.scalars(select(GroupMember.student_id).where(GroupMember.group_id == group_id)
                      .order_by(GroupMember.student_id)).all()


def write_members(db, group, student_ids):
    db.execute(delete(GroupMember).where(GroupMember.group_id == group.id))
    db.add_all(GroupMember(group_id=group.id, student_id=student_id) for student_id in sorted(student_ids))


def sync_groups(db, assessment_id):
    assessment = db.get(Assessment, assessment_id)
    findings = findings_by_concept(db, assessment_id)
    existing = {group.skill_id: group for group in db.scalars(
        select(Group).where(Group.assessment_id == assessment_id)
    )}
    for skill in sorted(set(existing) | set(findings)):
        evidence = findings[skill]
        supported = {row[2].student_id for row in evidence}
        group = existing.get(skill)
        if len(supported) < 2 and group is None:
            continue
        if group is None:
            group_topic = assessment.topic if (skill == "comprension_teorica" and assessment is not None) else evidence[0][3].name
            group = Group(assessment_id=assessment_id, skill_id=skill,
                          label=f"Refuerzo · {group_topic}")
            db.add(group)
            db.flush()
        current = set(group_members(db, group.id))
        if group.status == "proposed" and current != supported:
            write_members(db, group, supported)
        elif current != supported and group.status == "approved":
            group.status = "proposed"
            write_members(db, group, supported)
            recommendation = db.scalar(select(Recommendation).where(Recommendation.group_id == group.id))
            if recommendation and recommendation.status == "approved":
                recommendation.status = "proposed"


@router.patch("/findings/{id}/decision", response_model=FindingView)
def decide_finding(id: UUID, payload: FindingDecision, db: DB):
    finding = get_or_404(db, Finding, id)
    analysis = get_or_404(db, Analysis, finding.analysis_id)
    submission = get_or_404(db, Submission, analysis.submission_id)
    get_or_404(db, Assessment, submission.assessment_id, lock=True)
    db.refresh(finding, with_for_update=True)
    db.refresh(analysis)
    if payload.status == "accepted" and analysis.review_required:
        raise HTTPException(409, "Confirma primero la lectura de la respuesta.")
    if payload.status == "accepted" and finding.finding_type == "additional_prerequisite_gap" and not payload.note:
        raise HTTPException(422, "Explica qué verificación docente respalda el hallazgo adicional.")
    finding.status, finding.teacher_note, finding.decided_at = payload.status, payload.note, now()
    db.flush()
    sync_groups(db, submission.assessment_id)
    db.commit()
    return finding_view(finding, analysis, submission, db.get(Concept, finding.concept_id))


def group_view(db, group, evidence):
    students = group_members(db, group.id)
    return GroupView(id=group.id, assessment_id=group.assessment_id, skill_id=group.skill_id, label=group.label,
                     status=group.status, student_ids=students,
                     evidence_count=sum(row[2].student_id in students for row in evidence))


@router.get("/assessments/{id}/groups", response_model=list[GroupView])
def list_groups(id: UUID, db: DB):
    get_or_404(db, Assessment, id)
    evidence = findings_by_concept(db, id)
    groups = db.scalars(select(Group).where(Group.assessment_id == id).order_by(Group.skill_id))
    result = [group_view(db, group, evidence[group.skill_id]) for group in groups]
    return [group for group in result if len(group.student_ids) >= 2 or group.status == "rejected"]


@router.get("/assessments/{id}/diagnosis", response_model=DiagnosisView)
def diagnosis(id: UUID, db: DB):
    findings = list_findings(id, db)
    groups = list_groups(id, db)
    summary = defaultdict(lambda: {"pending": 0, "accepted": 0})
    for finding in findings:
        if finding.status == "accepted":
            summary[finding.concept_id]["accepted"] += 1
        elif finding.status != "rejected":
            summary[finding.concept_id]["pending"] += 1
    return {"assessment_id": id, "findings": findings, "groups": groups, "skills": dict(summary)}


@router.post("/assessments/{id}/diagnosis/refresh", response_model=DiagnosisView)
def refresh_diagnosis(id: UUID, db: DB, settings: Config):
    get_or_404(db, Assessment, id, lock=True)
    has_findings = select(Finding.id).where(Finding.analysis_id == Analysis.id).exists()
    rows = db.execute(
        select(Analysis, Question).join(Submission, Submission.id == Analysis.submission_id)
        .join(Question, Question.id == Analysis.question_id)
        .where(
            Submission.assessment_id == id,
            Submission.processing_status.in_(("completed", "needs_review")),
            Analysis.rubric_version == Question.rubric_version,
            Analysis.review_required.is_(False),
            Analysis.score < Analysis.max_score,
            Analysis.error_category.in_(FINDING_ERROR_CATEGORIES),
            ~has_findings,
        )
        .order_by(Submission.id, Question.position)
        .with_for_update(of=Submission)
    ).all()

    observations_by_submission = defaultdict(list)
    for analysis, question in rows:
        text = analysis.corrected_text if analysis.corrected_text is not None else analysis.recognized_text
        if lines(text):
            result = Grade(analysis.score, False, analysis.evidence, analysis.error_category, [])
            observations_by_submission[analysis.submission_id].append((analysis, question, text, result))
    for observations in observations_by_submission.values():
        proposals = extra_candidates(settings, db, [(q, text, result) for _, q, text, result in observations],
                                     local_only=True)
        for analysis, question, _, result in observations:
            replace_findings(db, analysis, question, result, proposals.get(question.id, []))
    if observations_by_submission:
        db.flush()
        sync_groups(db, id)
        db.commit()
    return diagnosis(id, db)


@router.patch("/groups/{id}/decision", response_model=GroupView)
def decide_group(id: UUID, payload: GroupDecision, db: DB):
    group = get_or_404(db, Group, id)
    get_or_404(db, Assessment, group.assessment_id, lock=True)
    db.refresh(group)
    evidence = findings_by_concept(db, group.assessment_id)[group.skill_id]
    supported = {row[2].student_id for row in evidence}
    current = set(group_members(db, id))
    if payload.student_ids is not None:
        chosen = set(payload.student_ids)
    elif payload.status == "proposed":
        chosen = supported
    else:
        chosen = current
    if payload.status != "rejected" and (not chosen or not chosen <= supported):
        raise HTTPException(422, "Selecciona estudiantes con evidencia del análisis para esta dificultad.")
    if payload.student_ids is not None and not chosen <= supported:
        raise HTTPException(422, "Todos los integrantes deben tener evidencia de la misma dificultad.")
    if current != chosen:
        write_members(db, group, chosen)
    group.status = payload.status
    recommendation = db.scalar(select(Recommendation).where(Recommendation.group_id == id))
    if recommendation and recommendation.status == "approved" and (group.status != "approved" or chosen != current):
        recommendation.status = "proposed"
    db.commit()
    return group_view(db, group, evidence)


def can_regenerate(item, concept):
    if item.status != "proposed":
        return False
    if item.study_meta:
        return item.study_meta.get("source") == "local"
    return (item.title == f"Práctica guiada: {concept.name}" and item.activity == concept.activity
            and item.objective == concept.description and item.rationale.startswith("Grupo sugerido por "))


def recommendation_view(db, item, group, *, concept=None, evidence=None):
    concept = concept if concept is not None else db.get(Concept, group.skill_id)
    if evidence is None:
        evidence = findings_by_concept(db, group.assessment_id)[group.skill_id]
    members = set(group_members(db, group.id))
    observations = {}
    for finding, analysis, submission, _ in evidence:
        if submission.student_id not in members:
            continue
        key = (finding.observed_issue, finding.step)
        if key not in observations:
            observations[key] = FindingEvidence(question_id=analysis.question_id, step=finding.step,
                                                observed_issue=finding.observed_issue)
        if len(observations) == 3:
            break
    meta = item.study_meta or {}
    source = meta.get("source", "legacy")
    resources = resources_for(group.skill_id)
    suggested_kind = meta.get("resource_kind")
    if suggested_kind and not any(resource.kind == suggested_kind for resource in resources):
        resources.insert(0, resource_search(suggested_kind, meta["resource_query"]))
    if concept.id == "comprension_teorica" and meta.get("resource_query"):
        for kind in ("video", "lesson", "course"):
            if not any(resource.kind == kind for resource in resources):
                resources.append(resource_search(kind, meta["resource_query"]))
    return RecommendationView(id=item.id, group_id=item.group_id, skill=group.skill_id,
                              topic=item.title if source in {"gemini", "teacher"} or concept.id == "comprension_teorica" else concept.name,
                              title=item.title, objective=item.objective, activity=item.activity, rationale=item.rationale,
                              evidence=list(observations.values()), resources=resources, source=source,
                              can_regenerate=can_regenerate(item, concept),
                              status=item.status, requires_teacher_approval=item.status == "proposed")


def recommendation_contexts(db, assessment):
    findings = findings_by_concept(db, assessment.id)
    rows = db.execute(select(Group, Concept, Recommendation).join(Concept, Concept.id == Group.skill_id)
                      .outerjoin(Recommendation, Recommendation.group_id == Group.id)
                      .where(Group.assessment_id == assessment.id, Group.status == "approved")).all()
    for group, concept, existing in rows:
        if existing is not None and not can_regenerate(existing, concept):
            continue
        members = set(group_members(db, group.id))
        relevant = [row for row in findings[group.skill_id] if row[2].student_id in members]
        if not members or {row[2].student_id for row in relevant} != members:
            continue
        issues = list(dict.fromkeys(row[0].observed_issue for row in relevant))[:4]
        context = {
            "materia": assessment.subject, "tema_evaluado": assessment.topic, "subtema": assessment.subtopic,
            "nivel": assessment.level, "habilidad": concept.name, "descripcion_habilidad": concept.description,
            "errores_observados": [issue[:500] for issue in issues],
        }
        yield group.id, concept, existing, context


def generate_recommendations(settings, assessment_id):
    factory = database(settings)
    with factory() as db:
        assessment = get_or_404(db, Assessment, assessment_id)
        pending = {group_id: context for group_id, _, _, context in recommendation_contexts(db, assessment)}
    drafts = {}
    if settings.has_text_ai and settings.app_env != "test":
        for group_id, context in pending.items():
            try:
                drafts[group_id] = provider.recommend_study(settings, context)
            except (httpx.HTTPError, ValueError, RuntimeError) as exc:
                logger.warning("La cadena de proveedores no generó el refuerzo (%s); se usará una guía local.", type(exc).__name__)
                break

    with factory.begin() as db:
        assessment = get_or_404(db, Assessment, assessment_id, lock=True)
        for group_id, concept, existing, context in recommendation_contexts(db, assessment):
            if pending.get(group_id) != context:
                continue
            draft = drafts.get(group_id)
            if draft is None and existing and (existing.study_meta or {}).get("source") == "local":
                continue
            item = existing if existing is not None else Recommendation(group_id=group_id, status="proposed")
            if draft is not None:
                advice, source = draft
                item.title, item.objective, item.rationale, item.activity = advice.topic, advice.objective, advice.rationale, advice.activity
                item.study_meta = {"source": source, "resource_kind": advice.resource_kind, "resource_query": advice.resource_query}
            else:
                topic_query = f"{assessment.topic} {assessment.subject}".strip() if concept.id == "comprension_teorica" else concept.name
                topic_label = assessment.topic if concept.id == "comprension_teorica" else concept.name
                item.title = f"Refuerzo de {topic_label.lower()}"
                item.objective = concept.description
                item.rationale = context["errores_observados"][0]
                item.activity = ("Empieza por un video, una lección o un curso del tema. Fíjate en cómo explica el paso "
                                 "señalado y comprueba lo aprendido con un ejemplo diferente.")
                item.study_meta = {"source": "local", "resource_kind": "lesson", "resource_query": topic_query}
            db.add(item)
        db.flush()
        return list_recommendations(assessment_id, db)


@router.post("/assessments/{id}/recommendations/generate", status_code=202)
def request_recommendations(id: UUID, db: DB, settings: Config, tasks: BackgroundTasks):
    get_or_404(db, Assessment, id)
    if not db.scalar(select(Group.id).where(Group.assessment_id == id, Group.status == "approved").limit(1)):
        raise HTTPException(409, "Aprueba al menos un grupo antes de solicitar actividades.")
    if settings.n8n_webhook_url:
        try:
            n8n_dispatch(settings, "generate-recommendations", {"assessment_id": str(id)})
        except httpx.HTTPError as exc:
            logger.warning("No se pudieron solicitar recomendaciones a n8n (%s)", type(exc).__name__)
            raise HTTPException(502, "No se pudo iniciar el workflow de recomendaciones.") from None
    elif settings.use_sync_tasks:
        generate_recommendations(settings, id)
    else:
        tasks.add_task(generate_recommendations, settings, id)
    return {"assessment_id": id, "status": "pending"}


@router.get("/assessments/{id}/recommendations", response_model=list[RecommendationView])
def list_recommendations(id: UUID, db: DB):
    get_or_404(db, Assessment, id)
    rows = db.execute(select(Recommendation, Group, Concept).join(Group, Group.id == Recommendation.group_id)
                      .join(Concept, Concept.id == Group.skill_id)
                      .where(Group.assessment_id == id).order_by(Group.skill_id))
    evidence = findings_by_concept(db, id)
    return [recommendation_view(db, item, group, concept=concept, evidence=evidence[group.skill_id])
            for item, group, concept in rows]


def recommendation_for_update(id, db):
    item = get_or_404(db, Recommendation, id)
    group = get_or_404(db, Group, item.group_id)
    get_or_404(db, Assessment, group.assessment_id, lock=True)
    db.refresh(group)
    db.refresh(item)
    return item, group


@router.post("/recommendations/{id}/approve", response_model=RecommendationView)
def approve_recommendation(id: UUID, db: DB):
    item, group = recommendation_for_update(id, db)
    if group.status != "approved" or item.status == "rejected":
        raise HTTPException(409, "Se requiere un grupo aprobado y una recomendación vigente.")
    item.status = "approved"
    db.commit()
    return recommendation_view(db, item, group)


@router.put("/recommendations/{id}", response_model=RecommendationView)
def edit_recommendation(id: UUID, payload: RecommendationEdit, db: DB):
    item, group = recommendation_for_update(id, db)
    if group.status != "approved":
        raise HTTPException(409, "Aprueba el grupo antes de editar el refuerzo.")
    for key, value in payload.model_dump().items():
        setattr(item, key, value)
    item.study_meta = {**(item.study_meta or {}), "source": "teacher"}
    item.status = "proposed"
    db.commit()
    return recommendation_view(db, item, group)


@router.post("/recommendations/{id}/reject", response_model=RecommendationView)
def reject_recommendation(id: UUID, db: DB):
    item, group = recommendation_for_update(id, db)
    item.status = "rejected"
    db.commit()
    return recommendation_view(db, item, group)


@router.post("/interventions", response_model=InterventionView, status_code=201)
def log_intervention(payload: InterventionInput, db: DB):
    recommendation, group = recommendation_for_update(payload.recommendation_id, db)
    students = set(group_members(db, group.id))
    if recommendation.status != "approved" or group.status != "approved":
        raise HTTPException(409, "Aprueba la recomendación y el grupo antes de registrar una intervención.")
    if len(payload.participant_ids) != len(set(payload.participant_ids)) or not set(payload.participant_ids) <= students:
        raise HTTPException(422, "Usa participantes únicos del grupo aprobado.")
    item = Intervention(**payload.model_dump())
    db.add(item)
    db.commit()
    return item


@router.get("/assessments/{id}/interventions", response_model=list[InterventionView])
def list_interventions(id: UUID, db: DB):
    get_or_404(db, Assessment, id)
    return db.scalars(select(Intervention).join(Recommendation, Recommendation.id == Intervention.recommendation_id)
                      .join(Group, Group.id == Recommendation.group_id).where(Group.assessment_id == id)
                      .order_by(Intervention.date_applied, Intervention.id)).all()
