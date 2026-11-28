import re
from collections import defaultdict
from dataclasses import asdict

from sqlalchemy import delete, select

from . import provider
from .grading import Grade, lines
from .models import Analysis, Concept, ConceptRelation, Finding, Question
from .schemas import FindingProposal


FRACTION_SUM = re.compile(r"^(\d+)/(\d+)\+(\d+)/(\d+)=(\d+)/(\d+)$")


def extra_candidates(settings, session, observations):
    observations = [(q, text, result) for q, text, result in observations
                    if not result.review_required and result.error_category and lines(text)]
    target_ids = {q.skill for q, _, _ in observations}
    if not target_ids:
        return {}
    catalog = defaultdict(dict)
    rows = session.execute(select(ConceptRelation, Concept).join(
        Concept, Concept.id == ConceptRelation.prerequisite_id,
    ).where(ConceptRelation.target_id.in_(target_ids)))
    for relation, concept in rows:
        catalog[relation.target_id][concept.id] = (relation.relation_type, concept)

    payload = []
    proposals = []
    for question, text, result in observations:
        allowed = catalog[question.skill]
        if not allowed:
            continue
        if settings.demo_mock_ai:
            for step in lines(text):
                match = FRACTION_SUM.fullmatch(step.replace(" ", ""))
                if not match or "fracciones_equivalentes" not in allowed:
                    continue
                a, b, c, d, numerator, denominator = map(int, match.groups())
                if b and d and numerator == a + c and denominator == b + d:
                    proposals.append(FindingProposal(question_id=question.id, concept_id="fracciones_equivalentes",
                                                     step=step, observed_issue="El paso suma los denominadores.",
                                                     confidence=0.8))
        else:
            payload.append({"question_id": str(question.id), "question": question.statement,
                            "target_skill": question.skill, "rubric": question.rubric,
                            "steps": lines(text), "checks": [asdict(result) | {
                                "criteria_results": [item.model_dump() for item in result.criteria_results]}],
                            "allowed_concepts": [
                                {"concept_id": concept.id, "relationship": relation,
                                 "observable_errors": concept.observable_errors}
                                for relation, concept in allowed.values()
                            ]})
    if payload:
        proposals = provider.hypothesize(settings, payload).findings

    validated = defaultdict(dict)
    evidence = {q.id: (q.skill, lines(text)) for q, text, _ in observations}
    for proposal in proposals:
        if proposal.question_id not in evidence:
            continue
        skill, steps = evidence[proposal.question_id]
        if proposal.step not in steps or proposal.concept_id not in catalog[skill]:
            continue
        relation, concept = catalog[skill][proposal.concept_id]
        validated[proposal.question_id][(proposal.concept_id, proposal.step)] = {
            "finding_type": "additional_prerequisite_gap", "concept_id": concept.id,
            "step": proposal.step, "observed_issue": proposal.observed_issue,
            "relationship": relation, "confidence": proposal.confidence,
            "verification_activity": concept.activity,
        }
    return {question_id: list(items.values()) for question_id, items in validated.items()}


def replace_findings(session, analysis: Analysis, question: Question, result: Grade, additional: list[dict]):
    session.execute(delete(Finding).where(Finding.analysis_id == analysis.id))
    if result.review_required:
        return
    if result.error_category == "resultado_no_equivalente":
        concept = session.get(Concept, question.skill)
        session.add(Finding(analysis_id=analysis.id, finding_type="expected_skill_gap", concept_id=question.skill,
                            step=result.evidence, observed_issue="El resultado difiere de la respuesta esperada.",
                            confidence=None, verification_activity=concept.activity))
    session.add_all(Finding(analysis_id=analysis.id, **item) for item in additional)
