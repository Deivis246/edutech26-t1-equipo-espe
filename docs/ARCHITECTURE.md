# Arquitectura Técnica — FALLARAÍZ

## Principio arquitectónico
* **Backend (`Node.js + Express`)** es la única fuente de verdad de los datos y reglas de negocio.
* **PostgreSQL (Neon / local)** almacena las 13 entidades, incluyendo el grafo curricular (`concepts`, `concept_edges`). No se usa Neo4j en el MVP.
* **n8n** orquesta procesos asíncronos (diagnóstico, generación de intervenciones y seguimiento), controla timeouts/reintentos y reporta estados al backend.
* **AI Service** interpreta respuestas abiertas usando la taxonomía cerrada y propone borradores de intervención. Incluye `FIXTURE_MODE=true`.
* **Frontend (`React + Vite + TypeScript`)** presenta resultados claros al docente y recoge decisiones de aprobación/edición/rechazo.

## Flujo de componentes

```text
React/Vite (apps/web)
   │ REST / JSON (camelCase)
   ▼
Express API (apps/api) ────────────────► PostgreSQL (Neon)
   │                                            ▲
   │ POST webhook (N8N_WEBHOOK_URL)             │ Callback interno (x-internal-token)
   ▼                                            │
n8n Workflows (n8n/*.json) ──► AI Service ──────┘
```

## Reglas de seguridad y resiliencia
1. El frontend **nunca** llama al proveedor LLM ni a PostgreSQL directamente.
2. Las API keys viven únicamente en variables de entorno del backend / AI Service y credenciales seguras de n8n.
3. Los webhooks son **idempotentes por `runId`**.
4. Si n8n o el proveedor LLM fallan, el `analysis_run` pasa a estado `failed` con mensaje recuperable; nunca se muestran diagnósticos falsos como exitosos.
