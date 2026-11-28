from collections import defaultdict

from fastapi import APIRouter
from sqlalchemy import func, select

from .assessments import DB, get_or_404, questions_for
from .comparison import compare
from .diagnosis import findings_by_concept, group_members
from .models import (
    Analysis, Assessment, Concept, Course, Finding, Group, GroupMember, Intervention, Recommendation, Student, Submission,
)
from .schemas import (
    CourseGroupMember, CourseGroupView, StudentFindingSummary, StudentGroupSummary, StudentInterventionSummary,
    StudentOverview, StudentSkillSnapshot, StudentSubmissionSummary, StudentView,
)


router = APIRouter(tags=["estudiantes y grupos"])


def build_student_overview(db, student: Student) -> StudentOverview:
    assessments = db.scalars(
        select(Assessment).where(Assessment.class_id == student.class_id).order_by(Assessment.created_at.desc())
    ).all()
    assessment_map = {item.id: item for item in assessments}
    concepts = {item.id: item for item in db.scalars(select(Concept)).all()}

    max_by_assessment: dict = {}
    for exam in assessments:
        qs = questions_for(db, exam.id)
        max_by_assessment[exam.id] = sum(q.max_score for q in qs)

    submissions = db.scalars(
        select(Submission)
        .where(Submission.student_id == student.id)
        .order_by(Submission.submitted_at.desc())
    ).all()

    sub_ids = [sub.id for sub in submissions]
    analyses = (
        db.scalars(select(Analysis).where(Analysis.submission_id.in_(sub_ids))).all()
        if sub_ids
        else []
    )
    analyses_by_sub = defaultdict(list)
    for analysis in analyses:
        analyses_by_sub[analysis.submission_id].append(analysis)

    sub_summaries: list[StudentSubmissionSummary] = []
    pcts: list[float] = []
    completed_count = 0

    for sub in submissions:
        exam = assessment_map.get(sub.assessment_id)
        exam_title = exam.title if exam else "Evaluación"
        sub_analyses = analyses_by_sub.get(sub.id, [])
        max_score = sum(a.max_score for a in sub_analyses) or max_by_assessment.get(sub.assessment_id, 0.0)
        needs_review = any(a.review_required or a.score is None for a in sub_analyses)
        total_score = (
            None
            if not sub_analyses or needs_review or sub.processing_status != "completed"
            else round(sum(a.score for a in sub_analyses if a.score is not None), 2)
        )
        pct = round((total_score / max_score) * 100, 1) if total_score is not None and max_score > 0 else None
        if sub.processing_status == "completed":
            completed_count += 1
        if pct is not None:
            pcts.append(pct)
        sub_summaries.append(
            StudentSubmissionSummary(
                submission_id=sub.id,
                assessment_id=sub.assessment_id,
                assessment_title=exam_title,
                submitted_at=sub.submitted_at,
                processing_status=sub.processing_status,
                total_score=total_score,
                max_score=round(max_score, 2),
                pct=pct,
            )
        )

    skill_scores = defaultdict(lambda: [0.0, 0.0, 0])  # earned, max, attempts
    for analysis in analyses:
        if not analysis.review_required and analysis.score is not None and analysis.max_score > 0:
            entry = skill_scores[analysis.skill]
            entry[0] += analysis.score
            entry[1] += analysis.max_score
            entry[2] += 1

    skill_deltas: dict[str, tuple[float, float, float]] = {}
    for exam in assessments:
        if exam.baseline_assessment_id:
            comp = compare(db, exam.baseline_assessment_id, exam.id)
            st_prog = next((item for item in comp.students if item.student_id == student.id), None)
            if st_prog:
                for sk in st_prog.skills:
                    skill_deltas[sk.skill] = (sk.baseline_pct, sk.followup_pct, sk.delta_pp)

    skills: list[StudentSkillSnapshot] = []
    for skill_id in sorted(skill_scores):
        earned, total_max, attempts = skill_scores[skill_id]
        avg_pct = round((earned / total_max) * 100, 1) if total_max > 0 else 0.0
        concept = concepts.get(skill_id)
        baseline_pct, followup_pct, delta_pp = skill_deltas.get(skill_id, (None, None, None))
        skills.append(
            StudentSkillSnapshot(
                skill_id=skill_id,
                skill_name=concept.name if concept else skill_id.replace("_", " "),
                average_pct=avg_pct,
                attempts=attempts,
                baseline_pct=baseline_pct,
                followup_pct=followup_pct,
                delta_pp=delta_pp,
            )
        )

    finding_rows = (
        db.execute(
            select(Finding, Analysis, Submission)
            .join(Analysis, Analysis.id == Finding.analysis_id)
            .join(Submission, Submission.id == Analysis.submission_id)
            .where(Submission.student_id == student.id)
            .order_by(Finding.status, Finding.id)
        ).all()
        if sub_ids
        else []
    )
    findings = [
        StudentFindingSummary(
            id=f.id,
            assessment_id=sub.assessment_id,
            assessment_title=assessment_map.get(sub.assessment_id).title
            if assessment_map.get(sub.assessment_id)
            else "Evaluación",
            concept_id=f.concept_id,
            concept_name=concepts[f.concept_id].name if f.concept_id in concepts else f.concept_id,
            finding_type=f.finding_type,
            observed_issue=f.observed_issue,
            step=f.step,
            status=f.status,
        )
        for f, _, sub in finding_rows
    ]

    group_rows = db.execute(
        select(Group, Assessment)
        .join(GroupMember, GroupMember.group_id == Group.id)
        .join(Assessment, Assessment.id == Group.assessment_id)
        .where(GroupMember.student_id == student.id)
        .order_by(Assessment.created_at.desc(), Group.skill_id)
    ).all()
    groups = [
        StudentGroupSummary(
            group_id=group.id,
            assessment_id=group.assessment_id,
            assessment_title=exam.title,
            skill_id=group.skill_id,
            skill_name=concepts[group.skill_id].name if group.skill_id in concepts else group.skill_id,
            label=group.label,
            status=group.status,
        )
        for group, exam in group_rows
    ]

    interventions: list[StudentInterventionSummary] = []
    rec_rows = db.execute(
        select(Intervention, Recommendation)
        .join(Recommendation, Recommendation.id == Intervention.recommendation_id)
        .order_by(Intervention.date_applied.desc(), Intervention.id)
    ).all()
    for interv, rec in rec_rows:
        if student.id in (interv.participant_ids or []):
            interventions.append(
                StudentInterventionSummary(
                    id=interv.id,
                    date_applied=interv.date_applied,
                    title=rec.title,
                    notes=interv.notes,
                )
            )

    avg_pct = round(sum(pcts) / len(pcts), 1) if pcts else None
    return StudentOverview(
        student=StudentView.model_validate(student),
        assessments_total=len(assessments),
        completed_submissions=completed_count,
        average_pct=avg_pct,
        submissions=sub_summaries,
        skills=skills,
        findings=findings,
        groups=groups,
        interventions=interventions,
    )


