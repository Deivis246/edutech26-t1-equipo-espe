import os
from tempfile import TemporaryDirectory
from unittest import TestCase, skipUnless
from unittest.mock import patch
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url

from backend.app import provider
from backend.app.config import Settings, get_settings
from backend.app.database import database
from backend.app.main import create_app
from backend.app.models import Base
from backend.app.schemas import AssistantLLMResponse
from database.init_demo import COURSE_ID, seed


class ProviderFallbackTests(TestCase):
    def setUp(self):
        provider.clear_provider_cooldowns()

    def tearDown(self):
        provider.clear_provider_cooldowns()

    def test_falls_back_on_429_and_respects_cooldown(self):
        settings = Settings(
            app_env="test",
            gemini_api_key="test-gemini-placeholder",
            gemini_text_model="gemini-3.6-flash",
            gemini_fallback_models="gemini-2.5-flash",
            xai_api_key="test-xai-placeholder",
            xai_text_model="grok-3-mini",
            ai_text_chain="gemini,xai",
        )
        req = httpx.Request("POST", "https://generativelanguage.googleapis.com")
        resp_429 = httpx.Response(429, request=req)
        calls = []

        def fake_dispatch(_settings, name, model, *_args, **_kwargs):
            calls.append(f"{name}:{model}")
            if name == "gemini":
                raise httpx.HTTPStatusError("rate limited", request=req, response=resp_429)
            return '{"answer": "Resumen listo", "chart": null}'

        with patch("backend.app.provider._dispatch_text_provider", side_effect=fake_dispatch):
            result, used = provider.call_text_json_with_fallback(
                settings,
                "instrucciones",
                "{}",
                AssistantLLMResponse,
            )
            self.assertEqual(used, "xai:grok-3-mini")
            self.assertEqual(result.answer, "Resumen listo")
            self.assertEqual(
                calls,
                ["gemini:gemini-3.6-flash", "gemini:gemini-2.5-flash", "xai:grok-3-mini"],
            )

            calls.clear()
            _, used_second = provider.call_text_json_with_fallback(
                settings,
                "instrucciones",
                "{}",
                AssistantLLMResponse,
            )
            self.assertEqual(used_second, "xai:grok-3-mini")
            self.assertEqual(calls, ["xai:grok-3-mini"])


