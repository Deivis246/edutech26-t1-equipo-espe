"""Transcripción local de entregas numeradas. El docente confirma la notación."""
from collections import Counter, defaultdict
from contextlib import closing
from dataclasses import dataclass, field, replace
from functools import lru_cache
import logging
from pathlib import Path
import re
from threading import Lock
import unicodedata

from .schemas import OCRAnswer, OCRResult, QuestionPhotoDraft, TheoreticalPhotoDraft


_engine_lock = Lock()
_writing_engine_lock = Lock()
logger = logging.getLogger(__name__)
_SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹"
_TO_SUPERSCRIPT = str.maketrans("0123456789", _SUPERSCRIPTS)
_POWER_TO_SUPERSCRIPT = str.maketrans("0123456789+-−", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻")
_TO_DIGIT = str.maketrans(_SUPERSCRIPTS, "0123456789")
_MATH_WIDTH = str.maketrans("（）［］＋－＝ｘＸ", "()[]+-=xX")
_FORMULA = re.compile(rf"[a-zA-Z0-9{_SUPERSCRIPTS}⁺⁻₀-₉\s.,()+\-−–*/×·÷^=√∫±<>≤≥%{{}}\[\]!]+")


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


_THEORETICAL_PHOTO_HEADER = re.compile(
    r"(Pregunta(?:\s+[0-9]{1,2})?|Respuesta(?:\s+(?:esperada|de referencia))?|Puntaje)"
    r"(?:\s*[:：]\s*(.*))?", re.IGNORECASE,
)
_THEORETICAL_PHOTO_SCORE = re.compile(r"([0-9]+(?:[.,][0-9]+)?)(?:\s*(?:puntos?|pts?\.?))?", re.IGNORECASE)


def parse_theoretical_photo_text(text: str) -> list[TheoreticalPhotoDraft]:
    labels = {"pregunta": "statement", "respuesta": "expected_answer", "puntaje": "max_score"}
    blocks: list[dict[str, list[str]]] = []
    block: dict[str, list[str]] | None = None
    active = None
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        header = _THEORETICAL_PHOTO_HEADER.fullmatch(line)
        if header:
            label, value = header.groups()
            active = labels[label.casefold().split()[0]]
            if active == "statement":
                block = {}
                blocks.append(block)
            if block is not None:
                block[active] = [value] if value else []
        elif block is not None and active is not None:
            block[active].append(line)

    drafts = []
    for block in blocks:
        statement = " ".join(block.get("statement", [])).strip()
        answer = " ".join(block.get("expected_answer", [])).strip()
        raw_score = " ".join(block.get("max_score", [])).strip()
        match = _THEORETICAL_PHOTO_SCORE.fullmatch(raw_score)
        score = float(match[1].replace(",", ".")) if match else None
        if statement or answer or raw_score:
            drafts.append(TheoreticalPhotoDraft(statement=statement, expected_answer=answer,
                                                max_score=score if score is not None and 0 < score <= 1000 else None))
    return drafts


def extract_theoretical_photo(file, mime) -> list[TheoreticalPhotoDraft]:
    from PIL import ImageOps

    image = next(pages(file, mime))

    def read(source):
        return parse_theoretical_photo_text("\n".join(written_line(row) for row in read_writing_lines(source)))

    def filled_fields(items):
        return sum(bool(draft.statement) + bool(draft.expected_answer) + (draft.max_score is not None)
                   for draft in items)

    drafts = read(image)
    if not drafts or filled_fields(drafts) < 3 * len(drafts):
        alternate = read(ImageOps.autocontrast(image.convert("L"), cutoff=1))
        if filled_fields(alternate) > filled_fields(drafts):
            drafts = alternate
    return drafts


@lru_cache(maxsize=1)
def engine():
    from rapidocr_onnxruntime import RapidOCR
    return RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)


@lru_cache(maxsize=1)
def writing_engine():
    from rapidocr_onnxruntime import RapidOCR

    model = Path(__file__).with_name("ocr_models") / "latin-ppocrv5.onnx"
    return RapidOCR(rec_model_path=str(model), intra_op_num_threads=2, inter_op_num_threads=1)


def read_writing_lines(image):
    with _writing_engine_lock:
        boxes, _ = writing_engine()(image)
    return _group_rows(boxes or [], math_layout=False)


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


_QUESTION_MARK = re.compile(
    r"^\s*(?:(?:pregunta|ejercicio)\s+([1-9]\d?)\b\s*[.:)：、-]?|"
    r"[（(]\s*([1-9]\d?)\s*[)）](?![xX(（]|\s*[*/^=+×÷²³])|([①②③④⑤⑥⑦⑧⑨⑩])|"
    r"([1-9]\d?)\s*(?:[)）：:、。]|\.(?!\d)))\s*", re.I)
_SUSPECT = re.compile(r"[?？�\u3400-\u9fff]")


def _marker(line):
    match = _QUESTION_MARK.match(line)
    if not match:
        return None, line
    number = next(value for value in match.groups() if value)
    position = int(unicodedata.numeric(number)) if len(number) == 1 else int(number)
    return position, line[match.end():]


def _read_quality(rows, positions, threshold):
    markers = {_marker(rendered_line(row))[0] for row in rows}
    scores = [confidence for row in rows for _, text, confidence in row if not _SUSPECT.search(text)]
    return len(markers & positions), sum(score >= threshold for score in scores), sum(scores)


def _baseline_index(text, prefix):
    """Mapea el último operando visible del prefijo OCR a la línea detectada."""
    prefix = "".join(char for char in prefix if not char.isspace())
    if not prefix:
        return None
    last = prefix[-1]
    superscripts = set(_SUPERSCRIPTS)
    if last.isdigit():
        kind = lambda char: char.isdigit() and char not in superscripts
    elif last.isalpha():
        kind = lambda char: char.isalpha() and char not in superscripts
    elif last in ")]}":
        kind = lambda char: char == last
    else:
        return None
    ordinal = sum(kind(char) for char in prefix)
    if not ordinal:
        return None
    indexes = [index for index, char in enumerate(text) if kind(char)]
    return indexes[ordinal - 1] if len(indexes) >= ordinal else None


def _install_superscript(text, base_index, digits):
    """Reemplaza el dígito aplanado junto a su base o inserta el superíndice."""
    if base_index is None or not digits or not re.fullmatch(r"[0-9+\-−]{1,5}", digits):
        return text
    superscript = digits.translate(_POWER_TO_SUPERSCRIPT)
    start = base_index + 1
    while start < len(text) and text[start].isspace():
        start += 1
    if text.startswith(superscript, start):
        return text
    if start < len(text) and text[start] == "^":
        start += 1
    if text.startswith(digits, start):
        return text[:start] + superscript + text[start + len(digits):]
    return text[:base_index + 1] + superscript + text[base_index + 1:]


def _trim_to_ink(crop, padding=2):
    """Quita el margen vacío del detector para medir la altura real de los trazos."""
    import cv2
    import numpy as np

    gray = np.asarray(crop.convert("L"))
    if not gray.size:
        return crop
    _, ink = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)
    ys, xs = np.where(ink > 0)
    if not len(xs):
        return crop
    x0, x1 = max(0, int(xs.min()) - padding), min(crop.width, int(xs.max()) + padding + 1)
    y0, y1 = max(0, int(ys.min()) - padding), min(crop.height, int(ys.max()) + padding + 1)
    return crop.crop((x0, y0, x1, y1))


