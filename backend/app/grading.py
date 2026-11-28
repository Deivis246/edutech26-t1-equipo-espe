import ast
import re
from dataclasses import dataclass

from sympy import Poly, Rational, Symbol
from sympy.polys.polyerrors import PolynomialError

from .models import Question
from .schemas import Criterion, CriterionResult, Rubric


ENGINE_VERSION = "1.5.2"
X = Symbol("x")
TOKENS = re.compile(r"\d+(?:\.\d+)?|[a-zA-Z]|\*\*|[()+*/^-]")
TRANSLATION = str.maketrans({"−": "-", "–": "-", "×": "*", "·": "*", "÷": "/", "⁰": "^0", "¹": "^1", "²": "^2", "³": "^3", "⁴": "^4", "⁵": "^5", "⁶": "^6", "⁷": "^7", "⁸": "^8", "⁹": "^9", "（": "(", "）": ")", "ｘ": "x", "Ｘ": "x", "＋": "+", "－": "-", "＊": "*"})
MATH_ERRORS = (ValueError, SyntaxError, TypeError, PolynomialError, RecursionError)
FINAL_LABEL = re.compile(r"^(?:respuesta(?:\s+final)?|resultado|rpta\.?)\s*[:：=]\s*", re.IGNORECASE)
UNREADABLE_FINAL = "No se pudo interpretar la respuesta final. Revisa los símbolos o asigna un puntaje manual."


def term(node: ast.expr):
    if isinstance(node, ast.Constant) and type(node.value) in (int, float):
        return Rational(str(node.value))
    if isinstance(node, ast.Name) and node.id == "x":
        return X
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
        value = term(node.operand)
        return -value if isinstance(node.op, ast.USub) else value
    if not isinstance(node, ast.BinOp):
        raise ValueError("Expresión no compatible.")
    left, right = term(node.left), term(node.right)
    if isinstance(node.op, ast.Add):
        return left + right
    if isinstance(node.op, ast.Sub):
        return left - right
    if isinstance(node.op, ast.Mult):
        return left * right
    if isinstance(node.op, ast.Div) and right.is_Rational and right != 0:
        return left / right
    if (
        isinstance(node.op, ast.Pow)
        and isinstance(node.right, ast.Constant)
        and type(node.right.value) is int
        and 0 <= node.right.value <= 6
        and (
            node.right.value <= 1
            or isinstance(node.left, (ast.Name, ast.Constant))
            or (
                not left.is_number
                and not any(
                    isinstance(child, ast.BinOp) and isinstance(child.op, ast.Pow)
                    and not isinstance(child.left, ast.Name)
                    for child in ast.walk(node.left)
                )
            )
        )
    ):
        return left ** node.right.value
    raise ValueError("Operación no compatible.")


def polynomial(text: str):
    compact = normalize_math_notation(text)
    tokens = TOKENS.findall(compact)
    if not tokens or len(tokens) > 36 or "".join(tokens) != compact:
        raise ValueError("Expresión no compatible.")
    prepared = []
    for token in tokens:
        if len(token) > 10:
            raise ValueError("Número fuera del alcance del comprobador.")
        previous = prepared[-1] if prepared else ""
        left_factor = previous == ")" or previous == "x" or previous[:1].isdigit()
        if left_factor and (token in {"x", "("} or previous in {")", "x"} and token[:1].isdigit()):
            prepared.append("*")
        prepared.append("**" if token == "^" else token)
    tree = ast.parse("".join(prepared), mode="eval")
    result = Poly(term(tree.body), X, domain="QQ")
    if result.degree() > 6:
        raise ValueError("Grado fuera del alcance del comprobador.")
    return result


def canonical(line: str, *, allow_false_equality: bool = False):
    parts = line.split("=")
    if len(parts) == 1:
        return "expression", polynomial(parts[0])
    if len(parts) == 2:
        left, right = map(polynomial, parts)
        difference = left - right
        if difference.degree() == 1:
            return "linear", difference.monic()
        if left.is_ground and right.is_ground:
            if difference.is_zero:
                return "expression", right
            if allow_false_equality:
                return "false_equality", difference
    raise ValueError("Igualdad no compatible.")


