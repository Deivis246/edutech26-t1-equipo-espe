# Contratos REST de FALLARAÍZ

`GET /health` indica si FastAPI está activo. `GET /health/ready` comprueba que también pueda consultar PostgreSQL y devuelve un mensaje de configuración con código `503` si la base no está disponible.

FastAPI publica los esquemas y tipos en `/docs` y `/openapi.json`. Los IDs de evaluaciones, preguntas, entregas, análisis, hallazgos y grupos son UUID. Los estudiantes, cursos y habilidades usan códigos de texto. Si se configura `DEMO_API_TOKEN`, las rutas docentes requieren `Authorization: Bearer <token>`. Las rutas internas requieren la cabecera `x-internal-token`.

## Configuración de la evaluación

| Método y ruta | Uso |
| --- | --- |
| `GET /api/classes`, `POST /api/classes` | Consultar y crear cursos. Crear recibe `name` y `subject`. |
| `GET /api/classes/{class_id}/students`, `POST /api/classes/{class_id}/students` | Consultar y matricular estudiantes en un curso. Crear recibe `display_name`; la API genera el identificador. |
| `GET /api/skills`, `GET /api/skills/{skill_id}/prerequisites` | Catálogo y prerrequisitos de una habilidad. |
| `POST /api/skills/suggestions` | Enviar `statement` y opcionalmente `topic` y `level`. Devuelve sugerencias con `skill_id`, `reason` y `prerequisites` para que el docente decida. |
| `POST /api/skills`, `PUT /api/skills/{skill_id}`, `DELETE /api/skills/{skill_id}` | Mantener el catálogo revisado por el docente. La eliminación exige que el concepto esté libre de referencias. |
| `PUT` o `DELETE /api/skills/{skill_id}/prerequisites/{prerequisite_id}` | Mantener la relación entre dos conceptos. El PUT recibe `relation_type`. |
| `GET /api/assessments?class_id={class_id}`, `POST /api/assessments` | Listar y crear evaluaciones. |
| `GET`, `PUT` o `DELETE /api/assessments/{id}` | Consultar detalle. El borrador también admite edición o eliminación. |
| `POST /api/assessments/{id}/questions`, `PUT` o `DELETE /api/questions/{id}` | Gestionar preguntas y rúbricas en borrador. |
| `POST /api/assessments/{id}/publish` | Publicar una evaluación con preguntas y fijar sus rúbricas. |

Crear una evaluación con `class_id`, `title`, `topic`, `level` y, opcionalmente, `subject` y `subtopic`.

Una pregunta incluye `statement`, `question_type`, `max_score`, `expected_answer`, `skill` y `rubric`. Los tipos son `open_response`, `numeric`, `expression`, `equation` y `modeling`. Usa `modeling` cuando el ejercicio evalúe cómo se representa un enunciado con una ecuación. Usa `equation` cuando se evalúe resolverla. En `rubric`, `steps` describe criterios y `criteria` es una lista de objetos con `label`, `expected_step`, `points` y `match_rule`. La regla `step` comprueba la forma del paso y es el valor por defecto. La regla `equivalent` comprueba equivalencia matemática. Con `partial_credit: true` se asignan puntos por pasos comprobables. Si la respuesta final coincide y un paso requerido queda sin verificar, el docente revisa el procedimiento.

## Entregas, calificación y revisión

| Método y ruta | Uso |
| --- | --- |
| `POST /api/submissions` | Registrar una entrega por estudiante y evaluación. Responde `202`. |
| `GET /api/assessments/{id}/submissions` | Consultar estados de entregas. |
| `GET /api/submissions/{id}/analysis` | Consultar puntaje, criterios, transcripción, evidencia y estado. |
| `GET /api/submissions/{id}/file` | Obtener el archivo original. |
| `POST /api/assessments/{id}/procedure-photo` | Transcribir un JPG o PNG para el campo de procedimiento de un borrador. Recibe `file` y devuelve `text`. |
| `POST /api/submissions/{id}/transcribe` | Releer un archivo pendiente de revisión y rellenar transcripciones ausentes. |
| `POST /api/analysis/{id}/review` | Confirmar o corregir texto y, opcionalmente, asignar un puntaje con justificación. |
| `POST /api/submissions/{id}/retry` | Reintentar una entrega fallida o detenida por más de cinco minutos. |