def _inline_superscript_groups(crop):
    """Detecta componentes aislados por encima de la línea base de una fórmula."""
    import cv2
    import numpy as np

    gray = np.asarray(crop.convert("L"))
    if min(gray.shape) < 12:
        return []
    _, ink = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)
    _, _, stats, _ = cv2.connectedComponentsWithStats(ink, 8)
    components = [tuple(map(int, item[:5])) for item in stats[1:] if item[4] >= 8]
    if len(components) < 3:
        return []
    line_height = crop.height
    # Estima la línea base con componentes cercanos a la altura de los dígitos
    # normales. Las paréntesis, que suelen ser más altas, no deben arrastrarla.
    reference = [item for item in components
                 if item[3] >= max(8, line_height * .45)
                 and item[3] / max(1, item[2]) < 3.6]
    if len(reference) < 2:
        return []
    baseline_weights = Counter()
    baseline_counts = Counter()
    for x, y, w, h, area in reference:
        bottom = round((y + h) / 3) * 3
        baseline_weights[bottom] += h
        baseline_counts[bottom] += 1
    baseline = max(baseline_weights, key=lambda value: (
        baseline_weights[value], baseline_counts[value], value))
    # La escritura manual no mantiene una línea base perfecta: una misma
    # línea puede variar varios píxeles entre cifras. Agrupar solo con ±4 px
    # descartaba el renglón completo en fórmulas cortas o ligeramente inclinadas.
    baseline_tolerance = max(4, line_height * .10)
    baseline_parts = [item for item in reference
                      if abs(item[1] + item[3] - baseline) <= baseline_tolerance]
    if len(baseline_parts) < 2:
        return []
    reference_height = sorted(item[3] for item in baseline_parts)[len(baseline_parts) // 2]
    raised = [item for item in components
              if item[3] <= reference_height * .82
              and item[1] + item[3] < baseline - max(3, reference_height * .15)]
    if not raised:
        return []

    raised_groups = []
    for item in sorted(raised):
        x, y, w, h, _ = item
        if raised_groups:
            left, top, right, bottom = raised_groups[-1]
            gap = x - right
            center_delta = abs((y + h / 2) - (top + bottom) / 2)
            if gap <= line_height * .16 and center_delta <= line_height * .22:
                raised_groups[-1] = (left, min(top, y), x + w, max(bottom, y + h))
                continue
        raised_groups.append((x, y, x + w, y + h))

    groups = []
    for x, y, right, bottom in raised_groups:
        power_height = bottom - y
        preceding = []
        for base in components:
            bx, by, bw, bh, _ = base
            gap = x - (bx + bw)
            base_bottom = by + bh
            near_baseline = (baseline - reference_height * .18 <= base_bottom
                             <= baseline + reference_height * .55)
            if (not near_baseline or not -.08 * bh <= gap <= .42 * bh
                    or bh < power_height * 1.12):
                continue
            preceding.append((gap / max(1, bh) + power_height / max(1, bh), base))
        if preceding:
            _, base = min(preceding, key=lambda item: item[0])
            bx, by, bw, bh, _ = base
            groups.append((x, y, right, bottom, bx, by, bx + bw, by + bh))
    return groups


def _recover_inline_superscripts(image, boxes):
    """Recupera superíndices cuando el detector entregó una fórmula en una caja."""
    from PIL import ImageDraw

    recovered = []
    superscripts = set(_SUPERSCRIPTS)
    for box, text, confidence in boxes:
        compact = "".join(char for char in text if not char.isspace())
        # Evita releer prosa: la ruta geométrica es solo para expresiones.
        if (not re.search(r"\d", compact) or re.search(r"[A-Za-z]{2,}", compact)
                or re.search(r"[^\w⁰¹²³⁴⁵⁶⁷⁸⁹₀-₉.,()+\-−–*/×·÷^=√±<>≤≥%{}\[\]!�]", compact)):
            recovered.append((box, text, confidence))
            continue
        xs, ys = zip(*box)
        left, top = max(0, int(min(xs))), max(0, int(min(ys)))
        right, bottom = min(image.width, int(max(xs) + 1)), min(image.height, int(max(ys) + 1))
        if right <= left or bottom <= top:
            recovered.append((box, text, confidence))
            continue
        crop = image.crop((left, top, right, bottom)).convert("RGB")
        crop = _trim_to_ink(crop)
        groups = _inline_superscript_groups(crop)
        if not groups or sum(char in superscripts for char in text) >= len(groups):
            recovered.append((box, text, confidence))
            continue

        mask = crop.copy()
        draw = ImageDraw.Draw(mask)
        for x0, y0, x1, y1, *_ in groups:
            draw.rectangle((max(0, x0 - 1), max(0, y0 - 1), min(crop.width - 1, x1),
                            min(crop.height - 1, y1)), fill="white")

        current = text
        unresolved = False
        for x0, y0, x1, y1, base_left, base_top, base_right, base_bottom in groups:
            # La caja de la base inmediatamente a la izquierda identifica
            # dónde cortar el prefijo sin partir ningún glifo.
            split = (base_right + x0) // 2
            prefix = mask.crop((0, 0, max(1, split), mask.height))
            with _engine_lock:
                spans, _ = engine()(prefix, use_det=False, use_cls=False)
                digit_crop = crop.crop((max(0, x0 - 2), max(0, y0 - 2),
                                        min(crop.width, x1 + 2), min(crop.height, y1 + 2)))
                if digit_crop.height < 28:
                    scale = max(2, int(28 / max(1, digit_crop.height)))
                    digit_crop = digit_crop.resize((digit_crop.width * scale, digit_crop.height * scale))
                digit_spans, _ = engine()(digit_crop, use_det=False, use_cls=False)
            if not spans or not digit_spans:
                unresolved = True
                continue
            prefix_text, prefix_score = spans[0]
            power_text, power_score = digit_spans[0]
            base_index = _baseline_index(current, prefix_text)
            following = base_index + 1 if base_index is not None else len(current)
            while following < len(current) and (current[following].isspace() or current[following] == "^"):
                following += 1
            follows_operator = (following < len(current)
                                and current[following] in "+-−÷/×*·=")
            # La geometría puede marcar un operador con tinta alta (por
            # ejemplo, el punto superior de ÷) como si fuera un exponente.
            # Si RapidOCR lo reconoce como operador, no es una potencia fallida
            # y no debe bajar la confianza de toda la línea.
            if (not re.search(r"\d", power_text)
                    and power_text.strip() in {"+", "-", "−", "÷", "/", "×", "*", "·", "=", "≡", "二"}
                    and (power_score >= .45 or follows_operator)):
                continue
            # También puede reconocer la marca aislada del divisor como un "1"
            # de confianza mínima. Si la caja que la precede ya está seguida
            # por un operador, no inventamos una potencia sobre ese operador.
            if (power_score < .25 and follows_operator and re.search(r"\d", power_text)):
                continue
            if (prefix_score < .70 or power_score < .75
                    or not re.search(r"\d", power_text)
                    or not re.fullmatch(r"[0-9+\-−]{1,5}", power_text.strip())):
                unresolved = True
                continue
            if base_index is None:
                unresolved = True
                continue
            candidate = _install_superscript(current, base_index, power_text.strip())
            if candidate != current:
                current = candidate
            elif not re.search(r"[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]", current[base_index + 1:base_index + 4]):
                unresolved = True
        recovered.append((box, current, min(confidence, .70) if unresolved else confidence))
    return recovered


def _character_width(char):
    if char.isspace():
        return .28
    if char in ".,·":
        return .18
    if char in _SUPERSCRIPTS + "⁺⁻₀₁₂₃₄₅₆₇₈₉":
        return .38
    if char in "()[]{}":
        return .34
    if char.isalnum():
        return .58
    return .46


def _normalize_dot_operators(image, boxes):
    """Distingue puntos decimales de puntos centrados usando la línea base."""
    import cv2
    import numpy as np

    normalized = []
    for box, text, confidence in boxes:
        dot_indexes = [index for index, char in enumerate(text) if char in ".·"]
        if not dot_indexes or not re.search(r"\d", text):
            normalized.append((box, text, confidence))
            continue
        xs, ys = zip(*box)
        left, top = max(0, int(min(xs))), max(0, int(min(ys)))
        right, bottom = min(image.width, int(max(xs) + 1)), min(image.height, int(max(ys) + 1))
        if right <= left or bottom <= top:
            normalized.append((box, text, confidence))
            continue
        crop = image.crop((left, top, right, bottom)).convert("L")
        gray = np.asarray(crop)
        if min(gray.shape) < 12:
            normalized.append((box, text, confidence))
            continue
        _, ink = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)
        _, _, stats, centers = cv2.connectedComponentsWithStats(ink, 8)
        components = [(int(item[0]), int(item[1]), int(item[2]), int(item[3]), int(item[4]),
                       float(centers[index][0]), float(centers[index][1]))
                      for index, item in enumerate(stats[1:], start=1) if item[4] >= 5]
        column_bottoms = [int(np.flatnonzero(ink[:, x])[-1])
                          for x in range(ink.shape[1]) if np.any(ink[:, x])]
        if len(column_bottoms) < 8:
            normalized.append((box, text, confidence))
            continue
        # En fotos pequeñas, OCR puede unir varios glifos en un componente.
        # La distribución de los extremos inferiores por columna sigue dando
        # la línea base aunque los exponentes estén conectados a sus operandos.
        baseline = float(np.quantile(column_bottoms, .75))
        reference_height = max(6, crop.height * .62)
        candidates = [(item[5], item[6]) for item in components
                      if item[2] <= reference_height * .36
                      and item[3] <= reference_height * .36
                      and item[4] <= reference_height * reference_height * .18]
        if not candidates:
            normalized.append((box, text, confidence))
            continue

        widths = [_character_width(char) for char in text]
        total_width = sum(widths)
        used = set()
        updated = list(text)
        changed = False
        for dot_index in dot_indexes:
            previous = next((char for char in reversed(text[:dot_index]) if not char.isspace()), "")
            following = next((char for char in text[dot_index + 1:] if not char.isspace()), "")
            if not (previous.isdigit() or previous in _SUPERSCRIPTS + "⁺⁻"):
                continue
            if not (following.isdigit() or following in _SUPERSCRIPTS):
                continue
            expected_x = crop.width * (sum(widths[:dot_index]) + widths[dot_index] / 2) / total_width
            cell_width = crop.width * widths[dot_index] / total_width
            tolerance = max(3, min(reference_height * .38, cell_width * .8))
            matches = [(abs(x - expected_x), candidate_index, y)
                       for candidate_index, (x, y) in enumerate(candidates)
                       if candidate_index not in used and abs(x - expected_x) <= tolerance]
            if not matches:
                continue
            _, candidate_index, center_y = min(matches)
            used.add(candidate_index)
            # El punto de multiplicación queda por encima de la base; el decimal
            # permanece junto a ella. Así evitamos reemplazos globales de ".".
            symbol = "·" if center_y < baseline - reference_height * .28 else "."
            if updated[dot_index] != symbol:
                updated[dot_index] = symbol
                changed = True
        normalized.append((box, "".join(updated) if changed else text, confidence))
    return normalized


