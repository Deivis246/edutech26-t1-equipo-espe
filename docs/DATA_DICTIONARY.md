# Diccionario de Datos — FALLARAÍZ (PostgreSQL)

## Entidades mínimas (13 tablas)

| Tabla | Campos esenciales | Uso |
| :--- | :--- | :--- |
| `classes` | `id`, `name`, `subject`, `grade_label` | Curso de demostración. |
| `students` | `id`, `class_id`, `student_code`, `active` | Identidad seudónima (`E01–E30`). Nunca almacenar nombres reales. |
| `concepts` | `id`, `code`, `title`, `description`, `subject`, `level` | Catálogo de conceptos y competencias. |
| `concept_edges` | `id`, `from_concept_id`, `to_concept_id`, `relation_type` | Relación de prerrequisito (`PREREQUISITE_OF`, `SUPPORTS`, `RELATED_TO`). |
| `assessments` | `id`, `class_id`, `title`, `status`, `created_at` | Evaluación inicial o posterior (follow-up). |
| `questions` | `id`, `assessment_id`, `prompt`, `expected_concept_id`, `rubric_json` | Pregunta abierta y concepto esperado. |
| `responses` | `id`, `question_id`, `student_id`, `answer_text`, `source` | Respuesta original seudonimizada. |
| `analysis_runs` | `id`, `assessment_id`, `status`, `model`, `prompt_version`, `started_at`, `finished_at` | Ejecución trazable del diagnóstico. |
| `response_labels` | `id`, `run_id`, `response_id`, `error_code`, `concept_id`, `confidence`, `rationale` | Etiquetas propuestas por IA por respuesta. |
| `diagnostic_patterns` | `id`, `run_id`, `concept_id`, `label`, `summary`, `confidence`, `status` | Patrones agregados para revisión docente. |
| `pattern_evidence` | `id`, `pattern_id`, `response_id`, `evidence_excerpt` | Trazabilidad exacta entre patrón y respuestas. |
| `interventions` | `id`, `pattern_id`, `status`, `objective`, `activity_json`, `approved_at` | Actividades propuestas/aprobadas por el docente. |
| `followup_results` | `id`, `intervention_id`, `assessment_id`, `summary_json` | Comparación descriptiva antes/después. |

## Relaciones esenciales
* `classes 1---N students` / `assessments`
* `assessments 1---N questions` / `analysis_runs`
* `questions 1---N responses` y `students 1---N responses`
* `concepts N---N concepts` (vía `concept_edges`)
* `analysis_runs 1---N response_labels` / `diagnostic_patterns`
* `diagnostic_patterns 1---N pattern_evidence` / `interventions`
* `interventions 1---N followup_results`
