import re


_CONTINUATION_EQUALS = re.compile(r"^\s*(?:[=＝≡二]\s*)+|(?:\s*[=＝≡二])+\s*$")


def strip_continuation_equals(line: str) -> str:
    """Quita los iguales en los extremos de una línea y conserva los internos."""
    return _CONTINUATION_EQUALS.sub("", line).strip()


def clean_procedure_steps(steps: list[str]) -> list[str]:
    return [clean for step in steps if (clean := strip_continuation_equals(step))]