def _recognize(image):
    with _engine_lock:
        boxes, _ = engine()(image)
    boxes = _normalize_dot_operators(image, boxes or [])
    return _recover_inline_superscripts(image, boxes)


def _recognize_scaled(image, scale=2):
    """Relee imágenes pequeñas ampliándolas y devuelve cajas en sus coordenadas originales."""
    from PIL import Image

    scaled = image.resize((image.width * scale, image.height * scale),
                          resample=Image.Resampling.LANCZOS)
    detections = _recognize(scaled)
    return [([(x / scale, y / scale) for x, y in box], text, confidence)
            for box, text, confidence in detections]


def _retry_fragments(image, boxes, alternate, threshold):
    """Relee solo cajas dudosas sin volver a ejecutar el detector de página."""
    from PIL import ImageOps

    result = []
    attempts = 0
    for box, text, confidence in boxes:
        if attempts < 8 and (confidence < threshold or _SUSPECT.search(text)):
            xs, ys = zip(*box)
            bounds = (max(0, int(min(xs)) - 3), max(0, int(min(ys)) - 3),
                      min(image.width, int(max(xs)) + 4), min(image.height, int(max(ys)) + 4))
            if bounds[2] > bounds[0] and bounds[3] > bounds[1]:
                crop = ImageOps.autocontrast(image.crop(bounds).convert("L")).convert("RGB")
                with _engine_lock:
                    spans, _ = engine()(crop, use_det=False, use_cls=False)
                attempts += 1
                if spans:
                    candidate, score = spans[0]
                    # Una lectura distinta necesita corroboración en la misma zona.
                    tolerance = max(5, crop.height * .25)
                    corroborated = any(other_text.strip() == candidate.strip()
                                       and all(abs(a - b) < tolerance
                                               for point, other in zip(box, other_box)
                                               for a, b in zip(point, other))
                                       for other_box, other_text, _ in alternate)
                    if (candidate.strip() and score >= threshold and not _SUSPECT.search(candidate)
                            and (candidate == text or corroborated)):
                        text, confidence = candidate, score
        result.append((box, text, confidence))
    return result


def _materially_better_reading(candidate_rows, current_rows, positions, threshold):
    candidate = _read_quality(candidate_rows, positions, threshold)
    current = _read_quality(current_rows, positions, threshold)
    if candidate[0] != current[0]:
        return candidate[0] > current[0]
    if candidate[1] >= current[1] + 2:
        return True
    return (candidate[1] > current[1] and candidate[2] - current[2] >= .75
            or candidate[1] == current[1]
            and candidate[2] - current[2] >= max(1.0, current[2] * .04))


def _reconcile_page_rows(selected, candidates, threshold):
    """Concilia lecturas de página por renglón; deja ambiguos los desacuerdos."""
    resolved = []
    for row in selected:
        readings = defaultdict(list)
        clean_readings = 0
        for candidate_rows in candidates:
            match = None
            best_overlap = 0
            for candidate in candidate_rows:
                overlap = min(row.bottom, candidate.bottom) - max(row.top, candidate.top)
                minimum_height = max(1, min(row.bottom-row.top, candidate.bottom-candidate.top))
                if overlap / minimum_height >= .5 and overlap > best_overlap:
                    match, best_overlap = candidate, overlap
            if match is None:
                continue
            confidence = min((score for _, _, score in match), default=0)
            text = rendered_line(match)
            if (confidence < threshold or match.ambiguous or not text or _SUSPECT.search(text)):
                continue
            clean_readings += 1
            readings[format_formula(text)].append(match)

        if readings:
            winner, matching = max(readings.items(), key=lambda item: len(item[1]))
            if len(matching) >= 2:
                selected_text = format_formula(rendered_line(row))
                if winner == selected_text:
                    row.ambiguous = False
                    resolved.append(row)
                    continue
                # Una variante no desplaza una lectura limpia de página aunque
                # otras dos coincidan: si la mejor pasada discrepa, conservar
                # su texto y solicitar revisión por conflicto real.
                if row.ambiguous or min((score for _, _, score in row), default=0) < threshold:
                    chosen = max(matching, key=lambda item: min(score for _, _, score in item))
                    chosen.ambiguous = False
                    resolved.append(chosen)
                    continue
                row.ambiguous = True
            if clean_readings > 1:
                row.ambiguous = True
        resolved.append(row)
    return sorted(resolved, key=lambda row: row.top)


def _ink_bands(image):
    """Encuentra franjas de tinta para separar renglones que RapidOCR mezcló."""
    import cv2
    import numpy as np

    gray = np.asarray(image.convert("L"))
    if gray.ndim != 2 or gray.size == 0:
        return []
    _, ink = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)
    projection = (ink > 0).sum(axis=1).astype(float)
    smooth = np.convolve(projection, np.ones(5) / 5, mode="same")
    # Umbral relativo: filas densas comparten tinta en la proyección vertical,
    # pero queda un valle de varios píxeles que hay que preservar al separar.
    active = smooth > max(3, image.width * .008)
    runs = []
    start = None
    for y, present in enumerate(active):
        if present and start is None:
            start = y
        elif not present and start is not None:
            if y - start >= max(12, image.height * .015):
                runs.append((start, y - 1))
            start = None
    if start is not None and len(active) - start >= max(12, image.height * .015):
        runs.append((start, len(active) - 1))
    return runs


