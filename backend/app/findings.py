import logging
import re

import httpx
from collections import defaultdict
from dataclasses import asdict

from sqlalchemy import delete, select

from . import provider
from .grading import Grade, lines
from .models import Analysis, Concept, ConceptRelation, Finding, Question
from .schemas import FindingProposal


logger = logging.getLogger(__name__)
FRACTION_SUM = re.compile(r"^(\d+)/(\d+)\+(\d+)/(\d+)=(\d+)/(\d+)$")


def general_math_fallback(question, text):
    problem = str(question.rubric.get("problem", ""))
    match = re.fullmatch(r"\s*(-?\d+)\s*\+\s*(-?\d+)\s*", problem)
    steps = lines(text)
    if not match or not steps:
        return None
    expected = int(match[1]) + int(match[2])
    try:
        configured_answer = int(question.expected_answer.strip())
        submitted_answer = int(steps[-1].strip())
    except ValueError:
        return None
    if configured_answer != expected or submitted_answer == expected:
        return None
    return FindingProposal(
        question_id=question.id, concept_id="suma_numeros_naturales", step=steps[-1],
        observed_issue=(f"Regla contextual: en {match[1]} + {match[2]} el resultado es {expected}, pero la respuesta "
                        f"transcrita es {submitted_answer}. Conviene reforzar la suma de números naturales; el "
                        "resultado por sí solo no permite afirmar cuál fue el paso mental que falló."),
        confidence=0.8, finding_type="expected_skill_gap",
    )


def _local_rule_proposals(observations, targets, catalog):
    proposals = []
    for question, text, result in observations:
        allowed = catalog[question.skill]
        target = targets.get(question.skill)
        if target and question.skill != "general":
            steps = lines(text)
            proposals.append(FindingProposal(
                question_id=question.id, concept_id=question.skill, step=steps[-1],
                observed_issue=(f"{'El resultado no coincide con la respuesta esperada.' if result.error_category == 'resultado_no_equivalente' else 'El procedimiento no demuestra todos los pasos de la rúbrica.'} "
                                f"Revisa la estrategia aplicada en esta habilidad ({target.name})."),
                confidence=0.65, finding_type="expected_skill_gap",
            ))
        elif question.skill == "general":
            fallback = general_math_fallback(question, text)
            if fallback:
                proposals.append(fallback)
        for step in lines(text):
            match = FRACTION_SUM.fullmatch(step.replace(" ", ""))
            if not match or "fracciones_equivalentes" not in allowed:
                continue
            a, b, c, d, numerator, denominator = map(int, match.groups())
            if b and d and numerator == a + c and denominator == b + d:
                proposals.append(FindingProposal(question_id=question.id, concept_id="fracciones_equivalentes",
                                                 step=step, observed_issue="El paso suma los denominadores.",
                                                 confidence=0.8,
                                                 finding_type="additional_prerequisite_gap"))
    return proposals


