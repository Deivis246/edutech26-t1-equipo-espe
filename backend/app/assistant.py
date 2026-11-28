import io
import json
import logging
from collections import defaultdict

import edge_tts
import httpx
from fastapi import APIRouter, HTTPException, UploadFile
from fastapi.responses import Response
from gtts import gTTS
from pydantic import BaseModel
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from . import provider
from .assessments import Config, DB, get_or_404
from .comparison import compare
from .models import Analysis, Assessment, Concept, Course, Finding, Student, Submission
from .schemas import (
    AssistantChart, AssistantChatRequest, AssistantChatResponse, AssistantLLMResponse, ChartSeries,
)
from .students_overview import build_student_overview, class_groups


logger = logging.getLogger(__name__)
router = APIRouter(tags=["asistente RAG"])

ASSISTANT_JSON_SCHEMA = {
    "type": "object",
    "properties": {
        "answer": {"type": "string"},
        "chart": {
            "type": ["object", "null"],
            "properties": {
                "type": {"type": "string", "enum": ["bar", "grouped_bar", "line"]},
                "title": {"type": "string"},
                "subtitle": {"type": ["string", "null"]},
                "unit": {"type": "string"},
                "labels": {"type": "array", "items": {"type": "string"}},
                "series": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "name": {"type": "string"},
                            "values": {"type": "array", "items": {"type": "number"}},
                        },
                        "required": ["name", "values"],
                        "additionalProperties": False,
                    },
                },
            },
            "required": ["type", "title", "unit", "labels", "series"],
            "additionalProperties": False,
        },
    },
    "required": ["answer", "chart"],
    "additionalProperties": False,
}

CHART_KEYWORDS = (
    "grafica", "gráfica", "grafico", "gráfico", "chart", "barras", "linea", "línea",
    "compara", "comparativa", "evolucion", "evolución", "tendencia", "visual", "muestra",
)