def _formula_row(parts):
    text = rendered_line(parts).translate(_MATH_WIDTH)
    compact = "".join(text.split())
    return (sum(char.isdigit() for char in compact) >= 2
            and not re.search(r"[A-Za-z]{2,}", compact)
            and bool(re.search(r"[=+\-−*/×·÷^]", compact)))


def _formula_artifacts(text):
    compact = "".join(text.split())
    artifacts = len(re.findall(r"(?<=[⁰¹²³⁴⁵⁶⁷⁸⁹])\d", compact))
    artifacts += len(re.findall(r"(?<![⁺⁻])[+\-−÷×·*/=]{2,}(?![⁺⁻])", compact))
    return artifacts


def _operator_signature(text):
    """Resume operadores y agrupadores para impedir que una relectura de recorte los cambie."""
    compact = "".join(rendered_line([(0, text, 1.0)]).translate(_MATH_WIDTH).split())
    # Normaliza potencias a su secuencia plana antes de comparar la estructura:
    # 2⁷⁻⁴ y la lectura provisional 27-4 representan los mismos operadores.
    compact = compact.translate(_TO_DIGIT).replace("⁺", "+").replace("⁻", "-")
    normalized = {"÷": "/", "/": "/", "×": "*", "·": "*", "*": "*"}
    return tuple(normalized.get(char, char) for char in compact
                 if char in "+-−÷/×·*().[]=<>≤≥")


def _merge_superscripts_preserving_operators(source, candidate):
    """Copia potencias desde una lectura de recorte sin importar su operador dudoso."""
    source = rendered_line([(0, source, 1.0)])
    candidate = rendered_line([(0, candidate, 1.0)])

    def digits(text):
        return [(index, char.translate(_TO_DIGIT)) for index, char in enumerate(text)
                if char.isdigit() or char in _SUPERSCRIPTS]

    source_digits, candidate_digits = digits(source), digits(candidate)
    if ([digit for _, digit in source_digits] != [digit for _, digit in candidate_digits]
            or "".join(char for char in source if char in "()[]{}")
            != "".join(char for char in candidate if char in "()[]{}")):
        return None

    source_ops, candidate_ops = _operator_signature(source), _operator_signature(candidate)
    differences = [(left, right) for left, right in zip(source_ops, candidate_ops) if left != right]
    if (len(source_ops) != len(candidate_ops) or len(differences) != 1
            or differences[0][0] != "*" or differences[0][1] not in {"-", "−"}):
        return None

    replacements = {}
    for (source_index, _), (candidate_index, _) in zip(source_digits, candidate_digits, strict=True):
        raised = candidate[candidate_index]
        if raised in _SUPERSCRIPTS and source[source_index] not in _SUPERSCRIPTS:
            replacements[source_index] = raised

    source_signs = [(index, char) for index, char in enumerate(source) if char in "+-−⁺⁻"]
    candidate_signs = [(index, char) for index, char in enumerate(candidate) if char in "+-−⁺⁻"]
    if len(source_signs) == len(candidate_signs):
        for (source_index, _), (candidate_index, candidate_sign) in zip(
                source_signs, candidate_signs, strict=True):
            if candidate_sign in "⁺⁻":
                replacements[source_index] = candidate_sign

    merged = source
    for index, char in sorted(replacements.items(), reverse=True):
        merged = merged[:index] + char + merged[index + 1:]
    return merged if merged != source else None


def _recover_split_rows(image, rows, threshold, corroborating_image=None):
    """Relee fórmulas en una sola franja; es una etapa compartida por ambos flujos."""
    bands = _ink_bands(image)
    if not bands:
        return rows

    recovered_rows = []
    for row in rows:
        if not _formula_row(row):
            recovered_rows.append(row)
            continue
        row_top, row_bottom = row.top, row.bottom
        row_center = (row_top + row_bottom) / 2
        candidates = []
        for top, bottom in bands:
            overlap = max(0, min(row_bottom, bottom) - max(row_top, top))
            band_height = bottom - top + 1
            if overlap >= min(band_height, row_bottom - row_top) * .25:
                candidates.append((overlap, -abs((top + bottom) / 2 - row_center), top, bottom))
        if not candidates:
            recovered_rows.append(row)
            continue
        _, _, top, bottom = max(candidates)
        padding = max(2, int((bottom - top + 1) * .025))
        x_padding = max(4, int((bottom - top + 1) * .08))
        left = max(0, int(row.left) - x_padding)
        right = min(image.width, int(row.right) + x_padding + 1)
        bounds = (left, max(0, top - padding), right,
                  min(image.height, bottom + padding + 1))

        def read_row_crop(source):
            crop = _trim_to_ink(source.crop(bounds))
            with _engine_lock:
                spans, _ = engine()(crop, use_det=False, use_cls=False)
            if not spans:
                return None
            text, score = spans[0]
            box = [(0, 0), (crop.width, 0), (crop.width, crop.height), (0, crop.height)]
            _, text, _ = _normalize_dot_operators(crop, [(box, text, score)])[0]
            _, text, recovered_score = _recover_inline_superscripts(crop, [(box, text, score)])[0]
            text = re.sub(r"(?<![⁺⁻])[+\-−÷×·*/=]{2,}(?![⁺⁻])", lambda match: match.group(0)[0], text)
            return text, score, recovered_score

        primary = read_row_crop(image)
        if primary is None:
            recovered_rows.append(row)
            continue
        candidate, score, confidence = primary
        corroborated = None
        if corroborating_image is not None:
            corroborated = read_row_crop(corroborating_image)
        same_reading = False
        if corroborated is not None:
            other_text, other_score, _ = corroborated
            same_reading = (
                score >= threshold and other_score >= threshold
                and not _SUSPECT.search(candidate) and not _SUSPECT.search(other_text)
                and _formula_row([(left, candidate, score)])
                and format_formula(candidate) == format_formula(other_text)
            )
        current = rendered_line(row)
        current_powers = sum(char in _SUPERSCRIPTS + "⁺⁻" for char in current)
        candidate_powers = sum(char in _SUPERSCRIPTS + "⁺⁻" for char in candidate)
        confirms_current_notation = same_reading and candidate_powers >= current_powers
        can_rebuild_incomplete_row = False
        if _operator_signature(candidate) != _operator_signature(current):
            merged = _merge_superscripts_preserving_operators(current, candidate)
            if merged and same_reading and not row.ambiguous:
                replacement = _Row([(left, merged, min(score, corroborated[1]))])
                replacement.left, replacement.right = left, right
                replacement.top, replacement.bottom = top, bottom
                replacement.ambiguous = min(score, corroborated[1]) < threshold
                recovered_rows.append(replacement)
                continue
            source_confidence = min((part[2] for part in row), default=0)
            source_digit_count = sum(char.isdigit() or char in _SUPERSCRIPTS for char in current)
            candidate_digit_count = sum(char.isdigit() or char in _SUPERSCRIPTS for char in candidate)
            source_operator_count = len(_operator_signature(current))
            candidate_operator_count = len(_operator_signature(candidate))
            incomplete_source = (candidate_digit_count > source_digit_count
                                 or candidate_operator_count > source_operator_count)
            # El recorte puede perder el contexto de símbolos pequeños (÷ es
            # un caso común y puede parecer +). Solo aceptar sus operadores si
            # la fila de página es sospechosa/incompleta y dos recortes limpios
            # coinciden en la reconstrucción completa.
            can_rebuild_incomplete_row = (
                same_reading and (row.ambiguous or _SUSPECT.search(current)
                                  or source_confidence < threshold and incomplete_source)
            )
            if not can_rebuild_incomplete_row:
                if source_confidence < threshold:
                    row.ambiguous = True
                recovered_rows.append(row)
                continue
        # La lectura repetida del renglón completo resuelve desacuerdos creados
        # por las cajas de página solo si ambas versiones limpias coinciden.
        if same_reading:
            confidence = min(score, corroborated[1])
        resolves_suspect = bool(_SUSPECT.search(current) and not _SUSPECT.search(candidate))
        improves = (candidate_powers > current_powers
                    or (resolves_suspect and not _SUSPECT.search(candidate))
                    or (_formula_artifacts(candidate) < _formula_artifacts(current)
                        and candidate_powers >= current_powers)
                    # La reconstrucción previa puede dejar confianza en .70
                    # por componentes que no pudo resolver dentro de una caja.
                    # Si dos lecturas completas coinciden, esa confianza y la
                    # ambigüedad de las cajas ya no describen la lectura final.
                    or confirms_current_notation or can_rebuild_incomplete_row)
        if (improves and confidence >= .65 and not _SUSPECT.search(candidate)
                and _formula_row([(left, candidate, confidence)])):
            replacement = _Row([(left, candidate, confidence)])
            replacement.left, replacement.right = left, right
            replacement.top, replacement.bottom = top, bottom
            replacement.ambiguous = ((row.ambiguous or confidence < threshold)
                                     and not (confirms_current_notation or can_rebuild_incomplete_row))
            recovered_rows.append(replacement)
        else:
            recovered_rows.append(row)
    return recovered_rows


