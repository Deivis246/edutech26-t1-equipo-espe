# Diccionario de Datos — FALLARAÍZ (PostgreSQL)

Modelo de datos mínimo para soportar calificación asistida, revisión de incertidumbre (`needs_review`), diagnóstico por habilidades (con pertenencia múltiple), recomendaciones, intervenciones y comparativa longitudinal.

## Entidades principales (12 entidades)

| Entidad | Campos principales / relación |
| :--- | :--- |
| `Student` | `id`, `display_name`, `class_id` (en demo se usan estudiantes ficticios). |
| `Class / Course` | `id`, `name`, `subject`, `teacher_id`. |
| `Assessment` | `id`, `title`, `subject`, `class_id`, `status`, `created_at`, `baseline_assessment_id` (nullable). |
| `Question` | `id`, `assessment_id`, `statement`, `question_type`, `max_score`, `expected_answer`, `skill_id`, `rubric_json`. |
| `Submission` | `id`, `assessment_id`, `student_id`, `file_ref`, `processing_status`, `submitted_at`. |
| `AnswerAnalysis` | `id`, `submission_id`, `question_id`, `recognized_text`, `score`, `max_score`, `confidence`, `review_required`, `evidence`, `error_category`. |
| `Skill` | `id`, `name`, `description`. |
| `StudentSkillResult` | `id`, `submission_id`, `student_id`, `skill_id`, `score_ratio`, `evidence_summary`. |
| `Group / GroupMember` | `group_id`, `skill_id`, `label`; `group_member` enlaza `student_id` y `group_id` (permite pertenencia múltiple). |
| `Recommendation` | `id`, `group_id`, `activity_title`, `instructions`, `rationale`, `status` (`proposed`/`approved`/`rejected`). |
| `Intervention` | `id`, `recommendation_id`, `date_applied`, `notes`, `participant_ids`. |
| `Comparison` | Calculada desde resultados vinculados por `baseline_assessment_id`; snapshot opcional para auditoría. |

## Regla de simplificación
Durante la hackathon pueden consolidarse tablas auxiliares si acelera la entrega, pero **deben conservarse intactas las relaciones** entre evaluación inicial, reevaluación (`baseline_assessment_id`), estudiante y habilidad. Los binarios de imágenes/PDF no se almacenan dentro de PostgreSQL, sino mediante `file_ref`.
