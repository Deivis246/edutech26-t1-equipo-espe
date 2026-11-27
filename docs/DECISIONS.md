# Registro de Decisiones de Arquitectura (ADRs)

## ADR-01: Un solo motor de base de datos (PostgreSQL / Neon)
* **Decisión:** Representar tanto datos transaccionales como el grafo curricular (`concepts` + `concept_edges`) en PostgreSQL (Neon), descartando Neo4j durante la hackathon.
* **Motivo:** Reduce infraestructura, latencia de integración y riesgo operativo en 21 horas.

## ADR-02: Patrón asíncrono 202 Accepted + Webhooks n8n + Callbacks
* **Decisión:** El backend responde `202 Accepted` inmediatamente con un `runId`, dispara n8n por webhook y recibe los resultados vía callback interno idempotente.
* **Motivo:** Permite desplegar en serverless (Vercel + Neon) sin timeouts bloqueantes y hace que n8n sea una pieza estructural real.

## ADR-03: Taxonomía cerrada + `FIXTURE_MODE` obligatorio
* **Decisión:** El servicio de IA solo puede devolver los 6 códigos de error definidos y cuenta con un modo determinista sin API key.
* **Motivo:** Evita alucinaciones de categorías, garantiza explicabilidad pedagógica y protege la demo en vivo ante caídas de red o cuotas de LLM.

## ADR-04: Datos 100% sintéticos y supervisión docente obligatoria
* **Decisión:** Códigos `E01–E30` sin PII; ninguna intervención pasa a `approved` sin acción explícita del docente.
* **Motivo:** Cumplimiento ético y alineación con guías de IA responsable en educación (UNESCO 2023).