def read_lines(image, positions=(), threshold=0.75, *, analyze_layout=False):
    from PIL import ImageEnhance, ImageOps

    positions = set(positions)
    image_layout = image if positions or analyze_layout else None
    boxes = _recognize(image)
    rows = _group_rows(boxes, image_layout)
    quality = _read_quality(rows, positions, threshold)
    page_candidates = [rows]
    alternate_image = None
    # La segunda lectura cuesta otra inferencia. Reservarla para páginas
    # sin cobertura, símbolos dudosos o numeración incompleta.
    if (not rows or (len(positions) > 1 and quality[0] < len(positions))
            or any(row.ambiguous for row in rows)
            or any(score < threshold or _SUSPECT.search(text)
                   for row in rows for _, text, score in row)):
        gray = ImageOps.grayscale(image)
        enhanced = ImageEnhance.Contrast(ImageOps.autocontrast(gray, cutoff=1)).enhance(1.25)
        enhanced = ImageEnhance.Sharpness(enhanced).enhance(1.35)
        alternate_image = enhanced
        alternate = _recognize(enhanced)
        other = _group_rows(alternate, image_layout)
        page_candidates.append(other)
        if _materially_better_reading(other, rows, positions, threshold):
            rows, other = other, rows
            boxes, alternate = alternate, boxes
        if positions:
            if any(score < threshold or _SUSPECT.search(text) for _, text, score in boxes):
                retried = _group_rows(_retry_fragments(image, boxes, alternate, threshold), image)
                if _materially_better_reading(retried, rows, positions, threshold):
                    rows = retried
    # Ampliar solo páginas pequeñas cuando la primera pasada detectó dudas o
    # símbolos de baja confianza. Mantiene el mismo motor y alinea cajas al
    # original para que fracciones y renglones compartan el mismo sistema.
    if (image.width < 800 and image.height < 1200
            and (not rows or any(row.ambiguous for row in rows)
                 or any(score < threshold or _SUSPECT.search(text)
                        for row in rows for _, text, score in row))):
        scaled_rows = _group_rows(_recognize_scaled(image), image_layout)
        page_candidates.append(scaled_rows)
        if _read_quality(scaled_rows, positions, threshold) > max(
                _read_quality(candidate, positions, threshold) for candidate in page_candidates[:-1]):
            rows = scaled_rows
    rows = _reconcile_page_rows(rows, page_candidates, threshold)
    if image_layout is not None:
        rows = _recover_split_rows(image, rows, threshold, alternate_image)
    yield from rows


@dataclass(frozen=True)
class _Fragment:
    left: float
    right: float
    top: float
    bottom: float
    text: str
    confidence: float
    ambiguous: bool = False

    @property
    def height(self):
        return max(1, self.bottom - self.top)

    @property
    def center_y(self):
        return (self.top + self.bottom) / 2


class _Row(list):
    ambiguous = False


