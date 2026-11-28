"""Transcripción local de entregas numeradas. El docente confirma la notación."""
from collections import defaultdict
from contextlib import closing
from dataclasses import dataclass, replace
from functools import lru_cache
import re
from threading import Lock
import unicodedata

from .schemas import OCRAnswer, OCRResult, QuestionPhotoDraft


_engine_lock = Lock()
_SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹"
_TO_SUPERSCRIPT = str.maketrans("0123456789", _SUPERSCRIPTS)
_TO_DIGIT = str.maketrans(_SUPERSCRIPTS, "0123456789")
_MATH_WIDTH = str.maketrans("（）［］＋－＝ｘＸ", "()[]+-=xX")
_FORMULA = re.compile(rf"[a-zA-Z0-9{_SUPERSCRIPTS}₀-₉\s.,()+\-−–*/×·÷^=√∫±<>≤≥%{{}}\[\]!]+")


def format_formula(text):
    """Quita huecos en fórmulas sin unir números separados ni modificar frases."""
    text = " ".join(text.split())
    math = text.translate(_MATH_WIDTH)
    if (not _FORMULA.fullmatch(math) or re.search(r"[a-zA-Z]{2,}|\d\s+[oy]\s+[a-zA-Z]\s*=", math, re.I)
            or not re.search(r"\d|[=+\-−*/^]", math)):
        return text
    return re.sub(r"(?<!\d) | (?!\d)", "", math)

_PHOTO_FIELD_ALIASES = {
    "statement": ("enunciado",),
    "problem": ("problemaoexpresion", "problemaexpresion"),
    "question_type": ("tipodepregunta",),
    "expected_answer": ("respuestaesperada", "respvestaesperada", "respuestafinalesperada"),
    "procedure": ("procedimientodereferencia", "procedimientoreferencia"),
    "answer_points": ("pesodelarespuestafinal", "pesodelarespvestafinal", "pesorespuestafinal"),
    "procedure_points": ("pesodelprocedimiento", "pesoprocedimiento"),
}


def _folded_letters_with_positions(text):
    letters, positions = [], []
    for index, char in enumerate(text):
        folded = unicodedata.normalize("NFKD", char).encode("ascii", "ignore").decode("ascii").lower()
        for item in folded:
            if item.isalpha():
                letters.append(item)
                positions.append(index)
    return "".join(letters), positions


def _question_type(text):
    folded = _folded_letters_with_positions(text)[0]
    if not folded:
        return None
    if "modelado" in folded or "modeling" in folded:
        return "modeling"
    if "ecuacion" in folded or "equation" in folded:
        return "equation"
    if "expresion" in folded or "expression" in folded:
        return "expression"
    if "numerica" in folded or "numeric" in folded:
        return "numeric"
    return "open_response"


def parse_question_photo_text(text):
    compact, positions = _folded_letters_with_positions(text)
    aliases = sorted(
        ((alias, field) for field, choices in _PHOTO_FIELD_ALIASES.items() for alias in choices),
        key=lambda item: len(item[0]), reverse=True,
    )
    marker_pattern = re.compile("|".join(f"(?P<f{index}>{re.escape(alias)})"
                                         for index, (alias, _) in enumerate(aliases)))
    markers = []
    for match in marker_pattern.finditer(compact):
        alias, field = aliases[int(match.lastgroup[1:])]
        raw_start = positions[match.start()]
        raw_end = positions[match.end() - 1] + 1
        markers.append((raw_start, raw_end, field))

    values = {}
    for index, (raw_start, raw_end, field) in enumerate(markers):
        if field in values:
            continue
        end = markers[index + 1][0] if index + 1 < len(markers) else len(text)
        value = text[raw_end:end].strip(" \t\r\n:;.-–—")
        if field in {"answer_points", "procedure_points"}:
            numeric = re.search(r"\d+(?:[.,]\d+)?\s*%?", value)
            value = numeric.group(0).replace(" ", "") if numeric else ""
        else:
            value = re.sub(r"^[\s:;.-]+", "", value).strip()
            if field in {"problem", "expected_answer", "procedure"}:
                value = "\n".join(format_formula(line) for line in value.splitlines())
        values[field] = value

    return QuestionPhotoDraft(
        statement=values.get("statement", "")[:2000],
        problem=values.get("problem", "")[:2000],
        question_type=_question_type(values.get("question_type", "")),
        expected_answer=values.get("expected_answer", "")[:2000],
        procedure=values.get("procedure", "")[:2000],
        answer_points=values.get("answer_points", ""),
        procedure_points=values.get("procedure_points", ""),
        source="local_ocr",
    )


