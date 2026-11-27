# Workflows de n8n — FALLARAÍZ (`n8n/`)

Esta carpeta contiene los workflows exportables de **n8n** que orquestan el ciclo completo de FALLARAÍZ. **Ningún archivo JSON contiene API keys, contraseñas ni credenciales hardcodeadas.**

## Workflows incluidos

1. **`01-diagnose.json`**:
   * Webhook `POST /fallaraiz/diagnose`
   * Valida `runId` y `responseBatch`
   * Llama al AI Service (`POST /v1/diagnose`)
   * Envía los resultados normalizados al callback del backend (`POST /api/v1/internal/analysis-runs/{runId}/results`) con cabecera `x-internal-token`.
2. **`02-generate-intervention.json`**:
   * Webhook `POST /fallaraiz/intervention`
   * Llama al AI Service (`POST /v1/interventions`)
   * Guarda el borrador en el backend en estado `pending_approval` (nunca asigna automáticamente).
3. **`03-followup.json`**:
   * Webhook `POST /fallaraiz/followup`
   * Valida resultados de la evaluación paralela posterior y persiste el resumen descriptivo en el backend.

## Variables requeridas en n8n

Configurar en n8n (Environment Variables o Credentials):
* `BACKEND_API_URL` (ej. `https://tu-backend.vercel.app`)
* `AI_SERVICE_URL` (ej. `https://tu-ai-service.vercel.app`)
* `INTERNAL_API_TOKEN` (secreto compartido con el backend)

## Cómo importar

1. Abrir la instancia de n8n.
2. Ir a **Workflows → Import from File**.
3. Seleccionar cada `.json` de esta carpeta, verificar las variables de entorno y activar el workflow.
