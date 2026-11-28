"""Transcripción local de entregas numeradas. El docente confirma la notación."""
from collections import defaultdict
from contextlib import closing
from functools import lru_cache
import re
from threading import Lock

from .schemas import OCRAnswer, OCRResult


_engine_lock = Lock()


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


def _group_rows(boxes):
    rows = []
    for box, text, confidence in sorted(boxes or [], key=lambda b: min(p[1] for p in b[0])):
        left, right = min(p[0] for p in box), max(p[0] for p in box)
        top, bottom = min(p[1] for p in box), max(p[1] for p in box)
        height = max(1, bottom - top)
        best_row = None
        best_distance = float("inf")
        for row in rows:
            overlap = max(0, min(bottom, row["bottom"]) - max(top, row["top"]))
            overlap_ratio = overlap / max(1, min(height, row["height"]))
            baseline_distance = abs(bottom - row["bottom"])
            center_distance = abs((top + bottom) / 2 - row["center"])
            # Baseline comparison keeps superscripts with their expression, but
            # the gap limit prevents merging adjacent notebook lines.
            same_line = (overlap_ratio >= 0.28 or
                         baseline_distance <= max(height, row["height"]) * 0.62 or
                         center_distance <= max(height, row["height"]) * 0.48)
            distance = min(baseline_distance, center_distance)
            if same_line and distance < best_distance:
                best_row, best_distance = row, distance
        if best_row is None:
            rows.append({"top": top, "bottom": bottom, "height": height,
                         "center": (top + bottom) / 2, "parts": []})
            best_row = rows[-1]
        best_row["parts"].append((left, text, confidence))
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
                blocks[current].append((line.strip(), min(score for _, _, score in parts)))
    answers = []
    for position, lines in blocks.items():
        answers.append(OCRAnswer(question_id=numbers[position], text="\n".join(t for t, _ in lines)[:2000],
                                 confidence=min(conf for _, conf in lines), ambiguous=position in uncertain))
    return OCRResult(answers=answers)