def build_rag_context(db, class_id: str, student_id: str | None = None) -> dict:
    course = get_or_404(db, Course, class_id)
    students = db.scalars(
        select(Student).where(Student.class_id == class_id).order_by(Student.apellido1, Student.nombre1, Student.id)
    ).all()
    student_map = {s.id: s for s in students}
    assessments = db.scalars(
        select(Assessment).where(Assessment.class_id == class_id).order_by(Assessment.created_at.desc())
    ).all()
    assessment_ids = [a.id for a in assessments]
    concepts = {c.id: c.name for c in db.scalars(select(Concept)).all()}

    submissions = (
        db.scalars(select(Submission).where(Submission.assessment_id.in_(assessment_ids))).all()
        if assessment_ids
        else []
    )
    sub_ids = [s.id for s in submissions]
    analyses = (
        db.scalars(select(Analysis).where(Analysis.submission_id.in_(sub_ids))).all()
        if sub_ids
        else []
    )

    sub_by_student: dict[str, list[Submission]] = defaultdict(list)
    for sub in submissions:
        sub_by_student[sub.student_id].append(sub)

    analyses_by_sub: dict = defaultdict(list)
    for analysis in analyses:
        analyses_by_sub[analysis.submission_id].append(analysis)

    student_rows = []
    for st in students:
        st_subs = sub_by_student.get(st.id, [])
        pcts: list[float] = []
        for sub in st_subs:
            rows = analyses_by_sub.get(sub.id, [])
            if (
                sub.processing_status == "completed"
                and rows
                and not any(a.review_required or a.score is None for a in rows)
            ):
                max_s = sum(a.max_score for a in rows)
                if max_s > 0:
                    earned_s = sum(a.score for a in rows if a.score is not None)
                    pcts.append(round((earned_s / max_s) * 100, 1))
        student_rows.append({
            "id": st.id,
            "name": st.display_name,
            "active": st.active,
            "submissions_count": len(st_subs),
            "completed_count": sum(1 for sub in st_subs if sub.processing_status == "completed"),
            "average_pct": round(sum(pcts) / len(pcts), 1) if pcts else None,
        })

    skill_totals: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0, 0])
    for analysis in analyses:
        if not analysis.review_required and analysis.score is not None and analysis.max_score > 0:
            entry = skill_totals[analysis.skill]
            entry[0] += analysis.score
            entry[1] += analysis.max_score
            entry[2] += 1

    skills_summary = []
    for skill_id in sorted(skill_totals):
        earned, total_max, attempts = skill_totals[skill_id]
        skills_summary.append({
            "skill_id": skill_id,
            "skill_name": concepts.get(skill_id, skill_id),
            "average_pct": round((earned / total_max) * 100, 1) if total_max > 0 else 0.0,
            "attempts": attempts,
        })

    findings_rows = (
        db.execute(
            select(Finding, Submission.student_id)
            .join(Analysis, Analysis.id == Finding.analysis_id)
            .join(Submission, Submission.id == Analysis.submission_id)
            .where(Submission.assessment_id.in_(assessment_ids))
        ).all()
        if assessment_ids
        else []
    )
    findings_by_skill: dict[str, dict[str, int]] = defaultdict(lambda: {"accepted": 0, "pending": 0, "rejected": 0})
    for finding, _ in findings_rows:
        bucket = findings_by_skill[finding.concept_id]
        if finding.status == "accepted":
            bucket["accepted"] += 1
        elif finding.status == "rejected":
            bucket["rejected"] += 1
        else:
            bucket["pending"] += 1

    comparisons = []
    for exam in assessments:
        if exam.baseline_assessment_id:
            comp = compare(db, exam.baseline_assessment_id, exam.id)
            baseline = next((a for a in assessments if a.id == exam.baseline_assessment_id), None)
            comparisons.append({
                "baseline_title": baseline.title if baseline else str(exam.baseline_assessment_id),
                "followup_title": exam.title,
                "comparability": comp.comparability,
                "skills": [
                    {
                        "skill_id": s.skill,
                        "skill_name": concepts.get(s.skill, s.skill),
                        "baseline_pct": s.baseline_pct,
                        "followup_pct": s.followup_pct,
                        "delta_pp": s.delta_pp,
                        "matched_students": s.matched_students,
                    }
                    for s in comp.skills
                ],
            })

    groups = class_groups(class_id, db)

    context = {
        "course": {"id": course.id, "name": course.name, "subject": course.subject},
        "summary": {
            "active_students": sum(1 for s in students if s.active),
            "inactive_students": sum(1 for s in students if not s.active),
            "assessments_total": len(assessments),
            "submissions_total": len(submissions),
            "needs_review_count": sum(1 for s in submissions if s.processing_status == "needs_review"),
        },
        "assessments": [
            {
                "id": str(a.id),
                "title": a.title,
                "topic": a.topic,
                "status": a.status,
                "is_followup": a.baseline_assessment_id is not None,
            }
            for a in assessments
        ],
        "students": student_rows,
        "skills": skills_summary,
        "findings_by_skill": [
            {"skill_id": sid, "skill_name": concepts.get(sid, sid), **counts}
            for sid, counts in sorted(findings_by_skill.items())
        ],
        "groups": [
            {
                "label": g.label,
                "skill_name": g.skill_name,
                "assessment_title": g.assessment_title,
                "status": g.status,
                "evidence_count": g.evidence_count,
                "members": [m.display_name for m in g.members],
            }
            for g in groups
        ],
        "comparisons": comparisons,
    }

    if student_id:
        student = student_map.get(student_id)
        if not student:
            raise HTTPException(404, "El estudiante no pertenece al curso seleccionado.")
        context["focused_student"] = build_student_overview(db, student).model_dump(mode="json")

    return context