def extract_question_photo(file, mime):
    text = transcribe_photo(file, mime)
    if not text.strip():
        raise ValueError("No se detectó texto legible en la foto.")
    return parse_question_photo_text(text)


@lru_cache(maxsize=1)
def engine():
    from rapidocr_onnxruntime import RapidOCR
    return RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)


def pages(path, mime):
    from PIL import Image, ImageOps
    if mime == "application/pdf":
        import pypdfium2 as pdf
        with closing(pdf.PdfDocument(path)) as document:
            if len(document) > 30:
                raise ValueError("La entrega supera las 30 páginas.")
            for i in range(len(document)):
                with closing(document[i]) as page:
                    scale = min(2, 2400 / max(page.get_size()))
                    with closing(page.render(scale=scale)) as bitmap:
                        yield bitmap.to_pil().convert("RGB")
    else:
        with Image.open(path) as source:
            if source.width * source.height > 40_000_000:
                raise ValueError("Imagen demasiado grande.")
            image = ImageOps.exif_transpose(source).convert("RGB")
            image.thumbnail((3000, 3000))
            yield image


def read_lines(image):
    """Lee renglones y agrupa exponentes/símbolos aunque queden por encima de la línea."""
    from PIL import ImageEnhance, ImageOps

    candidates = [image]
    # Cuaderno con cuadrícula y tinta clara: una copia en gris con contraste
    # local suele recuperar trazos débiles sin depender de un servicio externo.
    gray = ImageOps.grayscale(image)
    enhanced = ImageEnhance.Contrast(ImageOps.autocontrast(gray, cutoff=1)).enhance(1.25)
    enhanced = ImageEnhance.Sharpness(enhanced).enhance(1.35)
    candidates.append(enhanced)

    recognized = []
    with _engine_lock:
        for candidate in candidates:
            boxes, _ = engine()(candidate)
            grouped = _group_rows(boxes or [])
            score = sum(confidence for row in grouped for _, _, confidence in row)
            count = sum(len(row) for row in grouped)
            # The total confidence rewards both legibility and recovering more
            # of the student's writing; coverage resolves near ties.
            quality = (score, count, sum(len(text) for row in grouped for _, text, _ in row))
            recognized.append((quality, grouped))
    rows = max(recognized, key=lambda result: result[0])[1] if recognized else []
    yield from rows


@dataclass(frozen=True)
class _Fragment:
    left: float
    right: float
    top: float
    bottom: float
    text: str
    confidence: float

    @property
    def height(self):
        return max(1, self.bottom - self.top)

    @property
    def center_y(self):
        return (self.top + self.bottom) / 2


def _power_distance(power, base):
    height = base.height
    gap = power.left - base.right
    raised_by = (base.top - power.center_y) / height
    text = base.text.translate(_MATH_WIDTH)
    if (power.height > height * .7 or not -.22 * height <= gap <= .45 * height
            or not -.45 <= raised_by <= .5 or power.bottom > base.bottom - height * .25
            or not _FORMULA.fullmatch(text) or re.search(r"[a-zA-Z]{2,}", text)
            or not re.search(r"[a-zA-Z0-9)\]⁰¹²³⁴⁵⁶⁷⁸⁹^]$", text)):
        return None
    return abs(gap) / height + abs(raised_by)


def _attach_superscripts(fragments):
    attached = defaultdict(list)
    used = set()
    for index in sorted(range(len(fragments)), key=lambda i: fragments[i].height, reverse=True):
        power = fragments[index]
        if not re.fullmatch(r"[0-9]{1,2}", power.text.translate(_TO_DIGIT)):
            continue
        candidates = [
            (distance, base_index)
            for base_index, base in enumerate(fragments)
            if base_index != index and base_index not in used
            and (distance := _power_distance(power, base)) is not None
        ]
        if candidates:
            attached[min(candidates)[1]].append(power)
            used.add(index)

    for index, fragment in enumerate(fragments):
        if index in used:
            continue
        powers = sorted(attached.get(index, ()), key=lambda power: power.left)
        if powers:
            digits = "".join(power.text.translate(_TO_DIGIT) for power in powers)
            visible = digits.translate(_TO_SUPERSCRIPT)
            text = fragment.text
            if text.endswith("^"):
                text = text[:-1] + visible
            elif not text.endswith((visible, "^" + digits)):
                text += visible
            fragment = replace(fragment, text=text, confidence=min(fragment.confidence, *(p.confidence for p in powers)))
        yield fragment


