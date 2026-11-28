import os
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase, skipUnless
from unittest.mock import patch
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url

from backend.app.config import Settings, get_settings
from backend.app.findings import PERFECT_SQUARE_SKILL, perfect_square_finding
from backend.app.grading import equivalent, grade
from backend.app.main import create_app
from backend.app.local_ocr import _group_rows, extract, format_formula, rendered_line
from backend.app.models import Base, Question, Submission
from backend.app.database import database
from backend.app.schemas import FindingProposal, FindingProposals, OCRAnswer, OCRResult
from database.init_demo import COURSE_ID, seed


class OCRTests(TestCase):
    def test_accepts_numbered_answers_when_ocr_omits_space(self):
        questions = [SimpleNamespace(id=uuid4(), position=i) for i in (1, 2)]
        page = SimpleNamespace(width=1000)
        rows = [[(70, line, 0.95)] for line in ("1)20", "24", "2) 30", "35.0")]
        with patch("backend.app.local_ocr.pages", return_value=[page]), patch(
            "backend.app.local_ocr.read_lines", return_value=rows
        ):
            answers = extract(None, "image/png", questions).answers
        self.assertEqual([answer.question_id for answer in answers], [q.id for q in questions])
        self.assertEqual([answer.text for answer in answers], ["20\n24", "30\n35.0"])

    def test_accepts_parenthesized_and_circled_exercise_markers_like_hme100k(self):
        questions = [SimpleNamespace(id=uuid4(), position=i) for i in (1, 2)]
        page = SimpleNamespace(width=1000)
        rows_circled = [[(70, line, 0.95)] for line in ("(1) 2x = 6", "x = 3", "② 5/6")]
        with patch("backend.app.local_ocr.pages", return_value=[page]), patch(
            "backend.app.local_ocr.read_lines", return_value=rows_circled
        ):
            answers = extract(None, "image/png", questions).answers
        self.assertEqual([answer.question_id for answer in answers], [q.id for q in questions])
        self.assertEqual([answer.text for answer in answers], ["2x=6\nx=3", "5/6"])

    def test_places_raised_digit_on_the_expressions_own_line(self):
        def fragment(left, top, right, bottom, text):
            return ([(left, top), (right, top), (right, bottom), (left, bottom)], text, 0.94)

        detected = [
            fragment(155, 473, 793, 611, "x² + 2（3)x + 3²"),
            fragment(462, 663, 487, 693, "2"),
            fragment(157, 664, 469, 808, "(x + 3)"),
            fragment(160, 870, 183, 981, "2"),
        ]
        lines = [format_formula(rendered_line(row)) for row in _group_rows(detected)]
        self.assertEqual(lines, ["x²+2(3)x+3²", "(x+3)²", "2"])
        self.assertEqual(format_formula("Resultado:   x + 3"), "Resultado: x + 3")
        self.assertEqual(format_formula("20   24"), "20 24")


class FindingRulesTests(TestCase):
    def test_conjugate_factors_and_unverified_steps_are_distinguished(self):
        question = Question(
            id=uuid4(), skill="general", statement="Factoriza el trinomio cuadrado perfecto.", question_type="expression",
            expected_answer="（x+3)²", max_score=20, rubric={"problem": "x²+6x+9"},
        )
        wrong = perfect_square_finding(question, "x²+6x+9\n(x+3)(x-3)", "resultado_no_equivalente")
        partial = perfect_square_finding(question, "x²+6x+9\n(x+3)²", "procedimiento_incompleto")
        self.assertEqual(wrong.concept_id, PERFECT_SQUARE_SKILL)
        self.assertEqual(wrong.step, "(x+3)(x-3)")
        self.assertIn("x^2 - 9", wrong.observed_issue)
        self.assertGreaterEqual(wrong.confidence, 0.75)
        self.assertIn("La respuesta final coincide", partial.observed_issue)
        self.assertLess(partial.confidence, 0.75)


