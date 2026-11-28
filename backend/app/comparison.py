from collections import defaultdict
from uuid import UUID

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from .assessments import DB, get_or_404, questions_for
from .diagnosis import group_members
from .models import Analysis, Assessment, Group, Student, Submission
from .schemas import Comparison, GroupProgress, SkillProgress, StudentProgress


router = APIRouter(tags=["comparativa"])


def measured_results(db, assessment_id, questions):
    expected = defaultdict(set)
    for question in questions:
        expected[question.skill].add(question.id)
    rows = db.execute(select(Submission.student_id, Analysis).join(Analysis, Analysis.submission_id == Submission.id)
                      .where(Submission.assessment_id == assessment_id, Analysis.review_required.is_(False),
                             Analysis.score.is_not(None)))
    by_student_skill = defaultdict(list)
    for student, analysis in rows:
        by_student_skill[(student, analysis.skill)].append(analysis)
    return {(student, skill): sum(item.score for item in analyses) / sum(item.max_score for item in analyses)
            for (student, skill), analyses in by_student_skill.items()
            if {item.question_id for item in analyses} == expected[skill]}


def summarize(pairs, members=None):
    metrics = []
    for skill, entries in sorted(pairs.items()):
        eligible = [scores for student, scores in entries.items() if members is None or student in members]
        if not eligible:
            continue
        before = sum(p[0] for p in eligible) / len(eligible) * 100
        after = sum(p[1] for p in eligible) / len(eligible) * 100
        metrics.append(SkillProgress(skill=skill, baseline_pct=round(before, 2), followup_pct=round(after, 2),
                                     delta_pp=round(after - before, 2), matched_students=len(eligible)))
    return metrics


def compare(db, baseline_id, followup_id):
    baseline = get_or_404(db, Assessment, baseline_id)
    followup = get_or_404(db, Assessment, followup_id)
    if followup.baseline_assessment_id != baseline.id or baseline.class_id != followup.class_id:
        raise HTTPException(422, "La reevaluación debe estar enlazada a la inicial en el mismo curso.")
    initial = questions_for(db, baseline_id)
    later = questions_for(db, followup_id)
    initial_skills = {item.skill for item in initial}
    later_skills = {item.skill for item in later}
    shared = initial_skills & later_skills if baseline.level.casefold() == followup.level.casefold() else set()
    if not shared:
        comparability = "not_comparable"
    elif initial_skills == later_skills:
        comparability = "equivalent_skills"
    else:
        comparability = "partially_comparable"

    before, after = measured_results(db, baseline_id, initial), measured_results(db, followup_id, later)
    pairs = defaultdict(dict)
    for (student, skill), score in before.items():
        if skill in shared and (student, skill) in after:
            pairs[skill][student] = (score, after[(student, skill)])
    students = sorted({student for results in pairs.values() for student in results})
    groups = db.scalars(select(Group).where(Group.assessment_id == baseline_id, Group.status == "approved")
                        .order_by(Group.skill_id)).all()
    return Comparison(
        baseline_assessment_id=baseline_id, followup_assessment_id=followup_id, comparability=comparability,
        baseline_only_skills=sorted(initial_skills - later_skills), followup_only_skills=sorted(later_skills - initial_skills),
        skills_without_paired_results=sorted(shared - pairs.keys()), skills=summarize(pairs),
        students=[StudentProgress(student_id=student, skills=summarize(pairs, {student})) for student in students],
        groups=[GroupProgress(group_id=group.id, skill=group.skill_id,
                              skills=summarize(pairs, set(group_members(db, group.id)))) for group in groups],
        note="Comparación descriptiva por habilidad y nivel con evidencia completa en ambas evaluaciones.",
    )


@router.get("/assessments/{id}/comparison", response_model=Comparison)
def assessment_comparison(id: UUID, followup: UUID, db: DB):
    return compare(db, id, followup)


@router.get("/students/{id}/progress", response_model=StudentProgress)
def student_progress(id: str, baseline: UUID, followup: UUID, db: DB):
    student = get_or_404(db, Student, id)
    if get_or_404(db, Assessment, baseline).class_id != student.class_id:
        raise HTTPException(422, "El estudiante no pertenece al curso de la evaluación inicial.")
    comparison = compare(db, baseline, followup)
    return next((result for result in comparison.students if result.student_id == id),
                StudentProgress(student_id=id, skills=[]))