@router.get("/students/{student_id}/overview", response_model=StudentOverview)
def student_overview(student_id: str, db: DB):
    student = get_or_404(db, Student, student_id)
    return build_student_overview(db, student)


@router.get("/classes/{class_id}/groups", response_model=list[CourseGroupView])
def class_groups(class_id: str, db: DB):
    get_or_404(db, Course, class_id)
    rows = db.execute(
        select(Group, Assessment, Concept)
        .join(Assessment, Assessment.id == Group.assessment_id)
        .join(Concept, Concept.id == Group.skill_id)
        .where(Assessment.class_id == class_id)
        .order_by(Assessment.created_at.desc(), Group.skill_id)
    ).all()
    if not rows:
        return []

    course_students = {
        item.id: item
        for item in db.scalars(select(Student).where(Student.class_id == class_id)).all()
    }
    evidence_cache = {}
    intervention_counts = dict(
        db.execute(
            select(Recommendation.group_id, func.count(Intervention.id))
            .join(Intervention, Intervention.recommendation_id == Recommendation.id)
            .group_by(Recommendation.group_id)
        ).all()
    )

    result: list[CourseGroupView] = []
    for group, exam, concept in rows:
        member_ids = group_members(db, group.id)
        if len(member_ids) < 2 and group.status != "rejected":
            continue
        if exam.id not in evidence_cache:
            evidence_cache[exam.id] = findings_by_concept(db, exam.id)
        evidence = evidence_cache[exam.id][group.skill_id]
        members = [
            CourseGroupMember(
                id=sid,
                display_name=course_students[sid].display_name if sid in course_students else sid,
                active=course_students[sid].active if sid in course_students else True,
            )
            for sid in member_ids
        ]
        member_set = set(member_ids)
        result.append(
            CourseGroupView(
                id=group.id,
                assessment_id=exam.id,
                assessment_title=exam.title,
                skill_id=group.skill_id,
                skill_name=concept.name,
                label=group.label,
                status=group.status,
                evidence_count=sum(row[2].student_id in member_set for row in evidence),
                interventions_count=int(intervention_counts.get(group.id, 0)),
                members=members,
            )
        )
    return result