class MathTests(TestCase):
    def test_exact_equivalence_and_bounded_input(self):
        self.assertIs(equivalent("2 = 6 - x", "x = 4"), True)
        self.assertIs(equivalent("0.5 + 1/3", "5/6"), True)
        self.assertIs(equivalent("3(x + 2)", "3x + 6"), True)
        self.assertIs(equivalent("3x + 2", "3x + 6"), False)
        self.assertIsNone(equivalent("x/x", "1"))
        self.assertIsNone(equivalent("x^1000000", "1"))

    def test_rubric_partial_credit_and_ambiguity(self):
        question = Question(question_type="numeric", expected_answer="5/6", max_score=2,
                            rubric={"partial_credit": True, "criteria": [
                                {"label": "Denominador común", "expected_step": "3/6 + 2/6", "points": 0.5},
                            ]})
        outcome = grade(question, "3/6 + 2/6\n4/6")
        self.assertEqual(outcome.score, 0.5)
        self.assertEqual(outcome.criteria_results[0].evidence, "3/6 + 2/6")
        self.assertIsNone(grade(question, "?", ambiguous=True).score)
        self.assertEqual(grade(question, "5/6").score, 1.5)

    def test_readable_error_is_graded_and_unclear_answer_requires_review(self):
        question = Question(question_type="equation", expected_answer="x = 3", max_score=2, rubric={})
        wrong = grade(question, "Respuesta final: 4")
        self.assertEqual(wrong.score, 0)
        self.assertFalse(wrong.review_required)
        self.assertEqual(grade(question, "Respuesta final: 3").score, 2)
        for text in ("x = ?", "x ="):
            with self.subTest(text=text):
                unresolved = grade(question, text)
                self.assertIsNone(unresolved.score)
                self.assertTrue(unresolved.review_required)

    def test_weighted_antiderivative_matches_equivalent_answer_and_procedure(self):
        question = Question(question_type="numeric", expected_answer="(x^2+1)^3/3+C", max_score=5,
                            rubric={"answer_points": 3, "steps": [
                                "u=x^2+1, du=2x dx", "∫ u^2 du", "(x^2+1)^3/3+C",
                            ]})
        procedure = "u=x²+1; du=2x dx\n∫ u² du\n"
        self.assertEqual(grade(question, procedure + "x^6/3+x^4+x^2+C").score, 5)
        self.assertEqual(grade(question, procedure + "x^6/3+x^4+x^2").score, 2)
        self.assertIsNone(grade(question, procedure + "x^6/3+x^4+x^2+C", ambiguous=True).score)

    def test_modeling_distinguishes_equation_from_solution(self):
        question = Question(question_type="modeling", expected_answer="2x + 3 = 11",
                            max_score=2, rubric={})
        self.assertEqual(grade(question, "11 = 3 + 2x").score, 2)
        self.assertEqual(grade(question, "x = 4").score, 0)

    def test_hme100k_latex_chained_equalities_and_quadratics(self):
        self.assertIs(equivalent(r"1 0 \times ( x + 5 )", "10x + 50"), True)
        self.assertIs(equivalent(r"\frac { 5 } { 7 } x + 5", "(5/7)x + 5"), True)
        self.assertIs(equivalent(r"x ^ { 2 } - 3 x + 2 = 0", "(x-1)(x-2)=0"), True)
        self.assertIs(equivalent(r"2 0 \%", r"\frac { 1 } { 5 }"), True)

        frac_q = Question(question_type="numeric", expected_answer="5/6", max_score=2, rubric={})
        self.assertEqual(grade(frac_q, r"\frac{1}{2} + \frac{1}{3} = \frac{3}{6} + \frac{2}{6} = \frac{5}{6}").score, 2)

        lin_q = Question(question_type="equation", expected_answer="x = 3", max_score=2, rubric={})
        self.assertEqual(grade(lin_q, r"2x + 4 = 10 \Rightarrow 2x = 6 \Rightarrow x = 3").score, 2)

        quad_q = Question(question_type="equation", expected_answer="x = 2, x = 3", max_score=2, rubric={})
        self.assertEqual(grade(quad_q, "x^2 - 5x + 6 = 0\n(x-2)(x-3) = 0\nx - 2 = 0 o x - 3 = 0\nx = 2\nx = 3").score, 2)
        self.assertEqual(grade(quad_q, "x = 2 o x = 3").score, 2)
        self.assertEqual(grade(quad_q, "(x-2)(x-3) = 0").score, 2)
        self.assertEqual(grade(quad_q, "x = 2\nx = 5").score, 0)

        sqrt_q = Question(question_type="equation", expected_answer="x^2 = 9", max_score=2, rubric={})
        self.assertEqual(grade(sqrt_q, r"x = \pm 3").score, 2)