Para subir una prueba usa `multipart/form-data` con `assessment_id`, `student_id` y `file` (PNG, JPG o PDF). Para texto digitado usa JSON con `assessment_id`, `student_id` y `answers`, con un objeto `{question_id, text}` por pregunta. Un texto vacío explícito representa una respuesta en blanco. Usa saltos de línea para separar pasos.

La entrega pasa por `pending` y `processing` hasta `completed`, `needs_review` o `failed`. Una respuesta en revisión devuelve `score: null`. El total queda en `null` mientras falte un puntaje. El docente puede enviar `corrected_text` incluso si confirma el texto existente. Una asignación manual requiere `score` y `note`. `recognized_text` queda como registro de origen y `corrected_text` guarda la versión docente. `file_url` es una ruta absoluta dentro de la API y se solicita con las mismas credenciales que el análisis.

## Hallazgos, grupos y refuerzo

| Método y ruta | Uso |
| --- | --- |
| `GET /api/assessments/{id}/findings`, `GET /api/assessments/{id}/diagnosis` | Hallazgos con evidencia, grupos y conteos por concepto. |
| `PATCH /api/findings/{id}/decision` | Recibe `status` y `note`. Para aceptar una hipótesis adicional, explica la verificación docente en `note`. |
| `GET /api/assessments/{id}/groups`, `PATCH /api/groups/{id}/decision` | Listar y decidir sobre grupos sugeridos automáticamente cuando dos o más estudiantes comparten una falencia respaldada. El PATCH recibe `status` y, opcionalmente, `student_ids` para ajustar miembros con evidencia elegible. |
| `POST /api/assessments/{id}/recommendations/generate` | Solicitar actividades para grupos aprobados. Responde `202`. |
| `GET /api/assessments/{id}/recommendations` | Listar propuestas de refuerzo. |
| `POST /api/recommendations/{id}/approve`, `PUT /api/recommendations/{id}`, `POST /api/recommendations/{id}/reject` | Aprobar, editar o descartar una recomendación. La edición recibe `title`, `objective`, `activity` y `rationale`. |
| `POST /api/interventions`, `GET /api/assessments/{id}/interventions` | Registrar y consultar intervenciones. Enviar `recommendation_id`, `date_applied`, `notes` y `participant_ids` del grupo. |

Los tipos de hallazgo son `expected_skill_gap` y `additional_prerequisite_gap`. El análisis guarda hallazgos en `pending_review`. Los estados del modelo son `proposed`, `pending_review`, `accepted`, `rejected` y `needs_more_evidence`. Los grupos y las recomendaciones usan `proposed`, `approved` y `rejected`. Las señales de confianza son heurísticas; la agrupación automática requiere evidencia con confianza de al menos 0.75 o validación docente. El modo demo sin `GEMINI_API_KEY` no usa IA generativa.

## Reevaluación y progreso

| Método y ruta | Uso |
| --- | --- |
| `POST /api/assessments/{id}/reassessment-link` | Sobre la reevaluación, enviar `baseline_assessment_id` de la evaluación inicial publicada. |
| `GET /api/assessments/{id}/comparison?followup={id}` | Resultados por habilidad, estudiante y grupo aprobado inicial. |
| `GET /api/students/{id}/progress?baseline={id}&followup={id}` | Progreso de un estudiante. |

La comparación usa habilidades del mismo nivel y solo incluye parejas de resultados completos para el mismo estudiante. Los estados son `equivalent_skills`, `partially_comparable` y `not_comparable`. Cada resultado incluye `baseline_pct`, `followup_pct`, `delta_pp` y `matched_students`.

## Callbacks internos

- `POST /api/internal/submissions/{id}/attempts/{attempt_id}/run` procesa una entrega pendiente.
- `POST /api/internal/submissions/{id}/attempts/{attempt_id}/failed` marca el intento vigente que sigue pendiente.
- `POST /api/internal/assessments/{id}/recommendations/run` calcula y guarda las propuestas.
