import logging
import re

import httpx
from collections import defaultdict
from dataclasses import asdict

from sqlalchemy import delete, select

from . import provider
from .grading import MATH_ERRORS, Grade, lines, normalize_math_notation, polynomial
from .models import Analysis, Assessment, Concept, ConceptRelation, Finding, Question
from .schemas import FindingProposal


logger = logging.getLogger(__name__)
FRACTION_SUM = re.compile(r"^(\d+)/(\d+)\+(\d+)/(\d+)=(\d+)/(\d+)$")
PERFECT_SQUARE_SKILL = "trinomio_cuadrado_perfecto"
POWERS_SKILL = "propiedades_potencias"
THEORETICAL_SKILL = "comprension_teorica"
CONJUGATE_PRODUCT = re.compile(r"\(x[+-]\d+(?:\.\d+)?\)\*?\(x[+-]\d+(?:\.\d+)?\)")
FINDING_ERROR_CATEGORIES = {"resultado_no_equivalente", "procedimiento_incompleto"}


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


def perfect_square_finding(question, text, error_category):
    if question.skill not in {"general", PERFECT_SQUARE_SKILL}:
        return None
    if question.skill == "general" and not re.search(r"\bfactori[zs]|trinomio cuadrado perfecto", question.statement, re.I):
        return None
    try:
        target = polynomial(question.rubric.get("problem", ""))
        expected = polynomial(question.expected_answer)
    except MATH_ERRORS:
        return None
    middle_term = target.nth(1)
    if target.degree() != 2 or not middle_term or target != expected or middle_term**2 != 4 * target.nth(2) * target.nth(0):
        return None

    step = lines(text)[-1]
    confidence = 0.65
    if error_category == "procedimiento_incompleto":
        issue = ("La respuesta final coincide con la esperada. La rúbrica dejó pasos del procedimiento sin comprobar. "
                 "Pide que explique cómo reconoció el término central y cómo obtuvo los factores.")
    else:
        issue = ("La respuesta final no reproduce el trinomio al desarrollarla. "
                 "Conviene comprobar los factores expandiendo el producto y comparando sus términos con el original.")
        if CONJUGATE_PRODUCT.fullmatch(normalize_math_notation(step)):
            try:
                submitted = polynomial(step)
            except MATH_ERRORS:
                submitted = None
            if submitted is not None and submitted.degree() == 2 and submitted.nth(1) == 0:
                expansion = str(submitted.as_expr()).replace("**", "^")
                issue = (f"Los factores escritos son conjugados. Su producto es {expansion} y elimina "
                         f"el término central {middle_term}x del trinomio. Conviene practicar la diferencia "
                         "entre el cuadrado de un binomio y un producto de conjugados.")
                confidence = 0.95
    return FindingProposal(question_id=question.id, concept_id=PERFECT_SQUARE_SKILL, step=step,
                           observed_issue=issue, confidence=confidence, finding_type="expected_skill_gap")


def powers_finding(question, text, error_category):
    if question.skill not in {"general", POWERS_SKILL}:
        return None
    context = " ".join([
        question.statement or "",
        str(question.rubric.get("problem", "")),
        question.expected_answer or "",
        *question.rubric.get("steps", []),
        text or "",
    ])
    if not re.search(r"(\^|[²³⁴⁵⁶⁷⁸⁹]|potencia|exponente)", context, re.I):
        return None

    student_lines = lines(text)
    if not student_lines:
        return None
    joined = "\n".join(student_lines)
    evidence_step = student_lines[-1]

    if re.search(r"\^\s*\(\s*\d+\s*[·*×]\s*\d+\s*\)|2\s*\^\s*12|2¹²", joined):
        issue = ("Al multiplicar potencias de igual base (por ejemplo 2³ · 2⁴), se multiplicaron los exponentes "
                 "en lugar de sumarlos (2³⁺⁴ = 2⁷). Conviene repasar las leyes de exponentes y comprobar cada paso.")
        confidence = 0.9
    elif re.search(r"\+\s*6\b", joined) and re.search(r"3\s*(?:\^\s*2|²)", context):
        issue = ("Se calculó una potencia como multiplicación directa (por ejemplo 3² = 6 en lugar de 3 × 3 = 9), "
                 "alterando el resultado final. Conviene reforzar el significado de base y exponente junto con la jerarquía de operaciones.")
        confidence = 0.88
    elif error_category == "procedimiento_incompleto":
        issue = ("La respuesta final coincide o es parcial, pero faltan pasos intermedios de leyes de exponentes o "
                 "jerarquía de operaciones para justificar cómo se simplificó la expresión.")
        confidence = 0.8
    else:
        issue = ("El procedimiento o resultado no aplica correctamente las propiedades de las potencias o el orden "
                 "de las operaciones (paréntesis, exponentes, divisiones y sumas).")
        confidence = 0.85

    return FindingProposal(
        question_id=question.id, concept_id=POWERS_SKILL, step=evidence_step,
        observed_issue=issue, confidence=confidence, finding_type="expected_skill_gap",
    )