def _build_default_chart(context: dict, message: str) -> AssistantChart | None:
    lowered = message.casefold()
    focused = context.get("focused_student")
    if focused:
        skills = focused.get("skills", [])
        if any(s.get("baseline_pct") is not None for s in skills):
            paired = [s for s in skills if s.get("baseline_pct") is not None and s.get("followup_pct") is not None]
            return AssistantChart(
                type="grouped_bar",
                title=f"Evolución de {focused['student']['display_name']}",
                subtitle="Comparación inicial vs. reevaluación por habilidad",
                unit="%",
                labels=[s["skill_name"] for s in paired],
                series=[
                    ChartSeries(name="Inicial", values=[float(s["baseline_pct"]) for s in paired]),
                    ChartSeries(name="Reevaluación", values=[float(s["followup_pct"]) for s in paired]),
                ],
            )
        if skills:
            return AssistantChart(
                type="bar",
                title=f"Desempeño de {focused['student']['display_name']}",
                subtitle="Promedio por habilidad evaluada",
                unit="%",
                labels=[s["skill_name"] for s in skills],
                series=[ChartSeries(name="Logro", values=[float(s["average_pct"]) for s in skills])],
            )
        return None

    if ("estudiante" in lowered or "alumno" in lowered) and not ("habilidad" in lowered or "tema" in lowered):
        rated = [s for s in context.get("students", []) if s.get("average_pct") is not None]
        if rated:
            return AssistantChart(
                type="bar",
                title="Promedio por estudiante",
                subtitle=context["course"]["name"],
                unit="%",
                labels=[s["name"] for s in rated[:10]],
                series=[ChartSeries(name="Promedio", values=[float(s["average_pct"]) for s in rated[:10]])],
            )

    comparisons = context.get("comparisons", [])
    if comparisons and comparisons[0].get("skills") and ("compar" in lowered or "evolu" in lowered or "inicial" in lowered):
        comp = comparisons[0]
        return AssistantChart(
            type="grouped_bar",
            title="Comparativa por habilidad",
            subtitle=f"{comp['baseline_title']} vs. {comp['followup_title']}",
            unit="%",
            labels=[s["skill_name"] for s in comp["skills"]],
            series=[
                ChartSeries(name="Inicial", values=[float(s["baseline_pct"]) for s in comp["skills"]]),
                ChartSeries(name="Reevaluación", values=[float(s["followup_pct"]) for s in comp["skills"]]),
            ],
        )

    skills = context.get("skills", [])
    if skills:
        return AssistantChart(
            type="bar",
            title="Dominio promedio por habilidad",
            subtitle=context["course"]["name"],
            unit="%",
            labels=[s["skill_name"] for s in skills],
            series=[ChartSeries(name="Dominio", values=[float(s["average_pct"]) for s in skills])],
        )
    return None


def _sanitize_chart(chart: AssistantChart | None) -> AssistantChart | None:
    if chart is None or not chart.labels or not chart.series:
        return None
    n = len(chart.labels)
    valid_series = []
    for item in chart.series:
        if len(item.values) == n:
            valid_series.append(ChartSeries(name=item.name, values=[round(float(v), 2) for v in item.values]))
    if not valid_series:
        return None
    return AssistantChart(
        type=chart.type,
        title=chart.title,
        subtitle=chart.subtitle,
        unit=chart.unit or "%",
        labels=chart.labels,
        series=valid_series,
    )


