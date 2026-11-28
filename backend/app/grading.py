import ast
import re
from dataclasses import dataclass

from sympy import Poly, Rational, Symbol
from sympy.polys.polyerrors import PolynomialError

from .models import Question
from .schemas import Criterion, CriterionResult, Rubric


ENGINE_VERSION = "1.0.0"
X = Symbol("x")
TOKENS = re.compile(r"\d+(?:\.\d+)?|[a-zA-Z]|\*\*|[()+*/^-]")
TRANSLATION = str.maketrans({"−": "-", "–": "-", "×": "*", "·": "*", "÷": "/", "²": "^2", "³": "^3"})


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
        and (node.right.value <= 1 or isinstance(node.left, (ast.Name, ast.Constant)))
    ):
        return left ** node.right.value
    raise ValueError("Operación no compatible.")


def polynomial(text: str):
    compact = re.sub(r"\s+", "", text.translate(TRANSLATION)).lower()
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


def canonical(line: str):
    parts = line.split("=")
    if len(parts) == 1:
        return "expression", polynomial(parts[0])
    if len(parts) == 2:
        left, right = map(polynomial, parts)
        difference = left - right
        if difference.degree() == 1:
            return "linear", difference.monic()
        if left.is_ground and right.is_ground and difference.is_zero:
            return "expression", right
    raise ValueError("Igualdad no compatible.")


def equivalent(candidate: str, reference: str) -> bool | None:
    try:
        actual_kind, actual = canonical(candidate)
        target_kind, target = canonical(reference)
    except (ValueError, SyntaxError, TypeError, PolynomialError, RecursionError):
        return None
    if actual_kind != target_kind:
        return None
    return actual == target


def final_match(question: Question, final: str) -> bool | None:
    reference = question.expected_answer
    if question.question_type == "numeric" and "=" in final:
        return equivalent(final.rsplit("=", 1)[1], reference)
    if question.question_type == "modeling":
        try:
            actual = tuple(map(polynomial, final.split("=")))
            expected = tuple(map(polynomial, reference.split("=")))
        except (ValueError, SyntaxError, TypeError, PolynomialError, RecursionError):
            return None
        if len(actual) != 2 or len(expected) != 2:
            return None
        return actual == expected or actual == expected[::-1]
    return equivalent(final, reference)


def lines(text: str) -> list[str]:
    return [step.strip() for step in re.split(r"[\n;]", text) if step.strip()]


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


def grade(question: Question, text: str, *, ambiguous: bool = False) -> Grade:
    steps = lines(text)
    if ambiguous:
        return Grade(None, True, "La transcripción requiere confirmación docente.", None, [])
    if not steps:
        return Grade(0, False, "Respuesta en blanco confirmada.", "respuesta_en_blanco", [])

    rubric = Rubric.model_validate(question.rubric)
    final = steps[-1]
    matches = final_match(question, final)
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
        if reference_procedure_has_conflict(steps, question.expected_answer):
            return Grade(None, True, "El resultado coincide, pero el procedimiento contiene un paso incompatible.",
                         None, criteria)
        if rubric.partial_credit and any(item.status == "not_verified" for item in criteria):
            return Grade(None, True, "El resultado coincide. El docente debe comprobar los criterios del procedimiento.",
                         None, criteria)
        return Grade(question.max_score, False, final, None, criteria)
    if matches is None:
        return Grade(None, True, "El motor requiere revisión para esta forma de respuesta.", None, criteria)

    score = 0.0
    if rubric.partial_credit:
        score = min(round(sum(item.points or 0 for item in criteria), 4), question.max_score)
    return Grade(score, False, final, "resultado_no_equivalente", criteria)


def reference_procedure_has_conflict(steps: list[str], answer: str) -> bool:
    for step in steps:
        if step != steps[-1] and equivalent(step, answer) is False:
            return True
        if step.count("=") == 1:
            left, right = step.split("=")
            try:
                first, second = map(polynomial, (left, right))
            except (ValueError, SyntaxError, TypeError, PolynomialError, RecursionError):
                continue
            if first.is_ground and second.is_ground and first != second:
                return True
    return False