def _fraction_bars(gray, upper, lower):
    """Busca tinta horizontal entre dos cajas; exige que la barra termine en el recorte."""
    import cv2

    height = min(upper.height, lower.height)
    left = min(upper.left, lower.left)
    right = max(upper.right, lower.right)
    span = right - left
    x0 = max(0, int(left - span))
    x1 = min(gray.shape[1], int(right + span + 1))
    y0 = max(0, int(upper.center_y))
    y1 = min(gray.shape[0], int(lower.center_y + 1))
    strip = gray[y0:y1, x0:x1]
    if strip.size == 0 or strip.max() - int(strip.min()) < 30:
        return []
    _, ink = cv2.threshold(strip, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)
    contours, _ = cv2.findContours(ink, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    bars = []
    for contour in contours:
        x, y, w, h = cv2.boundingRect(contour)
        if (0 < x and x + w < strip.shape[1] and 0 < y and y+h < strip.shape[0]
                and w >= max(5, 3*h, .5*span)
                and h <= height * .25 and w <= 2.4 * span
                and x0 + x <= left + .28 * height and x0 + x + w >= right - .28 * height):
            bars.append((y0 + y, y0 + y + h))
    return bars


def _separate_labels(fragments):
    """Une etiquetas duplicadas por cajas solapadas y separa el primer operando."""
    labels = [f for f in fragments if _marker(f.text)[0] and not _marker(f.text)[1]]
    for f in fragments:
        position, content = _marker(f.text)
        if position and content and re.fullmatch(r"[\dxX+−*/^²³().\-]+", content):
            prefix = f.text[:len(f.text)-len(content)].rstrip()
            split = f.right - (f.right-f.left) * len(content) / len(f.text)
            yield replace(f, right=split, text=prefix)
            yield replace(f, left=split, text=content)
        elif f.text.startswith((")", "）")) and any(
            label.left < f.left < label.right < f.right
            and abs(label.center_y-f.center_y) < label.height*.3 for label in labels
        ):
            # El detector incluyó el cierre de la etiqueta en ambas cajas.
            yield replace(f, left=f.left+(f.right-f.left)/len(f.text), text=f.text[1:])
        else:
            yield f


def _stacked_fractions(image, fragments):
    import numpy as np

    # Primero la geometría barata. Solo se inspeccionan píxeles para pares
    # próximos con centros alineados, nunca para un renglón de texto aislado.
    fragments = list(_separate_labels(fragments))
    operands = sorted((f for f in fragments if re.fullmatch(
        r"[\dxX()+−*/^²³⁴⁵⁶.\-]+", f.text.translate(_MATH_WIDTH))
        and re.search(r"[\dxX]", f.text.translate(_MATH_WIDTH))), key=lambda f: f.top)
    gray = None
    candidates = []
    doubtful = set()
    for i, upper in enumerate(operands):
        for j in range(i + 1, len(operands)):
            lower = operands[j]
            gap = lower.top - upper.bottom
            if gap > upper.height * 1.35:
                break
            height = min(upper.height, lower.height)
            if (gap < -height * .65 or gap > height * 1.35
                    or lower.center_y-upper.center_y < height*.75
                    or abs(upper.left + upper.right - lower.left - lower.right)
                    > max(height, .55 * max(upper.right-upper.left, lower.right-lower.left))):
                continue
            if gray is None:
                gray = np.asarray(image.convert("L"))
            bars = _fraction_bars(gray, upper, lower)
            if bars:
                candidates.append((upper, lower, bars))
            elif (gap < .85 * height and upper.text.isdecimal() and lower.text.isdecimal()
                  and abs(upper.left + upper.right - lower.left - lower.right) < .55 * height
                  and not any(_marker(label.text)[0] is not None and label.right <= lower.left
                              and abs(label.center_y - lower.center_y) < .45 * height for label in fragments)):
                # Dos enteros apilados sin separador verificable: el último
                # renglón por sí solo no es una respuesta final fiable.
                doubtful.update((upper, lower))

    if not candidates and not doubtful:
        return fragments
    uses = Counter(item for upper, lower, _ in candidates for item in (upper, lower))
    removed, combined = set(), []
    for upper, lower, bars in candidates:
        left, right = min(upper.left, lower.left), max(upper.right, lower.right)
        inside = [item for item in fragments if item not in (upper, lower)
                  and item.right > left and item.left < right
                  and upper.center_y <= item.center_y <= lower.center_y]
        if (len(bars) != 1 or uses[upper] > 1 or uses[lower] > 1
                or upper in doubtful or lower in doubtful
                or any(item.text.strip() not in {"-", "−", "—", "_"} for item in inside)):
            doubtful.update((upper, lower))
            continue
        removed.update([upper, lower, *inside])
        bar_top, bar_bottom = bars[0]
        center = (bar_top + bar_bottom) / 2
        half = min(upper.height, lower.height) * .5
        denominator = lower.text
        confidence = min(upper.confidence, lower.confidence)
        ambiguous = False
        # El detector puede incluir la propia barra como signo menos. Releer
        # únicamente la zona inferior conserva un verdadero signo del denominador.
        if denominator.startswith(("-", "−")) and lower.top < bar_bottom:
            crop = image.crop((int(lower.left)-2, bar_bottom+1, int(lower.right)+3, int(lower.bottom)+3))
            with _engine_lock:
                spans, _ = engine()(crop, use_det=False, use_cls=False)
            if spans and spans[0][0] in {denominator, denominator[1:]}:
                denominator, score = spans[0]
                confidence = min(confidence, score)
            else:
                ambiguous = True
        combined.append(_Fragment(left, right, center-half, center+half,
                                  f"(({upper.text})/({denominator}))", confidence, ambiguous))
    return [replace(f, ambiguous=True) if f in doubtful else f for f in fragments if f not in removed] + combined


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
            fragment = replace(fragment, text=text, right=max(fragment.right, *(p.right for p in powers)),
                               confidence=min(fragment.confidence, *(p.confidence for p in powers)))
        yield fragment


def _group_rows(boxes, image=None, *, math_layout=True):
    fragments = []
    for box, text, confidence in boxes:
        x, y = zip(*box)
        if text.strip():
            fragments.append(_Fragment(min(x), max(x), min(y), max(y), text.strip(), confidence))
    if math_layout:
        fragments = list(_attach_superscripts(fragments))
        if image is not None and len(fragments) >= 2:
            fragments = _stacked_fractions(image, fragments)
    rows = []
    # Anclar los exponentes antes de comparar alturas evita pegarlos a la línea anterior.
    for fragment in sorted(fragments, key=lambda part: part.top):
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
            rows.append({"left": fragment.left, "right": fragment.right,
                         "top": top, "bottom": bottom, "height": height,
                         "center": (top + bottom) / 2, "parts": _Row()})
            best_row = rows[-1]
        best_row["parts"].append((fragment.left, fragment.text, fragment.confidence))
        best_row["parts"].ambiguous |= fragment.ambiguous
        best_row["top"] = min(best_row["top"], top)
        best_row["bottom"] = max(best_row["bottom"], bottom)
        best_row["left"] = min(best_row["left"], fragment.left)
        best_row["right"] = max(best_row["right"], fragment.right)
        best_row["height"] = max(best_row["height"], height)
        best_row["center"] = (best_row["top"] + best_row["bottom"]) / 2

    result = []
    for row in sorted(rows, key=lambda item: item["top"]):
        parts = row["parts"]
        parts.left, parts.right = row["left"], row["right"]
        parts.top, parts.bottom = row["top"], row["bottom"]
        parts.sort()
        result.append(parts)
    return result


def rendered_line(parts):
    text = " ".join(text for _, text, _ in parts)
    # En procedimientos cada renglón suele comenzar con "=". OCR a veces lo
    # lee como 二/≡; omite solo ese prefijo aislado, nunca un igual interno.
    return re.sub(r"^\s*(?:(?:=|＝|≡|二)\s*)+", "", text).strip()


def transcribe_photo(file, mime):
    image = next(pages(file, mime))
    return "\n".join(line for parts in read_lines(image, analyze_layout=True)
                      if (line := rendered_line(parts))).strip()


def written_line(parts):
    return " ".join(text for _, text, _ in parts).strip()


@dataclass
class _AnswerBlocks:
    current: int | None
    uncertain: set[int] = field(default_factory=set)
    seen_markers: set[int] = field(default_factory=set)
    identified: set[int] = field(default_factory=set)
    blocks: dict[int, list[tuple[str, float]]] = field(default_factory=lambda: defaultdict(list))

    def add_page(self, rows, width, numbers, headings, threshold, *, writing=False):
        render = written_line if writing else rendered_line
        suspect = re.compile(r"[�\u3400-\u9fff]") if writing else _SUSPECT
        for parts in rows:
            left, first, _ = parts[0]
            line = render(parts)
            num, content = _marker(line)
            inferred = False
            if num is None and len(numbers) > 1:
                header = " ".join(line.casefold().split()).strip(" .:¿?")
                matched = headings.get(header)
                if matched and len(matched) == 1:
                    self.current = next(iter(matched))
                    self.identified.add(self.current)
                    if getattr(parts, "ambiguous", False) or min(score for _, _, score in parts) < threshold:
                        self.uncertain.add(self.current)
                    continue
            # A bare left-hand number next to text can be a misread question label.
            if (len(numbers) > 1 and num is None and len(parts) > 1 and first.isascii()
                    and first.isdigit() and len(first) <= 2 and left < width * .14):
                num, content = int(first), render(parts[1:])
                inferred = True
            if num is not None and num not in numbers and not inferred:
                self.current = None
                continue
            if num is not None and num in numbers:
                self.current = num
                if inferred or num in self.seen_markers:
                    self.uncertain.add(num)
                self.seen_markers.add(num)
                self.identified.add(num)
                line = content
            current = self.current
            if current in numbers and (getattr(parts, "ambiguous", False) or
                                       (num in numbers and min(score for _, _, score in parts) < threshold)):
                self.uncertain.add(current)
            if current in numbers and line.strip():
                if headings.get(" ".join(line.casefold().split()).strip(" .:¿?")) == {current}:
                    continue
                if suspect.search(line):
                    self.uncertain.add(current)
                self.blocks[current].append((line if writing else format_formula(line),
                                             min(score for _, _, score in parts)))

    def answers(self, numbers, positions):
        answers = {}
        for position, lines in self.blocks.items():
            if position in positions:
                transcription = "\n".join(text for text, _ in lines)
                answers[position] = OCRAnswer(question_id=numbers[position], text=transcription[:2000],
                                              confidence=min(conf for _, conf in lines),
                                              ambiguous=position in self.uncertain or len(transcription) > 2000)
        return answers


def _confirmed_writing(primary, alternative, numbers, positions, threshold, *, complete):
    main = primary.answers(numbers, positions)
    other = alternative.answers(numbers, positions)
    # Si falta un encabezado o una página, un bloque podría incluir líneas ajenas o estar incompleto.
    identified = len(numbers) == 1 or (numbers.keys() <= primary.identified and numbers.keys() <= alternative.identified)
    for position in main.keys() | other.keys():
        first, second = main.get(position), other.get(position)
        best = max((item for item in (first, second) if item is not None), key=lambda item: item.confidence)
        confirmed = (complete and identified and first is not None and second is not None
                     and not first.ambiguous and not second.ambiguous
                     and min(first.confidence, second.confidence) >= threshold
                     and first.text.split() == second.text.split())
        yield best.model_copy(update={"ambiguous": not confirmed})


def extract(path, mime, questions, *, threshold=0.75, answer_ids=None):
    from PIL import ImageOps

    questions = list(questions)
    numbers = {q.position: q.id for q in questions}
    requested = {num for num, id in numbers.items() if answer_ids is None or id in answer_ids}
    theoretical = {q.position for q in questions if getattr(q, "question_type", None) == "theoretical"} & requested
    mathematical = requested - theoretical
    headings = defaultdict(set)
    for q in questions:
        title = " ".join((getattr(q, "statement", "") or "").casefold().split()).strip(" .:¿?")
        if len(re.findall(r"[^\W\d_]{3,}", title)) >= 2:
            headings[title].add(q.position)
    initial = next(iter(numbers)) if len(numbers) == 1 else None
    math = _AnswerBlocks(initial)
    writing, contrast = _AnswerBlocks(initial), _AnswerBlocks(initial)
    writing_complete = True
    for image in pages(path, mime):
        if mathematical:
            math.add_page(read_lines(image, numbers, threshold), image.width, numbers, headings, threshold)
        if theoretical:
            try:
                main = read_writing_lines(image)
                enhanced = ImageOps.autocontrast(image.convert("L"), cutoff=1)
                second = read_writing_lines(enhanced)
            except (OSError, RuntimeError, ValueError) as exc:
                logger.warning("No se pudo completar la lectura de escritura (%s)", type(exc).__name__)
                # Una página omitida puede contener la continuación de un bloque.
                writing_complete = False
                continue
            writing.add_page(main, image.width, numbers, headings, threshold, writing=True)
            contrast.add_page(second, image.width, numbers, headings, threshold, writing=True)
    answers = list(math.answers(numbers, mathematical).values())
    answers.extend(_confirmed_writing(writing, contrast, numbers, theoretical, threshold, complete=writing_complete))
    order = {id: num for num, id in numbers.items()}
    return OCRResult(answers=sorted(answers, key=lambda answer: order[answer.question_id]))


def _crop_to_png_bytes(image) -> bytes:
    import io
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


def _stack_crops(images):
    from PIL import Image
    if len(images) == 1:
        return images[0]
    width = max(img.width for img in images)
    height = sum(img.height for img in images)
    canvas = Image.new("RGB", (width, height), (255, 255, 255))
    offset = 0
    for img in images:
        canvas.paste(img, (0, offset))
        offset += img.height
    return canvas


def _parse_number_or(text: str, default: float) -> float:
    match = re.search(r"\d+(?:[.,]\d+)?", text or "")
    if not match:
        return default
    value = float(match.group(0).replace(",", "."))
    return value if 0 < value <= 1000 else default


def _is_photo_template_row(line_text: str) -> str | None:
    """Detecta si una fila es una etiqueta de ficha de pregunta (Enunciado, Procedimiento, etc.)."""
    folded = _folded_letters_with_positions(line_text)[0]
    if not folded:
        return None
    for field, aliases in _PHOTO_FIELD_ALIASES.items():
        if any(folded.startswith(alias) for alias in aliases):
            return field
    return None


def _split_page_blocks(page_image, rows):
    # Si la página sigue el formato de ficha con etiquetas (Enunciado:, Procedimiento de referencia:, Pesos:),
    # los números ①/②/③ dentro de Procedimiento son pasos, NO preguntas distintas.
    template_hits = [(idx, field, row) for idx, row in enumerate(rows)
                     if (field := _is_photo_template_row(written_line(row))) is not None]
    if len(template_hits) >= 2:
        statement_starts = [(idx, pos + 1, row) for pos, (idx, field, row) in enumerate(template_hits)
                            if field == "statement"]
        if len(statement_starts) <= 1:
            full_text = "\n".join(written_line(r) for r in rows if written_line(r)).strip()
            top = max(0, int(rows[0].top - 16))
            bottom = min(page_image.height, max(top + 24, int(rows[-1].bottom + 24)))
            return [(1, full_text, page_image.crop((0, top, page_image.width, bottom)))]
        starts = statement_starts
    else:
        starts = []
        in_procedure = False
        for idx, row in enumerate(rows):
            line_math = rendered_line(row)
            line_text = written_line(row)
            field = _is_photo_template_row(line_text)
            if field == "procedure":
                in_procedure = True
            elif field in {"statement", "expected_answer", "answer_points", "procedure_points"}:
                in_procedure = False
            if in_procedure:
                continue
            num, _ = _marker(line_math)
            if num is None:
                match = re.match(r"^\s*pregunta\s+([1-9]\d?)\b", line_text, re.I)
                if match:
                    num = int(match.group(1))
            if num is not None:
                starts.append((idx, num, row))

    if not starts:
        full_text = "\n".join(written_line(r) for r in rows if written_line(r)).strip()
        if not full_text:
            return []
        top = max(0, int(rows[0].top - 16))
        bottom = min(page_image.height, int(rows[-1].bottom + 24))
        return [(None, full_text, page_image.crop((0, top, page_image.width, max(top + 20, bottom))))]

    blocks = []
    for pos, (row_idx, num, start_row) in enumerate(starts):
        end_row_idx = starts[pos + 1][0] if pos + 1 < len(starts) else len(rows)
        block_rows = rows[row_idx:end_row_idx]
        top = max(0, int(start_row.top - 16))
        if pos + 1 < len(starts):
            next_row = starts[pos + 1][2]
            bottom = min(page_image.height, max(top + 24, int(next_row.top - 6)))
        else:
            bottom = min(page_image.height, max(top + 24, int(block_rows[-1].bottom + 24)))
        block_text = "\n".join(written_line(r) for r in block_rows if written_line(r)).strip()
        crop = page_image.crop((0, top, page_image.width, bottom))
        blocks.append((num, block_text, crop))
    return blocks


def _draft_from_block_text(text: str, crop_image, preferred_type: str = "auto") -> list[dict]:
    import io
    png_bytes = _crop_to_png_bytes(crop_image)
    if preferred_type in {"auto", "theoretical"}:
        theoretical = extract_theoretical_photo(io.BytesIO(png_bytes), "image/png")
        if theoretical:
            results = []
            for item in theoretical:
                score = item.max_score if item.max_score is not None else 1.0
                results.append({
                    "statement": (item.statement or "Pregunta de referencia")[:2000],
                    "question_type": "theoretical",
                    "expected_answer": (item.expected_answer or "Por completar")[:2000],
                    "max_score": score,
                    "rubric": {"steps": [], "partial_credit": False, "criteria": []},
                    "crop_png": png_bytes,
                })
            return results

    parsed = parse_question_photo_text(text)
    if parsed.statement or parsed.expected_answer or parsed.procedure or parsed.problem:
        steps = [(_marker(s.strip())[1] or s.strip()).strip() for s in parsed.procedure.splitlines() if s.strip()]
        steps = [s for s in steps if s]
        ans_pts = _parse_number_or(parsed.answer_points, 1.0 if not steps else 0.5)
        proc_pts = _parse_number_or(parsed.procedure_points, 0.5 if steps else 0.0)
        if steps and proc_pts <= 0:
            proc_pts = 0.5
        if not steps:
            proc_pts = 0.0
        total = max(0.01, round(ans_pts + proc_pts, 4))
        return [{
            "statement": (parsed.statement or "Ejercicio de referencia")[:2000],
            "question_type": parsed.question_type or "open_response",
            "expected_answer": (parsed.expected_answer or (steps[-1] if steps else "Por completar"))[:2000],
            "max_score": total,
            "rubric": {
                "problem": parsed.problem[:2000],
                "answer_points": round(ans_pts, 4),
                "steps": steps,
                "partial_credit": proc_pts > 0,
                "criteria": [],
            },
            "crop_png": png_bytes,
        }]

    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    first = re.sub(r"^\s*(?:pregunta|ejercicio)?\s*[1-9]\d?\s*[.:)：、-]?\s*", "", lines[0], flags=re.I) if lines else "Pregunta de referencia"
    rest = [format_formula(ln) for ln in lines[1:]]
    expected = rest[-1] if rest else (first or "Por completar")
    if "=" in expected:
        expected = expected.split("=")[-1].strip() or expected
    steps = rest[:-1] if len(rest) > 1 else rest
    ans_pts = 0.5 if steps else 1.0
    proc_pts = 0.5 if steps else 0.0
    return [{
        "statement": (first or "Pregunta de referencia")[:2000],
        "question_type": "theoretical" if preferred_type == "theoretical" else "open_response",
        "expected_answer": expected[:2000],
        "max_score": round(ans_pts + proc_pts, 4),
        "rubric": {
            "problem": "",
            "answer_points": None if preferred_type == "theoretical" else ans_pts,
            "steps": [] if preferred_type == "theoretical" else steps,
            "partial_credit": False if preferred_type == "theoretical" else bool(steps),
            "criteria": [],
        },
        "crop_png": png_bytes,
    }]


def _split_by_expected_count(page_rows_pairs, expected_count: int) -> list[tuple[str, object]]:
    """Divide las páginas en exactamente `expected_count` bloques usando saltos verticales o franjas uniformes."""
    all_rows = []
    for p_idx, (page_image, rows) in enumerate(page_rows_pairs):
        for row in rows:
            all_rows.append((p_idx, page_image, row))

    if len(all_rows) >= expected_count >= 2:
        gaps = []
        for idx in range(len(all_rows) - 1):
            p_cur, _, r_cur = all_rows[idx]
            p_nxt, _, r_nxt = all_rows[idx + 1]
            gap = 10_000.0 + float(r_nxt.top) if p_nxt != p_cur else float(r_nxt.top - r_cur.bottom)
            gaps.append((gap, idx + 1))
        cut_indices = sorted(pos for _, pos in sorted(gaps, key=lambda item: (-item[0], item[1]))[:expected_count - 1])
        bounds = [0, *cut_indices, len(all_rows)]
        results = []
        for b_idx in range(len(bounds) - 1):
            slice_rows = all_rows[bounds[b_idx]:bounds[b_idx + 1]]
            by_page: dict[int, list] = {}
            page_map = {}
            for p_idx, page_image, row in slice_rows:
                by_page.setdefault(p_idx, []).append(row)
                page_map[p_idx] = page_image
            crops = []
            texts = []
            for p_idx in sorted(by_page):
                p_img = page_map[p_idx]
                p_rows = by_page[p_idx]
                top = max(0, int(p_rows[0].top - 14))
                bottom = min(p_img.height, max(top + 24, int(p_rows[-1].bottom + 18)))
                crops.append(p_img.crop((0, top, p_img.width, bottom)))
                texts.extend(written_line(r) for r in p_rows if written_line(r))
            results.append(("\n".join(texts).strip(), _stack_crops(crops)))
        return results

    # Respaldo geométrico: repartir equitativamente las páginas en `expected_count` franjas.
    total_height = sum(img.height for img, _ in page_rows_pairs)
    if total_height <= 0:
        return []
    combined = _stack_crops([img for img, _ in page_rows_pairs])
    step = combined.height / expected_count
    results = []
    for i in range(expected_count):
        top = max(0, int(i * step - (10 if i > 0 else 0)))
        bottom = min(combined.height, max(top + 24, int((i + 1) * step + (10 if i + 1 < expected_count else 0))))
        crop = combined.crop((0, top, combined.width, bottom))
        rows = list(read_lines(crop, analyze_layout=True)) or list(read_writing_lines(crop))
        text = "\n".join(written_line(r) for r in rows if written_line(r)).strip()
        results.append((text, crop))
    return results


def _extract_reference_pages(page_images, expected_count: int | None = None) -> list[dict]:
    from PIL import ImageOps

    raw_pages = list(page_images)
    if not raw_pages:
        raise ValueError("El archivo no contiene páginas o imágenes válidas.")

    page_rows_pairs = []
    merged_blocks: list[tuple[int | None, list[str], list]] = []
    for page_image in raw_pages:
        rows = list(read_lines(page_image, analyze_layout=True))
        if not rows:
            rows = list(read_writing_lines(page_image))
        if not rows:
            contrast = ImageOps.autocontrast(page_image.convert("L"), cutoff=1)
            rows = list(read_lines(contrast, analyze_layout=True)) or list(read_writing_lines(contrast))
        page_rows_pairs.append((page_image, rows or []))
        if not rows:
            continue
        for num, text, crop in _split_page_blocks(page_image, rows):
            if num is None and merged_blocks:
                prev_num, prev_texts, prev_crops = merged_blocks[-1]
                prev_texts.append(text)
                prev_crops.append(crop)
            else:
                merged_blocks.append((num, [text], [crop]))

    if expected_count is not None and expected_count >= 1 and len(merged_blocks) != expected_count:
        forced = _split_by_expected_count(page_rows_pairs, expected_count)
        extracted = []
        for idx, (text, crop) in enumerate(forced):
            if text:
                extracted.extend(_draft_from_block_text(text, crop, preferred_type="auto")[:1])
            else:
                extracted.append({
                    "statement": f"Pregunta {idx + 1} (completar enunciado)",
                    "question_type": "open_response",
                    "expected_answer": "Por completar",
                    "max_score": 1.0,
                    "rubric": {"problem": "", "answer_points": 1.0, "steps": [], "partial_credit": False, "criteria": []},
                    "crop_png": _crop_to_png_bytes(crop),
                })
        return extracted

    if not merged_blocks:
        return [{
            "statement": f"Pregunta {idx + 1} (completar enunciado)",
            "question_type": "open_response",
            "expected_answer": "Por completar",
            "max_score": 1.0,
            "rubric": {"problem": "", "answer_points": 1.0, "steps": [], "partial_credit": False, "criteria": []},
            "crop_png": _crop_to_png_bytes(img),
        } for idx, img in enumerate(raw_pages)]

    extracted = []
    for _, texts, crops in merged_blocks:
        combined_text = "\n".join(t for t in texts if t).strip()
        combined_crop = _stack_crops(crops)
        extracted.extend(_draft_from_block_text(combined_text, combined_crop, preferred_type="auto"))
    return extracted


def _images_to_pdf_bytes(page_images) -> bytes:
    import io
    buf = io.BytesIO()
    first, rest = page_images[0], page_images[1:]
    first.save(buf, format="PDF", save_all=True, append_images=rest)
    return buf.getvalue()


def extract_reference_pdf(pdf_file, expected_count: int | None = None) -> list[dict]:
    return _extract_reference_pages(pages(pdf_file, "application/pdf"), expected_count=expected_count)


def extract_reference_image(image_file, mime: str, expected_count: int | None = None) -> tuple[list[dict], bytes]:
    imgs = [next(pages(image_file, mime))]
    return _extract_reference_pages(imgs, expected_count=expected_count), _images_to_pdf_bytes(imgs)


def extract_reference_zip(zip_file, expected_count: int | None = None) -> tuple[list[dict], bytes]:
    import io
    import zipfile

    def natural_key(name: str):
        return [int(part) if part.isdigit() else part.casefold() for part in re.split(r"(\d+)", name)]

    with zipfile.ZipFile(zip_file) as archive:
        names = [
            info.filename for info in archive.infolist()
            if not info.is_dir()
            and not info.filename.startswith("__MACOSX/")
            and not Path(info.filename).name.startswith(".")
            and Path(info.filename).suffix.lower() in {".png", ".jpg", ".jpeg"}
        ]
        names.sort(key=natural_key)
        if not names:
            raise ValueError("El archivo ZIP no contiene imágenes PNG o JPG.")
        if len(names) > 30:
            raise ValueError("El archivo ZIP supera el máximo de 30 imágenes.")
        imgs = []
        for name in names:
            ext = Path(name).suffix.lower()
            mime = "image/png" if ext == ".png" else "image/jpeg"
            raw = archive.read(name)
            imgs.append(next(pages(io.BytesIO(raw), mime)))
    return _extract_reference_pages(imgs, expected_count=expected_count), _images_to_pdf_bytes(imgs)


def analyze_reference_image_bytes(image_bytes: bytes, mime: str, current_type: str) -> dict:
    import io
    image = next(pages(io.BytesIO(image_bytes), mime))
    rows = read_lines(image, analyze_layout=True)
    text = "\n".join(written_line(r) for r in rows if written_line(r)).strip()
    if not text:
        raise ValueError("No se detectó texto legible en la imagen de referencia.")
    preferred = "theoretical" if current_type == "theoretical" else "auto"
    drafts = _draft_from_block_text(text, image, preferred_type=preferred)
    return drafts[0]