def local_assistant_reply(context: dict, message: str, input_mode: str) -> AssistantChatResponse:
    wants_chart = any(keyword in message.casefold() for keyword in CHART_KEYWORDS)
    chart = _build_default_chart(context, message) if wants_chart else None
    focused = context.get("focused_student")
    if focused:
        name = focused["student"]["display_name"]
        avg = focused.get("average_pct")
        completed = focused.get("completed_submissions", 0)
        total = focused.get("assessments_total", 0)
        skills = focused.get("skills", [])
        weakest = min(skills, key=lambda s: s["average_pct"]) if skills else None
        groups = focused.get("groups", [])
        parts = [
            f"{name} tiene {completed} entrega(s) calificada(s) de {total} evaluación(es)"
            + (f", con un promedio general de {avg}%." if avg is not None else ".")
        ]
        if weakest:
            parts.append(
                f"La habilidad con mayor oportunidad de mejora es {weakest['skill_name']} ({weakest['average_pct']}%)."
            )
        if groups:
            parts.append(
                "Participa en grupos de refuerzo de: " + ", ".join(g["skill_name"] for g in groups) + "."
            )
        if not skills and not groups:
            parts.append("Todavía no registra respuestas calificadas suficientes para detallar habilidades.")
        answer = " ".join(parts)
    else:
        summary = context["summary"]
        course_name = context["course"]["name"]
        skills = context.get("skills", [])
        weakest = sorted(skills, key=lambda s: s["average_pct"])[:2]
        groups = context.get("groups", [])
        parts = [
            f"En {course_name} hay {summary['active_students']} estudiante(s) activo(s), "
            f"{summary['assessments_total']} evaluación(es) y {summary['submissions_total']} entrega(s)."
        ]
        if summary["needs_review_count"]:
            parts.append(f"Quedan {summary['needs_review_count']} entrega(s) pendientes de revisión docente.")
        if weakest:
            resumen_skills = "; ".join(f"{s['skill_name']} ({s['average_pct']}%)" for s in weakest)
            parts.append(f"Las habilidades con menor dominio promedio son: {resumen_skills}.")
        if groups:
            resumen_groups = "; ".join(
                f"{g['skill_name']} ({len(g['members'])} estudiantes)" for g in groups[:3]
            )
            parts.append(f"Grupos por deficiencia detectados: {resumen_groups}.")
        else:
            parts.append("Aún no se han consolidado grupos por deficiencia compartida en este curso.")
        answer = " ".join(parts)

    return AssistantChatResponse(
        answer=answer,
        chart=_sanitize_chart(chart),
        provider_used="local:summary",
        input_mode=input_mode,
    )


@router.post("/assistant/chat", response_model=AssistantChatResponse)
def assistant_chat(payload: AssistantChatRequest, db: DB, settings: Config):
    context = build_rag_context(db, payload.class_id, payload.student_id)
    use_local_only = (settings.app_env == "test" and settings.demo_mock_ai) or not settings.has_text_ai
    if use_local_only:
        return local_assistant_reply(context, payload.message, payload.input_mode)

    instructions = (
        "Eres el asistente pedagógico de FALLARAÍZ para docentes. Responde SIEMPRE en español claro y profesional. "
        "Usa EXCLUSIVAMENTE los datos reales del bloque DATA_CONTEXT provisto (calificaciones, porcentajes, habilidades, "
        "hallazgos y grupos de refuerzo). Nunca inventes notas, nombres ni porcentajes; si un dato no existe en el contexto, dilo con claridad. "
        f"Modo de entrada actual: {payload.input_mode}. "
        "Si el modo de entrada es 'voice', redacta una respuesta natural, breve (2 a 4 oraciones) y sin formato markdown complejo ni tablas, ideal para leer en voz alta. "
        "Devuelve EXCLUSIVAMENTE JSON válido con la estructura {\"answer\": string, \"chart\": null | {\"type\": \"bar\"|\"grouped_bar\"|\"line\", \"title\": string, \"subtitle\": string|null, \"unit\": string, \"labels\": string[], \"series\": [{\"name\": string, \"values\": number[]}]}}. "
        "Incluye 'chart' SOLO cuando el docente pida gráfica/comparación/visualización o aporte claridad numérica directa; "
        "verifica que cada serie tenga exactamente la misma cantidad de números que 'labels'."
    )
    user_payload = json.dumps(
        {
            "DATA_CONTEXT": context,
            "RECENT_HISTORY": [item.model_dump() for item in payload.history[-6:]],
            "TEACHER_MESSAGE": payload.message,
        },
        ensure_ascii=False,
    )
    try:
        llm_reply, provider_used = provider.call_text_json_with_fallback(
            settings,
            instructions,
            user_payload,
            AssistantLLMResponse,
            json_schema_hint=ASSISTANT_JSON_SCHEMA,
            timeout=18.0,
        )
        chart = _sanitize_chart(llm_reply.chart)
        if chart is None and any(k in payload.message.casefold() for k in CHART_KEYWORDS):
            chart = _sanitize_chart(_build_default_chart(context, payload.message))
        return AssistantChatResponse(
            answer=llm_reply.answer.strip() or local_assistant_reply(context, payload.message, payload.input_mode).answer,
            chart=chart,
            provider_used=provider_used,
            input_mode=payload.input_mode,
        )
    except (httpx.HTTPError, ValueError, RuntimeError) as exc:
        logger.warning("Asistente usando respuesta local por fallo en cola IA (%s)", type(exc).__name__)
        return local_assistant_reply(context, payload.message, payload.input_mode)