@skipUnless(os.getenv("TEST_DATABASE_URL"), "Configura TEST_DATABASE_URL para probar con PostgreSQL.")
class StudentsAndAssistantTests(TestCase):
    @classmethod
    def setUpClass(cls):
        url = make_url(os.environ["TEST_DATABASE_URL"])
        admin = create_engine(url.set(drivername="postgresql+psycopg"))
        cls.addClassCleanup(admin.dispose)
        schema = "test_features_" + uuid4().hex
        with admin.begin() as connection:
            connection.exec_driver_sql(f'CREATE SCHEMA "{schema}"')

        def clean_schema():
            with admin.begin() as connection:
                connection.exec_driver_sql(f'DROP SCHEMA "{schema}" CASCADE')

        cls.addClassCleanup(clean_schema)

        uploads = TemporaryDirectory()
        cls.addClassCleanup(uploads.cleanup)
        cls.teacher_token = "test-teacher-token-for-local-testing"
        test_env = {
            "DATABASE_URL": url.set(query=dict(url.query) | {"options": f"-csearch_path={schema}"})
            .render_as_string(hide_password=False),
            "APP_ENV": "test",
            "LOCAL_UPLOAD_DIR": uploads.name,
            "DEMO_MOCK_AI": "true",
            "N8N_WEBHOOK_URL": "",
            "INTERNAL_API_TOKEN": "test-internal-token-for-local-testing",
            "DEMO_API_TOKEN": cls.teacher_token,
        }
        cls.enterClassContext(patch.dict(os.environ, test_env))
        get_settings.cache_clear()
        cls.addClassCleanup(get_settings.cache_clear)
        cls.factory = database(get_settings())
        cls.addClassCleanup(cls.factory.kw["bind"].dispose)
        with cls.factory.begin() as session:
            Base.metadata.create_all(session.connection())
            cls.baseline, cls.followup = map(str, seed(session))
        cls.client = cls.enterClassContext(TestClient(create_app()))
        cls.auth = {"Authorization": f"Bearer {cls.teacher_token}"}

    def request(self, method, path, expected=200, **kwargs):
        result = self.client.request(method, "/api" + path, headers=self.auth, **kwargs)
        self.assertEqual(result.status_code, expected, result.text[:500])
        return result.json() if expected != 204 else None

    def test_student_crud_soft_delete_overview_groups_and_rag(self):
        # Crear estudiante con segundo nombre y segundo apellido opcionales
        created = self.request(
            "POST",
            f"/classes/{COURSE_ID}/students",
            201,
            json={"nombre1": "Elena", "nombre2": "", "apellido1": "Vargas", "apellido2": ""},
        )
        self.assertEqual(created["display_name"], "Elena Vargas")
        self.assertTrue(created["active"])

        # Editar estudiante
        updated = self.request(
            "PUT",
            f'/students/{created["id"]}',
            200,
            json={"nombre1": "Elena", "nombre2": "Sofía", "apellido1": "Vargas", "apellido2": "Mora"},
        )
        self.assertEqual(updated["display_name"], "Elena Sofía Vargas Mora")

        # Eliminar estudiante sin entregas -> 204
        self.request("DELETE", f'/students/{created["id"]}', 204)

        # Enviar entregas para est-01 y est-02 con error común en fracciones
        exam = self.request("GET", f"/assessments/{self.baseline}")
        for sid in ("est-01", "est-02"):
            answers = [
                {"question_id": q["id"], "text": val}
                for q, val in zip(exam["questions"], ["x=3", "1/2+1/3=2/5", "3x+6", "2x+3=11"], strict=True)
            ]
            self.request(
                "POST",
                "/submissions",
                202,
                json={"assessment_id": self.baseline, "student_id": sid, "answers": answers},
            )

        # Bloquear eliminación física si tiene entregas -> 409, y permitir desactivar/reactivar
        self.request("DELETE", "/students/est-01", 409)
        deactivated = self.request("PATCH", "/students/est-01/status", 200, json={"active": False})
        self.assertFalse(deactivated["active"])

        active_only = self.request("GET", f"/classes/{COURSE_ID}/students?include_inactive=false")
        self.assertFalse(any(item["id"] == "est-01" for item in active_only))
        reactivated = self.request("PATCH", "/students/est-01/status", 200, json={"active": True})
        self.assertTrue(reactivated["active"])

        # Avance individual
        overview = self.request("GET", "/students/est-01/overview")
        self.assertEqual(overview["student"]["id"], "est-01")
        self.assertEqual(overview["completed_submissions"], 1)
        self.assertGreater(overview["average_pct"], 0)
        self.assertTrue(len(overview["skills"]) >= 1)

        # Grupos del curso
        groups = self.request("GET", f"/classes/{COURSE_ID}/groups")
        self.assertTrue(any(g["skill_id"] == "fracciones_equivalentes" for g in groups))
        target_group = next(g for g in groups if g["skill_id"] == "fracciones_equivalentes")
        self.assertEqual({m["id"] for m in target_group["members"]}, {"est-01", "est-02"})

        # Asistente RAG con gráfica y eco de input_mode
        text_reply = self.request(
            "POST",
            "/assistant/chat",
            200,
            json={
                "class_id": COURSE_ID,
                "message": "Muéstrame una gráfica de dominio por habilidad",
                "history": [],
                "input_mode": "text",
            },
        )
        self.assertEqual(text_reply["input_mode"], "text")
        self.assertIsNotNone(text_reply["chart"])
        self.assertEqual(text_reply["chart"]["type"], "bar")
        self.assertTrue(len(text_reply["chart"]["labels"]) >= 1)

        voice_reply = self.request(
            "POST",
            "/assistant/chat",
            200,
            json={
                "class_id": COURSE_ID,
                "student_id": "est-01",
                "message": "¿Cómo va este estudiante?",
                "history": [],
                "input_mode": "voice",
            },
        )
        self.assertEqual(voice_reply["input_mode"], "voice")
        self.assertIn("Ana", voice_reply["answer"])
