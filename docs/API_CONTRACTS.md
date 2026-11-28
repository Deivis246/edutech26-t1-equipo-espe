# Contratos de Integración API (Plan 2 Personas · FastAPI)

Persona 2 implementa y mantiene estos endpoints en FastAPI con documentación OpenAPI; Persona 1 los consume desde `/frontend` sin cambiar su semántica ni nombres de propiedades sin coordinación previa.

## Contrato mínimo de estados (10 valores consistentes)
`draft`, `published`, `pending`, `processing`, `completed`, `needs_review`, `failed`, `proposed`, `approved`, `rejected`.

---

## Endpoints MVP (17 rutas)

| Método y ruta | Uso | Consumidor |
| :--- | :--- | :--- |
| `GET /api/classes` | Listar cursos/clases del docente. | Frontend |
| `GET /api/classes/{class_id}/students` | Listar estudiantes de una clase. | Frontend |
| `POST /api/assessments` | Crear evaluación y metadatos. | Frontend |
| `GET /api/assessments/{id}` | Consultar evaluación, preguntas y estado. | Frontend |
| `POST /api/assessments/{id}/questions` | Crear/agregar pregunta. | Frontend |
| `PUT /api/questions/{id}` | Editar pregunta. | Frontend |
| `POST /api/assessments/{id}/publish` | Publicar evaluación. | Frontend |
| `POST /api/submissions` | Registrar prueba/archivo por estudiante. | Frontend |
| `GET /api/assessments/{id}/submissions` | Listar pruebas y estados. | Frontend |
| `GET /api/submissions/{id}/analysis` | Consultar análisis por pregunta. | Frontend |
| `POST /api/analysis/{id}/review` | Guardar corrección/aprobación docente. | Frontend |
| `GET /api/assessments/{id}/diagnosis` | Obtener grupos y resumen por habilidad. | Frontend |
| `POST /api/recommendations/{id}/approve` | Aprobar recomendación (y endpoints para editar/descartar). | Frontend |
| `POST /api/interventions` | Registrar acción de refuerzo aplicada. | Frontend |
| `POST /api/assessments/{id}/reassessment-link` | Enlazar reevaluación con evaluación inicial. | Frontend |
| `GET /api/students/{id}/progress?baseline={id}&followup={id}` | Comparativa por estudiante. | Frontend |
| `GET /api/assessments/{id}/comparison?followup={id}` | Comparativa agregada del curso. | Frontend |

*(Adicionalmente, n8n consume endpoints internos de FastAPI protegidos con `INTERNAL_API_TOKEN` para leer metadatos, ejecutar reglas de evaluación/SymPy, marcar `needs_review`/`failed` y guardar resultados/recomendaciones).*

---

## Ejemplos de payloads

### Objeto de pregunta
```json
{
  "statement": "Resuelve: 2x + 4 = 10",
  "question_type": "open_response",
  "max_score": 2,
  "expected_answer": "x = 3",
  "skill": "ecuaciones_primer_grado",
  "rubric": {
    "steps": ["resta 4 a ambos lados", "divide entre 2"],
    "partial_credit": true
  }
}
```

### Resultado de análisis
```json
{
  "submission_id": "sub_001",
  "question_id": "q_001",
  "recognized_text": "2x + 4 = 10; 2x = 14; x = 7",
  "score": 0.5,
  "max_score": 2,
  "confidence": 0.94,
  "review_required": false,
  "skill": "ecuaciones_primer_grado",
  "error_category": "operacion_inversa",
  "evidence": "El estudiante suma 4 en lugar de restarlo al despejar."
}
```

### Recomendación
```json
{
  "skill": "ecuaciones_primer_grado",
  "title": "Práctica guiada de operaciones inversas",
  "objective": "Reforzar el despeje de incógnitas en ecuaciones simples.",
  "activity": "Resolver 5 ecuaciones de un paso y explicar la operación aplicada en ambos lados.",
  "rationale": "El grupo presenta errores repetidos al aislar la variable.",
  "requires_teacher_approval": true
}
```