MAX_AUDIO_BYTES = 10 * 1024 * 1024


@router.post("/assistant/transcribe")
async def assistant_transcribe(file: UploadFile, settings: Config):
    if not settings.ai_api_key:
        raise HTTPException(503, "No hay proveedor de transcripción de audio configurado.")
    data = await file.read()
    if not data:
        raise HTTPException(422, "No se recibió audio en la grabación.")
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(413, "El audio supera el límite permitido de 10 MB.")

    filename = file.filename or "consulta.webm"
    content_type = file.content_type or "audio/webm"
    try:
        async with httpx.AsyncClient(timeout=25.0, follow_redirects=False) as client:
            response = await client.post(
                "https://api.openai.com/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {settings.ai_api_key.get_secret_value()}"},
                files={"file": (filename, data, content_type)},
                data={"model": "whisper-1", "language": "es"},
            )
            response.raise_for_status()
        text = str(response.json().get("text", "")).strip()
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("Error al transcribir audio (%s)", type(exc).__name__)
        raise HTTPException(502, "No se pudo transcribir el audio.") from None

    if not text:
        raise HTTPException(422, "No se reconoció voz clara en la grabación.")
    return {"text": text}


class AssistantSpeakRequest(BaseModel):
    text: str


async def _edge_tts_mp3(text: str, voice: str) -> bytes:
    buf = bytearray()
    communicate = edge_tts.Communicate(text, voice=voice)
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio":
            buf.extend(chunk.get("data", b""))
    return bytes(buf)


def _gtts_mp3(text: str) -> bytes:
    buf = io.BytesIO()
    gTTS(text=text, lang="es").write_to_fp(buf)
    return buf.getvalue()


@router.post("/assistant/speak")
async def assistant_speak(payload: AssistantSpeakRequest, settings: Config):
    text = payload.text.strip()[:1200]
    if not text:
        raise HTTPException(422, "Indica un texto para convertir a voz.")

    for voice in ("es-EC-AndreaNeural", "es-MX-DaliaNeural"):
        try:
            audio_bytes = await _edge_tts_mp3(text, voice)
            if audio_bytes:
                return Response(content=audio_bytes, media_type="audio/mpeg")
        except Exception as exc:
            logger.warning("edge-tts (%s) no disponible (%s)", voice, type(exc).__name__)

    try:
        audio_bytes = await run_in_threadpool(_gtts_mp3, text)
        if audio_bytes:
            return Response(content=audio_bytes, media_type="audio/mpeg")
    except Exception as exc:
        logger.warning("gTTS no disponible (%s)", type(exc).__name__)

    if settings.ai_api_key:
        try:
            async with httpx.AsyncClient(timeout=20.0, follow_redirects=False) as client:
                response = await client.post(
                    "https://api.openai.com/v1/audio/speech",
                    headers={
                        "Authorization": f"Bearer {settings.ai_api_key.get_secret_value()}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": "tts-1",
                        "voice": "nova",
                        "input": text,
                        "response_format": "mp3",
                    },
                )
                response.raise_for_status()
            if response.content:
                return Response(content=response.content, media_type="audio/mpeg")
        except httpx.HTTPError as exc:
            logger.warning("OpenAI TTS no disponible (%s)", type(exc).__name__)

    raise HTTPException(502, "No se pudo generar el audio de respuesta.")
