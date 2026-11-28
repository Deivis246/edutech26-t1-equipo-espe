# Workflows de n8n — FALLARAÍZ (`n8n/`)

Esta carpeta contiene los workflows exportables de **n8n** que orquestan el procesamiento asíncrono de FALLARAÍZ. **Ningún archivo JSON contiene API keys, contraseñas ni credenciales hardcodeadas.**

## Workflows incluidos

1. **`process_submission.json` (Workflow A — Procesamiento de prueba cargada)**
   * **Webhook:** `POST /fallaraiz/process-submission` (recibe `submission_id`, `assessment_id`, `file_ref`).
   * **Pasos:**
     1. Obtiene metadatos y preguntas/rúbrica de la evaluación desde FastAPI.
     2. Envía la imagen/PDF (`file_ref`) al servicio de Visión/OCR para extraer respuestas por pregunta.
     3. Nodo `IF` evalúa confianza mínima (`OCR_CONFIDENCE_THRESHOLD` o `all_detected`):
        * **Ruta baja confianza (`false`):** Notifica a FastAPI para marcar la prueba como `needs_review` (sin calcular nota definitiva).
        * **Ruta normal (`true`):** Envía transcripción estructurada a FastAPI para calificación (reglas + SymPy), clasifica errores/habilidades y persiste resultado final (`completed`).
   * **Reevaluación (Workflow C):** Reutiliza exactamente este mismo workflow; FastAPI vincula la nueva prueba con la inicial mediante `baseline_assessment_id` y calcula la comparativa.

2. **`generate_recommendations.json` (Workflow B — Diagnóstico y recomendaciones)**
   * **Webhook:** `POST /fallaraiz/generate-recommendations` (recibe `assessment_id`).
   * **Pasos:**
     1. Consulta a FastAPI los datos agregados por habilidad y grupos con dificultad.
     2. Solicita al servicio de IA recomendaciones en formato JSON restringido usando únicamente el catálogo permitido.
     3. Guarda las propuestas en FastAPI en estado `proposed` para aprobación explícita del docente.

## Variables requeridas en n8n

Configurar en n8n (Environment Variables o Credentials):
* `BACKEND_API_URL` (ej. `https://tu-backend.vercel.app`)
* `VISION_API_URL` (endpoint del servicio/adaptador de OCR y clasificación)
* `INTERNAL_API_TOKEN` (secreto compartido con FastAPI en cabecera `x-internal-token`)
* `OCR_CONFIDENCE_THRESHOLD` (por defecto `0.75`)

## Cómo importar
1. Abrir n8n → **Workflows → Import from File**.
2. Importar `process_submission.json` y `generate_recommendations.json`.
3. Verificar variables de entorno y activar ambos workflows.
