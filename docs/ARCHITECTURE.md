# Arquitectura Técnica — FALLARAÍZ

## Decisión de consistencia
* **Backend único:** `Python + FastAPI` (no mezclar Express y FastAPI en el MVP).
* **Motor de evaluación:** `Python` + `SymPy` únicamente para comprobar expresiones matemáticas compatibles (no depender de SymPy para comprensión pedagógica).
* **Frontend (`React + TypeScript + Vite`):** Consume exclusivamente la API de FastAPI; no implementa lógica de calificación en el navegador.
* **Base de datos (`PostgreSQL` / Neon):** Fuente persistente de datos para cursos, estudiantes, evaluaciones, preguntas, entregas, análisis, habilidades, grupos, recomendaciones, intervenciones y comparativas.
* **Almacenamiento de archivos:** Carpeta local controlada o servicio de objetos (ej. Vercel Blob); **no guardar binarios grandes en tablas SQL**.
* **Orquestación (`n8n`):** Coordina el procesamiento asíncrono que puede tardar o fallar (OCR/visión, rutas de revisión `needs_review`, evaluación, persistencia y recomendaciones).

## Flujo de componentes

```text
React + TypeScript + Vite (/frontend — Persona 1)
   │ REST / JSON (OpenAPI)
   ▼
Python + FastAPI (/backend — Persona 2) ──────► PostgreSQL (Neon)
   │                                            └── File Storage (Local / Blob)
   │ Webhook (N8N_WEBHOOK_URL)                         ▲
   ▼                                                   │ HTTP Request (INTERNAL_API_TOKEN)
n8n Workflows (/n8n — Persona 2) ──► Visión/OCR + IA ──┘
```

## Papel exacto de n8n
1. **Workflow A (`process_submission.json`):** Recibe `submission_id`, `assessment_id` y `file_ref` → obtiene metadatos y preguntas desde FastAPI → llama al servicio de visión/OCR → `IF` verifica confianza y respuestas detectadas → si es baja, notifica a FastAPI para marcar `needs_review` (sin nota definitiva); si es suficiente, envía transcripción a FastAPI para evaluación/SymPy + clasificación de errores y guarda puntaje, evidencia y estado `completed` → `Error Trigger` marca `failed` ante fallos.
2. **Workflow B (`generate_recommendations.json`):** FastAPI solicita recomendaciones tras aprobar resultados → n8n consulta agregados por habilidad → llama al servicio de IA con JSON restringido y catálogo permitido → guarda recomendaciones como `proposed` para aprobación docente.
3. **Reevaluación:** La nueva prueba se procesa con el mismo Workflow A y el backend la vincula mediante `baseline_assessment_id`.
