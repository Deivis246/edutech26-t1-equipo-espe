from io import BytesIO
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

from PIL import Image

from backend.app.config import Settings
from backend.app.grading import grade
from backend.app.local_ocr import extract
from backend.app.models import Question
from backend.app.processing import grade_file_answer


class TheoreticalTests(TestCase):
    def test_compares_text_preserving_accents_case_and_punctuation(self):
        question = Question(question_type="theoretical", expected_answer="¿Qué es?", max_score=3)
        self.assertEqual(grade(question, "  ¿Que\u0301\n  es? ").score, 3)
        for answer in ("¿Que es?", "¿qué es?", "¿Qué es!", "¿Qué es? No sé.", ""):
            with self.subTest(answer=answer):
                result = grade(question, answer)
                self.assertEqual(result.score, 0)
                self.assertFalse(result.review_required)

    def test_disagreeing_ocr_readings_go_to_review(self):
        question = Question(id=uuid4(), position=1, statement="¿Qué produce?", question_type="theoretical",
                            expected_answer="Oxígeno.", max_score=2)
        image = Image.new("RGB", (300, 100), "white")
        with BytesIO() as photo:
            image.save(photo, format="PNG")
            photo.seek(0)
            with patch("backend.app.local_ocr.read_writing_lines", side_effect=[
                [[(20, "1) Oxígeno.", .99)]], [[(20, "1) Oxigeno.", .99)]],
            ]), patch("backend.app.local_ocr.read_lines", side_effect=AssertionError("OCR matemático innecesario")):
                answer, = extract(photo, "image/png", [question]).answers
        self.assertTrue(answer.ambiguous)
        self.assertTrue(grade_file_answer(Settings(_env_file=None), question, answer).review_required)

    def test_real_photo_uses_both_graders_and_preserves_written_text(self):
        photo = Path(__file__).parent / "fixtures" / "mixed-submission-writing.png"
        questions = [Question(id=uuid4(), position=position, statement="Pregunta de prueba", question_type=kind,
                              expected_answer=expected, max_score=2, rubric={})
                     for position, (kind, expected) in enumerate([
                         ("theoretical", "La fotosíntesis produce oxígeno."), ("numeric", "4"),
                         ("theoretical", "El agua es líquida."), ("theoretical", "¿Qué cambia? Cambia la energía."),
                     ], 1)]
        answers = extract(photo, "image/png", questions).answers
        self.assertEqual([answer.question_id for answer in answers], [question.id for question in questions])
        self.assertEqual(answers[0].text, "La fotosíntesis produce\noxígeno.")
        self.assertEqual(answers[3].text, "¿Qué cambia? Cambia la energía.")
        settings = Settings(_env_file=None)
        scores = [grade_file_answer(settings, question, answer).score
                  for question, answer in zip(questions, answers, strict=True)]
        self.assertEqual(scores, [2, 2, 0, 2])

    def test_missing_number_or_failed_text_ocr_cannot_affect_math_score(self):
        writing = Question(id=uuid4(), position=1, statement="Explica el proceso.", question_type="theoretical",
                           expected_answer="Es un cambio físico.", max_score=2)
        math = Question(id=uuid4(), position=2, statement="Resuelve la operación.", question_type="numeric",
                        expected_answer="4", max_score=2, rubric={})
        settings = Settings(_env_file=None)
        for text_reader in ({"return_value": [[(20, "1) Es un cambio físico.", .99)]]},
                            {"side_effect": RuntimeError("Model unavailable")}):
            with self.subTest(text_reader=text_reader), BytesIO() as photo:
                Image.new("RGB", (300, 140), "white").save(photo, format="PNG")
                photo.seek(0)
                with patch("backend.app.local_ocr.read_lines", return_value=[[(20, "2) 2+2=4", .99)]]), \
                        patch("backend.app.local_ocr.read_writing_lines", **text_reader):
                    results = extract(photo, "image/png", [writing, math]).answers
                answers = {answer.question_id: answer for answer in results}
                self.assertTrue(grade_file_answer(settings, writing, answers.get(writing.id)).review_required)
                self.assertEqual(grade_file_answer(settings, math, answers[math.id]).score, 2)
