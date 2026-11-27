# Contratos de Integración API (A–F)

## Reglas generales
* IDs en formato UUID (string); fechas en ISO 8601 UTC.
* JSON en API usa `camelCase`; la base de datos usa `snake_case`.
* Errores estandarizados: `{ "error": { "code": "...", "message": "...", "details": {} } }`.
* Llamadas internas (callbacks desde n8n) requieren cabecera `x-internal-token: <INTERNAL_API_TOKEN>`.
* Idempotencia obligatoria por `runId`.

## Estados válidos
* `analysis_runs`: `queued`, `processing`, `completed`, `failed`
* `diagnostic_patterns`: `proposed`, `approved`, `edited`, `rejected`
* `interventions`: `draft`, `pending_approval`, `approved`, `assigned`, `completed`
* `followup`: `pending`, `completed`, `insufficient_data`

---

## Contrato A — Crear análisis
`POST /api/v1/assessments/{assessmentId}/analyze`
Response `202 Accepted`:
```json
{
  "runId": "uuid",
  "status": "queued",
  "message": "Analysis accepted"
}
```

## Contrato B — Webhook n8n (Diagnóstico)
`POST {N8N_WEBHOOK_URL}/fallaraiz/diagnose`
```json
{
  "event": "assessment.analysis.requested",
  "runId": "uuid",
  "assessmentId": "uuid",
  "classId": "uuid",
  "questionIds": ["uuid"],
  "responseBatch": [
    {
      "responseId": "uuid",
      "studentCode": "E01",
      "questionId": "uuid",
      "questionText": "Desarrolla 3(x + 2)",
      "answerText": "3x + 2",
      "expectedConceptCode": "ALG-DISTRIBUTIVE"
    }
  ],
  "conceptCatalog": [
    { "code": "ALG-DISTRIBUTIVE", "title": "Propiedad distributiva" }
  ],
  "errorTaxonomy": ["ERR-DIST-PARTIAL", "ERR-INSUFFICIENT-EVIDENCE"]
}
```

## Contrato C — AI Service (Diagnóstico por lote)
`POST /v1/diagnose` → Response `200 OK`:
```json
{
  "runId": "uuid",
  "items": [
    {
      "responseId": "uuid",
      "errorCode": "ERR-DIST-PARTIAL",
      "conceptCode": "ALG-DISTRIBUTIVE",
      "observedEvidence": "El 3 solo multiplica a x.",
      "rationale": "La respuesta conserva el +2 sin multiplicarlo.",
      "confidence": 0.88,
      "needsTeacherReview": true
    }
  ]
}
```

## Contrato D — Callback interno (Persistir resultado)
`POST /api/v1/internal/analysis-runs/{runId}/results`
```json
{
  "items": [],
  "patterns": [],
  "model": "provider/model-name",
  "promptVersion": "diagnose-v1"
}
```
Response `200 OK`: `{ "status": "completed", "runId": "uuid" }`

## Contrato E — Consultar diagnóstico
`GET /api/v1/analysis-runs/{runId}`
```json
{
  "runId": "uuid",
  "status": "completed",
  "patterns": [
    {
      "id": "uuid",
      "code": "ERR-DIST-PARTIAL",
      "label": "Distribución incompleta",
      "studentCount": 9,
      "confidence": 0.82,
      "hypothesis": "...",
      "evidence": [{ "studentCode": "E01", "answerExcerpt": "3x + 2" }],
      "prerequisiteCandidates": ["ALG-EXPRESSIONS"]
    }
  ]
}
```

## Contrato F — Generar intervención
`POST /api/v1/patterns/{patternId}/interventions/generate` → Response `202 Accepted`:
```json
{ "interventionJobId": "uuid", "status": "queued" }
```
n8n llama a AI Service `POST /v1/interventions` y guarda el borrador en backend en estado `pending_approval`.