def equivalent(candidate: str, reference: str) -> bool | None:
    try:
        actual_kind, actual = canonical(candidate)
        target_kind, target = canonical(reference)
    except MATH_ERRORS:
        return None
    if actual_kind != target_kind:
        return None
    return actual == target


def final_match(question: Question, final: str) -> bool | None:
    """Devuelve False para una respuesta incorrecta y None si no se puede comparar."""
    reference = question.expected_answer
    final = FINAL_LABEL.sub("", final)
    if compact_math(final) == compact_math(reference):
        return True
    constant_ending = r"(.+?)[+-]c"
    target = re.fullmatch(constant_ending, "".join(reference.lower().split()))
    if target and question.question_type in {"numeric", "expression", "open_response"}:
        candidate = re.fullmatch(constant_ending, "".join(final.lower().split()))
        try:
            derivative = polynomial(target[1]).diff()
            if candidate is None:
                polynomial(final)
                return False
            return polynomial(candidate[1]).diff() == derivative
        except MATH_ERRORS:
            return None
    if question.question_type == "numeric" and "=" in final:
        final = final.rsplit("=", 1)[1]
    if question.question_type == "modeling":
        try:
            actual = tuple(map(polynomial, final.split("=")))
            expected = tuple(map(polynomial, reference.split("=")))
        except MATH_ERRORS:
            return None
        if len(actual) != 2 or len(expected) != 2:
            return False if len(expected) == 2 and len(actual) == 1 else None
        return actual == expected or actual == expected[::-1]
    try:
        target_kind, target = canonical(reference)
        actual_kind, actual = canonical(final, allow_false_equality=True)
    except MATH_ERRORS:
        return None
    if question.question_type == "equation" and target_kind == "linear" and actual_kind == "expression" and actual.is_ground:
        return target.eval(actual.nth(0)) == 0
    return actual_kind == target_kind and actual == target


def lines(text: str) -> list[str]:
    return [step.strip() for step in re.split(r"[\n;]", text) if step.strip()]


def grading_lines(text: str, problem: str = "") -> list[str]:
    """Separa la copia del problema, repara exponentes partidos y quita duplicados."""
    repaired = repair_lines(text)
    if not repaired:
        return []
    if problem.strip() and compact_math(repaired[0]) == compact_math(problem):
        repaired.pop(0)

    # Mantiene la última aparición para que la última línea siga siendo la
    # respuesta final, pero una misma operación no pueda sumar puntos dos veces.
    result = []
    seen = set()
    for step in reversed(repaired):
        key = compact_math(step)
        if key and key not in seen:
            seen.add(key)
            result.append(step)
    return list(reversed(result))


def repair_lines(text: str) -> list[str]:
    steps = [line.strip() for line in text.splitlines() if line.strip()] if "\n" in text else lines(text)
    repaired = []
    for index, step in enumerate(steps):
        step = re.sub(r"([x)])\s*([0-6])(?=\s*(?:$|[+\-*/=)]))", r"\1^\2", step,
                      flags=re.IGNORECASE)
        # Algunas detecciones locales separan el exponente en un renglón aparte.
        if re.fullmatch(r"[0-6]", step) and repaired:
            previous = repaired[-1]
            previous_compact = compact_math(previous)
            if index < len(steps) - 1 and previous_compact.endswith("^" + step):
                continue
            if previous.endswith("^"):
                repaired[-1] = previous + step
                continue
            next_is_expression = index + 1 < len(steps) and bool(re.search(r"[a-zA-Z(]", steps[index + 1]))
            if next_is_expression and re.search(r"[)\]x]$", previous) and "^" not in previous:
                repaired[-1] = previous + "^" + step
                continue
        repaired.append(step)
    return repaired


def display_transcription(text: str) -> str:
    """Limpia repeticiones visibles y artefactos, manteniendo la copia inicial del problema."""
    repaired = repair_lines(text)
    if not repaired:
        return ""
    first, rest = repaired[0], []
    seen = {compact_math(first)}
    for step in reversed(repaired[1:]):
        key = compact_math(step)
        if key and key not in seen:
            seen.add(key)
            rest.append(step)
    return "\n".join([first, *reversed(rest)])


def compact_math(text: str) -> str:
    return normalize_math_notation(text)