@skipUnless(os.getenv("TEST_DATABASE_URL"), "Configura TEST_DATABASE_URL para probar con PostgreSQL.")
class PostgresFlowTests(TestCase):
    @classmethod
    def setUpClass(cls):
        url = make_url(os.environ["TEST_DATABASE_URL"])
        if url.get_backend_name() != "postgresql":
            raise ValueError("TEST_DATABASE_URL debe apuntar a PostgreSQL.")
        admin = create_engine(url.set(drivername="postgresql+psycopg"))
        cls.addClassCleanup(admin.dispose)
        schema = "test_fallaraiz_" + uuid4().hex
        with admin.begin() as connection:
            connection.exec_driver_sql(f'CREATE SCHEMA "{schema}"')

        def clean_schema():
            with admin.begin() as connection:
                connection.exec_driver_sql(f'DROP SCHEMA "{schema}" CASCADE')
        cls.addClassCleanup(clean_schema)

        uploads = TemporaryDirectory()
        cls.addClassCleanup(uploads.cleanup)
        cls.internal_token = "test-internal-token-for-local-testing"
        cls.teacher_token = "test-teacher-token-for-local-testing"
        test_env = {
            "DATABASE_URL": url.set(query=dict(url.query) | {"options": f"-csearch_path={schema}"})
                               .render_as_string(hide_password=False),
            "APP_ENV": "test", "LOCAL_UPLOAD_DIR": uploads.name, "DEMO_MOCK_AI": "true",
            "N8N_WEBHOOK_URL": "", "INTERNAL_API_TOKEN": cls.internal_token, "DEMO_API_TOKEN": cls.teacher_token,
        }
        cls.enterClassContext(patch.dict(os.environ, test_env))
        get_settings.cache_clear()
        cls.addClassCleanup(get_settings.cache_clear)
        cls.factory = database(get_settings())
        cls.addClassCleanup(cls.factory.kw["bind"].dispose)
        with cls.factory.begin() as session:
            Base.metadata.create_all(session.connection())
            cls.baseline, cls.followup = map(str, seed(session))
            assert (cls.baseline, cls.followup) == tuple(map(str, seed(session)))
        cls.client = cls.enterClassContext(TestClient(create_app()))
        cls.auth = {"Authorization": f"Bearer {cls.teacher_token}"}

    def request(self, method, path, expected=200, **kwargs):
        result = self.client.request(method, "/api" + path, headers=self.auth, **kwargs)
        self.assertEqual(result.status_code, expected, result.text[:500])
        return result.json() if expected != 204 else None

    def typed(self, assessment_id, student_id, values):
        exam = self.request("GET", f"/assessments/{assessment_id}")
        answers = [{"question_id": q["id"], "text": text} for q, text in zip(exam["questions"], values, strict=True)]
        return self.request("POST", "/submissions", 202, json={
            "assessment_id": assessment_id, "student_id": student_id, "answers": answers,
        })

    def test_readiness_reports_an_uninitialized_database(self):
        self.assertEqual(self.client.get("/health/ready").status_code, 200)
        url = make_url(get_settings().database_url)
        empty_url = url.set(query=dict(url.query) | {"options": f"-csearch_path=missing_{uuid4().hex}"}).render_as_string(
            hide_password=False
        )
        uninitialized = Settings(database_url=empty_url)
        self.addCleanup(database(uninitialized).kw["bind"].dispose)
        with patch("backend.app.database.get_settings", return_value=uninitialized):
            self.assertEqual(self.client.get("/health").status_code, 200)
            readiness = self.client.get("/health/ready")
            courses = self.client.get("/api/classes", headers=self.auth)
        self.assertEqual(readiness.status_code, 503)
        self.assertEqual(courses.status_code, 503)
        self.assertIn("database.init_demo --seed", readiness.json()["detail"])
        self.assertEqual(courses.json(), readiness.json())

    def test_cycle_and_paired_comparison(self):
        initial = self.typed(self.baseline, "est-01", ["x=3", "1/2+1/3=2/5", "3x+2", "11 = 2x + 3"])
        initial_analysis = self.request("GET", f'/submissions/{initial["id"]}/analysis')
        self.assertEqual(initial_analysis["submission"]["processing_status"], "completed")
        self.assertEqual(initial_analysis["total_score"], 4)
        self.assertEqual(initial_analysis["max_score"], 8)
        self.typed(self.baseline, "est-02", ["2x=6; x=3", "1/2+1/3=2/5", "3x+6", "2x+3=11"])
        self.assertEqual(self.request("GET", f"/assessments/{self.baseline}/groups"), [])

        findings = self.request("GET", f"/assessments/{self.baseline}/findings")
        relevant = [item for item in findings if item["student_id"] in {"est-01", "est-02"}]
        self.assertEqual(len(relevant), 5)
        for finding in relevant:
            if finding["finding_type"] == "additional_prerequisite_gap":
                self.assertEqual(finding["evidence"]["step"], "1/2+1/3=2/5")
                self.assertEqual(finding["concept_id"], "fracciones_equivalentes")
            self.assertEqual(finding["status"], "pending_review")
            self.request("PATCH", f'/findings/{finding["id"]}/decision',
                         json={"status": "accepted", "note": "Verificado con un segundo ejercicio."})

        groups = self.request("GET", f"/assessments/{self.baseline}/groups")
        prerequisite = next(item for item in groups if item["skill_id"] == "fracciones_equivalentes")
        self.assertEqual(prerequisite["student_ids"], ["est-01", "est-02"])
        self.assertEqual(prerequisite["evidence_count"], 2)
        self.assertGreaterEqual(sum("est-01" in item["student_ids"] for item in groups), 2)
        self.request("PATCH", f'/groups/{prerequisite["id"]}/decision', json={"status": "approved"})

        for _ in range(2):
            self.request("POST", f"/assessments/{self.baseline}/recommendations/generate", 202)
        recommendations = self.request("GET", f"/assessments/{self.baseline}/recommendations")
        self.assertEqual(len(recommendations), 1)
        recommendation, = recommendations
        self.assertEqual(recommendation["status"], "proposed")
        intervention = {"recommendation_id": recommendation["id"], "date_applied": "2026-11-27",
                        "notes": "Se aplicó práctica guiada.", "participant_ids": ["est-01"]}
        self.request("POST", "/interventions", 409, json=intervention)
        self.request("POST", f'/recommendations/{recommendation["id"]}/approve')
        self.request("POST", "/interventions", 201, json=intervention)

        self.typed(self.followup, "est-01", ["x=5", "7/12", "4x+12", "3x-2=10"])
        progress = self.request("GET", f"/assessments/{self.baseline}/comparison?followup={self.followup}")
        self.assertEqual(progress["comparability"], "equivalent_skills")
        fractions = next(item for item in progress["skills"] if item["skill"] == "suma_fracciones")
        self.assertEqual(fractions, {"skill": "suma_fracciones", "baseline_pct": 0, "followup_pct": 100,
                                     "delta_pp": 100, "matched_students": 1})
        self.assertEqual(progress["groups"][0]["group_id"], prerequisite["id"])

    def test_file_review_and_failure_retry(self):
        exam = self.request("GET", f"/assessments/{self.baseline}")
        answers = OCRResult(answers=[OCRAnswer(question_id=q["id"], text=text, confidence=confidence, ambiguous=False)
                                     for q, text, confidence in zip(exam["questions"],
                                         ["x=3", "5/6", "3x+6", "2x+3=11"], [0.9, 0.4, 0.9, 0.9], strict=True)])
        png = b"\x89PNG\r\n\x1a\n"
        data = {"assessment_id": self.baseline, "student_id": "est-03"}
        self.request("POST", "/submissions", 415, files={"file": ("prueba.png", b"fake", "image/png")}, data=data)
        with patch("backend.app.provider.extract", side_effect=RuntimeError("provider offline")):
            item = self.request("POST", "/submissions", 202, files={"file": ("prueba.png", png, "image/png")}, data=data)
        item_id = item["id"]
        failure = self.request("GET", f"/submissions/{item_id}/analysis")
        self.assertEqual(failure["submission"]["processing_status"], "failed")
        self.assertEqual(self.client.get(item["file_url"]).status_code, 401)
        self.assertEqual(self.client.get(item["file_url"], headers=self.auth).content, png)
        with patch("backend.app.provider.extract", return_value=answers):
            self.request("POST", f"/submissions/{item_id}/retry", 202)
        result = self.request("GET", f"/submissions/{item_id}/analysis")
        self.assertEqual(result["submission"]["processing_status"], "needs_review")
        self.assertIsNone(result["total_score"])
        ambiguous = result["results"][1]
        self.assertEqual(ambiguous["recognized_text"], "5/6")
        self.assertIsNone(ambiguous["score"])
        self.request("POST", f'/analysis/{ambiguous["id"]}/review', json={"corrected_text": "5/6"})
        self.assertEqual(self.request("GET", f"/submissions/{item_id}/analysis")["total_score"], 8)

    def test_draft_publication_and_incompatible_level(self):
        suggestions = self.request("POST", "/skills/suggestions", json={"statement": "Calcula 1/2 + 1/3."})
        self.assertEqual(suggestions[0]["skill_id"], "suma_fracciones")
        self.assertEqual(suggestions[0]["prerequisites"][0]["id"], "fracciones_equivalentes")
        draft = self.request("POST", "/assessments", 201, json={
            "class_id": COURSE_ID, "title": "Borrador", "topic": "Aritmética", "level": "Bachillerato",
        })
        exam_id = draft["id"]
        self.request("POST", f"/assessments/{exam_id}/publish", 422)
        question = {"skill": "suma_fracciones", "statement": "Calcula 1/2 + 1/3.", "max_score": 2,
                    "expected_answer": "5/6", "question_type": "numeric"}
        q = self.request("POST", f"/assessments/{exam_id}/questions", 201, json=question)
        changed = self.request("PUT", f'/questions/{q["id"]}', json=question | {"max_score": 3})
        self.assertEqual(changed["rubric_version"], 2)
        self.request("POST", f"/assessments/{exam_id}/publish")
        self.request("PUT", f'/questions/{q["id"]}', 409, json=question)
        self.request("POST", f"/assessments/{exam_id}/reassessment-link", json={"baseline_assessment_id": self.baseline})
        progress = self.request("GET", f"/assessments/{self.baseline}/comparison?followup={exam_id}")
        self.assertEqual(progress["comparability"], "not_comparable")
        self.assertEqual(progress["skills"], [])

    def test_internal_retry_does_not_overwrite_completed_analysis(self):
        item = self.typed(self.baseline, "est-05", ["x=3", "5/6", "3x+6", "2x+3=11"])
        with self.factory() as session:
            attempt = session.get(Submission, UUID(item["id"])).attempt_id
        path = f'/api/internal/submissions/{item["id"]}/attempts/{attempt}'
        headers = {"x-internal-token": self.internal_token}
        self.assertEqual(self.client.post(path + "/run").status_code, 401)
        for action in ("/run", "/run", "/failed"):
            result = self.client.post(path + action, headers=headers)
            self.assertEqual(result.json(), {"processing_status": "completed"})
        self.assertEqual(len(self.request("GET", f'/submissions/{item["id"]}/analysis')["results"]), 4)

    def test_webhook_payload_and_callback_process_an_actual_pending_submission(self):
        settings = get_settings()
        with patch.object(settings, "n8n_webhook_url", "https://n8n.example.com/webhook"):
            with patch("backend.app.processing.n8n_dispatch") as dispatch:
                item = self.typed(self.followup, "est-02", ["x=5", "7/12", "4x+12", "3x-2=10"])
        _, action, body = dispatch.call_args.args
        self.assertEqual(action, "process-submission")
        self.assertEqual(set(body), {"submission_id", "attempt_id"})
        self.assertEqual(body["submission_id"], item["id"])
        self.assertEqual(self.request("GET", f'/submissions/{item["id"]}/analysis')
                         ["submission"]["processing_status"], "pending")
        result = self.client.post(f'/api/internal/submissions/{item["id"]}/attempts/{body["attempt_id"]}/run',
                                  headers={"x-internal-token": self.internal_token})
        self.assertEqual(result.json(), {"processing_status": "completed"})

    def test_rejects_model_proposals_with_invented_evidence_or_concept(self):
        exam_id = self.baseline
        exam = self.request("GET", f"/assessments/{exam_id}")
        target = exam["questions"][1]["id"]
        proposals = FindingProposals(findings=[
            FindingProposal(question_id=target, concept_id="fracciones_equivalentes", step="Paso inventado.",
                            observed_issue="Sin respaldo.", confidence=0.9),
            FindingProposal(question_id=target, concept_id="multiplicacion", step="1/2+1/3=2/5",
                            observed_issue="Relación no permitida.", confidence=0.9),
            FindingProposal(question_id=target, concept_id="fracciones_equivalentes", step="1/2+1/3=2/5",
                            observed_issue="La igualdad suma denominadores.", confidence=0.8),
        ])
        settings = get_settings()
        with patch.object(settings, "demo_mock_ai", False):
            with patch("backend.app.provider.hypothesize", return_value=proposals) as model:
                self.typed(exam_id, "est-04", ["x=3", "1/2+1/3=2/5", "3x+6", "2x+3=11"])
                model.assert_called_once()
        findings = self.request("GET", f"/assessments/{exam_id}/findings")
        additional = [item for item in findings if item["student_id"] == "est-04"
                      and item["finding_type"] == "additional_prerequisite_gap"]
        self.assertEqual(len(additional), 1)
        self.assertEqual(additional[0]["concept_id"], "fracciones_equivalentes")
