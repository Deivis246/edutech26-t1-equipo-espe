# Modelo de datos de FALLARAÍZ

`backend/app/models.py` contiene el esquema PostgreSQL. `python -m database.init_demo --seed` crea las tablas de una base vacía y agrega un curso ficticio, estudiantes, catálogo, evaluación inicial y reevaluación. Ejecutar la semilla otra vez conserva esos datos.

| Tabla | Contenido |
| --- | --- |
| `classes`, `students` | Cursos de la demo, docente de referencia y códigos de estudiantes. |
| `assessments` | Curso, asignatura, tema, subtema, nivel, estado y evaluación inicial enlazada mediante `baseline_assessment_id`. |
| `questions` | Posición, tipo, respuesta esperada, puntaje máximo, habilidad, rúbrica y su versión. |
| `knowledge_concepts` | Conceptos y habilidades, errores observables y actividades de verificación. |
| `concept_relations` | Relación curricular entre un objetivo y un prerrequisito. |
| `submissions` | Entrega por estudiante y evaluación, origen (`typed` o `file`), referencia de archivo y estado del intento. |
| `answer_analysis` | Transcripción original y corregida, criterios, puntaje, evidencia, señal de confianza y revisión docente. |
| `findings` | Dificultad esperada o prerrequisito adicional, paso citado, relación curricular, actividad de verificación y decisión. |
| `groups`, `group_members` | Propuestas de grupo por concepto, estudiantes con evidencia aceptada y aprobación docente. |
| `recommendations` | Una propuesta por grupo aprobado, con objetivo, actividad, justificación y estado. |
| `interventions` | Actividad aplicada, fecha y participantes, enlazada a su recomendación. |

Los archivos se referencian por `file_ref` y se guardan fuera de PostgreSQL. Los resultados por habilidad y la comparativa se calculan desde `answer_analysis`; el historial de intervenciones se guarda en PostgreSQL.