def _group_rows(boxes):
    fragments = []
    for box, text, confidence in boxes:
        x, y = zip(*box)
        if text.strip():
            fragments.append(_Fragment(min(x), max(x), min(y), max(y), text.strip(), confidence))
    rows = []
    # Anclar los exponentes antes de comparar alturas evita pegarlos a la línea anterior.
    for fragment in sorted(_attach_superscripts(fragments), key=lambda part: part.top):
        top, bottom, height = fragment.top, fragment.bottom, fragment.height
        best_row = None
        best_distance = float("inf")
        for row in rows:
            overlap = max(0, min(bottom, row["bottom"]) - max(top, row["top"]))
            overlap_ratio = overlap / max(1, min(height, row["height"]))
            baseline_distance = abs(bottom - row["bottom"])
            center_distance = abs(fragment.center_y - row["center"])
            same_line = (overlap_ratio >= 0.28 or
                         (overlap > 0 and baseline_distance <= max(height, row["height"]) * 0.62) or
                         center_distance <= max(height, row["height"]) * 0.48)
            distance = min(baseline_distance, center_distance)
            if same_line and distance < best_distance:
                best_row, best_distance = row, distance
        if best_row is None:
            rows.append({"top": top, "bottom": bottom, "height": height,
                         "center": (top + bottom) / 2, "parts": []})
            best_row = rows[-1]
        best_row["parts"].append((fragment.left, fragment.text, fragment.confidence))
        best_row["top"] = min(best_row["top"], top)
        best_row["bottom"] = max(best_row["bottom"], bottom)
        best_row["height"] = max(best_row["height"], height)
        best_row["center"] = (best_row["top"] + best_row["bottom"]) / 2

    result = []
    for row in sorted(rows, key=lambda item: item["top"]):
        parts = row["parts"]
        parts.sort()
        result.append(parts)
    return result


def rendered_line(parts):
    return " ".join(text for _, text, _ in parts)


def transcribe_photo(file, mime):
    image = next(pages(file, mime))
    return "\n".join(rendered_line(parts) for parts in read_lines(image)).strip()


_CIRCLED_NUMBERS = dict(zip("①②③④⑤⑥⑦⑧⑨⑩", range(1, 11)))


def extract(path, mime, questions):
    numbers = {q.position: q.id for q in questions}
    current = next(iter(numbers)) if len(numbers) == 1 else None
    uncertain = set()
    seen_markers = set()
    blocks = defaultdict(list)
    for image in pages(path, mime):
        for parts in read_lines(image):
            left, first, _ = parts[0]
            line = rendered_line(parts)
            marker = re.match(r"^\s*(?:\(\s*(\d{1,2})\s*\)|([①②③④⑤⑥⑦⑧⑨⑩])|(\d{1,2})\s*(?:[)）：:]|\.(?!\d)))\s*(.*)$", line)
            inferred = False
            # A bare left-hand number next to text can be a misread question label.
            if len(numbers) > 1 and not marker and len(parts) > 1 and first.isdigit() and left < image.width * .14:
                marker = re.match(r"^()()(\d{1,2})\s+(.+)$", line)
                inferred = marker is not None
            num = int(marker[1] or marker[3]) if (marker and (marker[1] or marker[3])) else (_CIRCLED_NUMBERS[marker[2]] if (marker and marker[2]) else None)
            if num is not None and num in numbers:
                current = num
                if inferred or current in seen_markers:
                    uncertain.add(current)
                seen_markers.add(current)
                line = marker[4]
            if current in numbers and line.strip():
                blocks[current].append((format_formula(line), min(score for _, _, score in parts)))
    answers = []
    for position, lines in blocks.items():
        answers.append(OCRAnswer(question_id=numbers[position], text="\n".join(t for t, _ in lines)[:2000],
                                 confidence=min(conf for _, conf in lines), ambiguous=position in uncertain))
    return OCRResult(answers=answers)