def normalize_math_notation(text: str) -> str:
    compact = re.sub(r"\s+", "", text.translate(TRANSLATION)).casefold().replace("**", "^")
    # RapidOCR sometimes loses superscript positioning and returns x2 instead of x².
    return re.sub(r"([x)])([0-6])(?=$|[+\-*/=)])", r"\1^\2", compact)


def same_expression(candidate: str, reference: str) -> bool:
    if compact_math(candidate) == compact_math(reference):
        return True
    return equivalent(candidate, reference) is True


def criterion_matches(step: str, criterion: Criterion) -> bool:
    if criterion.match_rule == "equivalent":
        return equivalent(step, criterion.expected_step) is True
    # A procedural checkpoint needs its actual form, e.g. 3/6 + 2/6 rather than the final 5/6.
    return "".join(step.translate(TRANSLATION).split()).casefold() == "".join(
        criterion.expected_step.translate(TRANSLATION).split()
    ).casefold()


@dataclass
class Grade:
    score: float | None
    review_required: bool
    evidence: str
    error_category: str | None
    criteria_results: list[CriterionResult]


def grade(question: Question, text: str, *, ambiguous: bool = False, review_reason: str | None = None) -> Grade:
    if review_reason or ambiguous:
        return Grade(None, True, review_reason or "La lectura contiene símbolos o líneas que necesitan confirmación.", None, [])
    rubric = Rubric.model_validate(question.rubric)
    steps = grading_lines(text, rubric.problem)
    if not steps:
        return Grade(0, False, "Respuesta en blanco confirmada.", "respuesta_en_blanco", [])

    final = steps[-1]
    matches = final_match(question, final)
    if rubric.answer_points is not None:
        return weighted_grade(question, rubric, steps, matches)
    criteria = []
    for criterion in rubric.criteria:
        matched_step = next((step for step in steps if criterion_matches(step, criterion)), None)
        if matched_step:
            criteria.append(CriterionResult(label=criterion.label, status="verified", points=criterion.points,
                                            evidence=matched_step))
        elif matches and not rubric.partial_credit:
            criteria.append(CriterionResult(label=criterion.label, status="covered_by_final_answer",
                                            points=None, evidence=final))
        else:
            criteria.append(CriterionResult(label=criterion.label, status="not_verified", points=None, evidence=None))

    if matches is True:
        if rubric.partial_credit and any(item.status == "not_verified" for item in criteria):
            missing_points = sum(criterion.points for criterion, result in zip(rubric.criteria, criteria)
                                 if result.status == "not_verified")
            score = max(0, round(question.max_score - missing_points, 4))
            return Grade(score, False, "La respuesta final coincide. El procedimiento recibió los puntos de los pasos comprobados.",
                         "procedimiento_incompleto", criteria)
        return Grade(question.max_score, False, final, None, criteria)
    if matches is None:
        return Grade(None, True, UNREADABLE_FINAL, None, criteria)

    score = 0.0
    if rubric.partial_credit:
        score = min(round(sum(item.points or 0 for item in criteria), 4), question.max_score)
    return Grade(score, False, final, "resultado_no_equivalente", criteria)


def weighted_grade(question, rubric, steps, matches):
    def normalize(line):
        return "".join(line.translate(TRANSLATION).casefold().split()).replace(";", ",").replace("**", "^")

    process_points = question.max_score - rubric.answer_points
    available = list(steps[:-1])
    results = []
    count = 0
    references = rubric.steps[:]
    if len(references) > 1 and normalize(references[-1]) == normalize(question.expected_answer):
        references.pop()
    for index, reference in enumerate(references, 1):
        match = next((i for i, line in enumerate(available)
                      if normalize(line) == normalize(reference)), None)
        if match is None:
            match = next((i for i, line in enumerate(available)
                          if same_expression(line, reference)), None)
        evidence = available.pop(match) if match is not None else None
        count += int(evidence is not None)
        results.append(CriterionResult(label=f"Paso {index}", status="verified" if evidence else "not_verified",
                                       points=process_points / len(references) if evidence else 0, evidence=evidence))
    if matches is None and rubric.answer_points:
        return Grade(None, True, UNREADABLE_FINAL, None, results)
    score = rubric.answer_points if matches else 0
    if references:
        score += process_points * count / len(references)
    return Grade(min(question.max_score, round(score, 6)), False, steps[-1],
                 None if score >= question.max_score else "procedimiento_incompleto" if matches else "resultado_no_equivalente", results)
