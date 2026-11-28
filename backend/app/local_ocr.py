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
    with _engine_lock:
        boxes, _ = engine()(image)
    rows = []
    for box, text, confidence in sorted(boxes or [], key=lambda b: min(p[1] for p in b[0])):
        top = min(p[1] for p in box)
        height = max(p[1] for p in box) - top
        middle = top + height / 2
        if not rows or abs(rows[-1][0] - middle) > max(5, height * 0.55):
            rows.append((middle, []))
        rows[-1][1].append((min(p[0] for p in box), text, confidence))
    for _, parts in rows:
        parts.sort()
        yield parts


def rendered_line(parts):
    return " ".join(text for _, text, _ in parts)


def transcribe_photo(file, mime):
    image = next(pages(file, mime))
    return "\n".join(rendered_line(parts) for parts in read_lines(image)).strip()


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
            marker = re.match(r"^\s*(\d{1,2})\s*(?:[)）：:]|\.(?!\d))\s*(.*)$", line)
            inferred = False
            # A bare left-hand number next to text can be a misread question label.
            if not marker and len(parts) > 1 and first.isdigit() and left < image.width * .14:
                marker = re.match(r"^(\d{1,2})\s+(.+)$", line)
                inferred = marker is not None
            if marker and int(marker[1]) in numbers:
                current = int(marker[1])
                if inferred or current in seen_markers:
                    uncertain.add(current)
                seen_markers.add(current)
                line = marker[2]
            if current in numbers and line.strip():
                blocks[current].append((line.strip(), min(score for _, _, score in parts)))
    answers = []
    for position, lines in blocks.items():
        answers.append(OCRAnswer(question_id=numbers[position], text="\n".join(t for t, _ in lines)[:2000],
                                 confidence=min(conf for _, conf in lines), ambiguous=position in uncertain))
    return OCRResult(answers=answers)