def extra_candidates(settings, session, observations):
    observations = [(q, text, result) for q, text, result in observations
                    if not result.review_required and result.error_category and lines(text)]
    target_ids = {q.skill for q, _, _ in observations}
    if not target_ids:
        return {}
    catalog = defaultdict(dict)
    targets = {concept.id: concept for concept in session.scalars(
        select(Concept).where(Concept.id.in_(target_ids))
    )}
    for question, _, _ in observations:
        concept = targets.get(question.skill)
        if concept:
            catalog[question.skill][concept.id] = ("evaluada", concept)
    rows = session.execute(select(ConceptRelation, Concept).join(
        Concept, Concept.id == ConceptRelation.prerequisite_id,
    ).where(ConceptRelation.target_id.in_(target_ids)))
    for relation, concept in rows:
        catalog[relation.target_id][concept.id] = (relation.relation_type, concept)

    all_concepts = session.scalars(select(Concept)).all()
    for question, _, _ in observations:
        if question.skill == "general":
            for concept in all_concepts:
                if concept.id != "general":
                    catalog[question.skill].setdefault(concept.id, ("catalog_candidate", concept))

    proposals = []
    use_local_only = settings.demo_mock_ai and (settings.app_env == "test" or not settings.has_text_ai)
    if use_local_only:
        proposals = _local_rule_proposals(observations, targets, catalog)
    else:
        payload = []
        for question, text, result in observations:
            allowed = catalog[question.skill]
            payload.append({
                "question_id": str(question.id), "question": question.statement,
                "expected_answer": question.expected_answer, "target_skill": question.skill,
                "rubric": question.rubric, "steps": lines(text),
                "checks": asdict(result) | {
                    "criteria_results": [item.model_dump() for item in result.criteria_results]},
                "allowed_concepts": [
                    {"concept_id": concept.id, "name": concept.name, "description": concept.description,
                     "role": "evaluated_skill" if concept.id == question.skill else
                     "target_candidate" if relation == "catalog_candidate" and question.skill == "general" else
                     "prerequisite",
                     "relationship": relation, "observable_errors": concept.observable_errors}
                    for relation, concept in allowed.values()
                ],
            })
        if payload:
            try:
                proposals = provider.hypothesize(settings, payload).findings
            except (httpx.HTTPError, ValueError, RuntimeError) as exc:
                logger.warning("Cola de IA no disponible; usando reglas locales (%s)", type(exc).__name__)
                proposals = _local_rule_proposals(observations, targets, catalog)

    validated = defaultdict(dict)
    evidence = {q.id: (q.skill, lines(text)) for q, text, _ in observations}
    for proposal in proposals:
        if proposal.question_id not in evidence:
            continue
        skill, steps = evidence[proposal.question_id]
        if proposal.step not in steps or proposal.concept_id not in catalog[skill]:
            continue
        relation, concept = catalog[skill][proposal.concept_id]
        if proposal.concept_id == skill:
            finding_type = "expected_skill_gap"
        elif relation == "catalog_candidate" and skill == "general":
            finding_type = proposal.finding_type or "additional_prerequisite_gap"
        else:
            finding_type = "additional_prerequisite_gap"
        if proposal.finding_type is not None and proposal.finding_type != finding_type:
            continue
        validated[proposal.question_id][(proposal.concept_id, proposal.step)] = {
            "finding_type": finding_type, "concept_id": concept.id,
            "step": proposal.step, "observed_issue": proposal.observed_issue,
            "relationship": None if finding_type == "expected_skill_gap" or relation == "catalog_candidate" else relation,
            "confidence": proposal.confidence,
            "verification_activity": concept.activity,
        }
    for question, text, _ in observations:
        if question.skill == "general" and not validated[question.id]:
            fallback = general_math_fallback(question, text)
            if fallback and fallback.concept_id in catalog[question.skill]:
                _, concept = catalog[question.skill][fallback.concept_id]
                validated[question.id][(concept.id, fallback.step)] = {
                    "finding_type": "expected_skill_gap", "concept_id": concept.id,
                    "step": fallback.step, "observed_issue": fallback.observed_issue,
                    "relationship": None, "confidence": fallback.confidence,
                    "verification_activity": concept.activity,
                }
    return {question_id: list(items.values()) for question_id, items in validated.items()}


def replace_findings(session, analysis: Analysis, question: Question, result: Grade, additional: list[dict]):
    session.execute(delete(Finding).where(Finding.analysis_id == analysis.id))
    if result.review_required:
        return
    expected = [item for item in additional if item["finding_type"] == "expected_skill_gap"]
    if (question.skill != "general" and
            result.error_category in {"resultado_no_equivalente", "procedimiento_incompleto"} and not expected):
        concept = session.get(Concept, question.skill)
        observed_steps = lines(analysis.corrected_text or analysis.recognized_text)
        if concept and observed_steps:
            expected = [{
                "finding_type": "expected_skill_gap", "concept_id": question.skill,
                "step": observed_steps[-1],
                "observed_issue": ("La respuesta no coincide con la solución esperada. "
                                   "El análisis no pudo identificar una causa más específica."),
                "relationship": None, "confidence": None,
                "verification_activity": concept.activity,
            }]
    session.add_all(Finding(analysis_id=analysis.id, **item) for item in [*expected, *[
        item for item in additional if item["finding_type"] != "expected_skill_gap"
    ]])
