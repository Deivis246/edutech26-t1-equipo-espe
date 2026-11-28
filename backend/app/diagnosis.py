import logging
from collections import defaultdict
from uuid import UUID

import httpx
from fastapi import APIRouter, BackgroundTasks, HTTPException
from sqlalchemy import delete, select

from .assessments import Config, DB, get_or_404
from .database import database
from .models import (
    Analysis, Assessment, Concept, Finding, Group, GroupMember, Intervention, Recommendation, Submission, now,
)
from .processing import n8n_dispatch
from .schemas import (
    DiagnosisView, FindingDecision, FindingEvidence, FindingView, GroupDecision, GroupView, InterventionInput,
    InterventionView, RecommendationEdit, RecommendationView,
)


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
            Finding.status != "rejected", Analysis.review_required.is_(False),
            ((Finding.status == "accepted") | (Finding.confidence >= AUTO_GROUP_CONFIDENCE)),
        )
    return db.execute(query.order_by(Finding.finding_type, Submission.student_id, Finding.id)).all()


def finding_view(finding, analysis, submission, concept):
    return FindingView(
        id=finding.id, analysis_id=finding.analysis_id, student_id=submission.student_id,
        finding_type=finding.finding_type, concept_id=finding.concept_id,
        label=f"Posible dificultad: {concept.name}",
        evidence=FindingEvidence(question_id=analysis.question_id, step=finding.step,
                                 observed_issue=finding.observed_issue),
        relationship=finding.relationship, confidence=finding.confidence,
        verification_activity=finding.verification_activity, status=finding.status,
        teacher_note=finding.teacher_note, decided_at=finding.decided_at,
    )


@router.get("/assessments/{id}/findings", response_model=list[FindingView])
def list_findings(id: UUID, db: DB):
    get_or_404(db, Assessment, id)
    return [finding_view(*row) for row in finding_rows(db, id)]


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
            group = Group(assessment_id=assessment_id, skill_id=skill,
                          label=f"Refuerzo · {evidence[0][3].name}")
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


def recommendation_view(item, group):
    return RecommendationView(id=item.id, group_id=item.group_id, skill=group.skill_id, title=item.title,
                              objective=item.objective, activity=item.activity, rationale=item.rationale,
                              status=item.status, requires_teacher_approval=item.status == "proposed")


def generate_recommendations(settings, assessment_id):
    with database(settings).begin() as db:
        get_or_404(db, Assessment, assessment_id, lock=True)
        findings = findings_by_concept(db, assessment_id)
        rows = db.execute(select(Group, Concept).join(Concept, Concept.id == Group.skill_id).where(
            Group.assessment_id == assessment_id, Group.status == "approved",
        ))
        for group, concept in rows:
            if db.scalar(select(Recommendation.id).where(Recommendation.group_id == group.id)):
                continue
            members = set(group_members(db, group.id))
            relevant = [row for row in findings[group.skill_id] if row[2].student_id in members]
            if not members or {row[2].student_id for row in relevant} != members:
                continue
            db.add(Recommendation(
                group_id=group.id, title=f"Práctica guiada: {concept.name}",
                objective=concept.description, activity=concept.activity,
                rationale=f"Grupo sugerido por {len(relevant)} evidencia(s) de {len(members)} estudiante(s) con la misma dificultad. Aprobado por el docente.",
                status="proposed",
            ))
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
    rows = db.execute(select(Recommendation, Group).join(Group, Group.id == Recommendation.group_id)
                      .where(Group.assessment_id == id).order_by(Group.skill_id))
    return [recommendation_view(item, group) for item, group in rows]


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
    return recommendation_view(item, group)


@router.put("/recommendations/{id}", response_model=RecommendationView)
def edit_recommendation(id: UUID, payload: RecommendationEdit, db: DB):
    item, group = recommendation_for_update(id, db)
    if group.status != "approved":
        raise HTTPException(409, "Aprueba el grupo antes de editar el refuerzo.")
    for key, value in payload.model_dump().items():
        setattr(item, key, value)
    item.status = "proposed"
    db.commit()
    return recommendation_view(item, group)


@router.post("/recommendations/{id}/reject", response_model=RecommendationView)
def reject_recommendation(id: UUID, db: DB):
    item, group = recommendation_for_update(id, db)
    item.status = "rejected"
    db.commit()
    return recommendation_view(item, group)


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