def theoretical_finding(question, text, error_category, assessment=None):
    if question.question_type != "theoretical":
        return None
    student_lines = lines(text)
    if not student_lines:
        return None
    topic_label = (assessment.topic if assessment and assessment.topic else "").strip() or question.statement[:80]
    concept_id = question.skill if question.skill != "general" else THEORETICAL_SKILL
    if error_category == "procedimiento_incompleto":
        issue = (f"La respuesta sobre «{topic_label}» está incompleta frente a los conceptos clave esperados. "
                 "Conviene reforzar la explicación completa del tema y sus ideas principales.")
    else:
        issue = (f"Deficiencia conceptual detectada en «{topic_label}»: la respuesta escrita no coincide con los "
                 "elementos esperados en la rúbrica. Conviene repasar la definición y fundamentos del tema.")
    return FindingProposal(
        question_id=question.id, concept_id=concept_id, step=" ".join(student_lines)[:500],
        observed_issue=issue, confidence=0.85, finding_type="expected_skill_gap",
    )


def _local_rule_proposals(observations, targets, catalog, assessments_by_id=None):
    proposals = []
    assessments_by_id = assessments_by_id or {}
    for question, text, result in observations:
        if question.question_type == "theoretical":
            t_finding = theoretical_finding(
                question, text, result.error_category, assessments_by_id.get(question.assessment_id)
            )
            if t_finding is not None and t_finding.concept_id in catalog[question.skill]:
                proposals.append(t_finding)
                continue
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


def extra_candidates(settings, session, observations, *, local_only=False):
    observations = [(q, text, result) for q, text, result in observations
                    if not result.review_required and result.error_category in FINDING_ERROR_CATEGORIES and lines(text)]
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

    assessment_ids = {q.assessment_id for q, _, _ in observations}
    assessments_by_id = {a.id: a for a in session.scalars(select(Assessment).where(Assessment.id.in_(assessment_ids)))} if assessment_ids else {}

    proposals = []
    remaining = []
    for question, text, result in observations:
        finding = perfect_square_finding(question, text, result.error_category)
        if finding is None:
            finding = powers_finding(question, text, result.error_category)
        if finding is None and question.skill == "general" and result.error_category == "resultado_no_equivalente":
            finding = general_math_fallback(question, text)
        if finding is not None and finding.concept_id in catalog[question.skill]:
            proposals.append(finding)
        else:
            remaining.append((question, text, result))
    use_local_only = local_only or (settings.demo_mock_ai and (settings.app_env == "test" or not settings.has_text_ai))
    if use_local_only:
        proposals.extend(_local_rule_proposals(remaining, targets, catalog, assessments_by_id))
    else:
        payload = []
        for question, text, result in remaining:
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
                proposals.extend(provider.hypothesize(settings, payload).findings)
            except (httpx.HTTPError, ValueError, RuntimeError) as exc:
                logger.warning("Cola de IA no disponible; usando reglas locales (%s)", type(exc).__name__)
                proposals.extend(_local_rule_proposals(remaining, targets, catalog))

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
    return {question_id: list(items.values()) for question_id, items in validated.items()}


def replace_findings(session, analysis: Analysis, question: Question, result: Grade, additional: list[dict]):
    session.execute(delete(Finding).where(Finding.analysis_id == analysis.id))
    if result.review_required:
        return
    expected = [item for item in additional if item["finding_type"] == "expected_skill_gap"]
    if result.error_category in FINDING_ERROR_CATEGORIES and not expected:
        concept = session.get(Concept, question.skill)
        observed_steps = lines(analysis.corrected_text or analysis.recognized_text)
        if concept and observed_steps:
            if result.error_category == "procedimiento_incompleto":
                issue = "El resultado coincide con la solución. Hay pasos de la rúbrica que quedaron sin comprobar."
            else:
                issue = "El resultado no coincide con la solución esperada. La causa específica queda por confirmar."
            expected = [{
                "finding_type": "expected_skill_gap", "concept_id": question.skill,
                "step": observed_steps[-1],
                "observed_issue": issue,
                "relationship": None, "confidence": None,
                "verification_activity": concept.activity,
            }]
    session.add_all(Finding(analysis_id=analysis.id, **item) for item in [*expected, *[
        item for item in additional if item["finding_type"] != "expected_skill_gap"
    ]])
