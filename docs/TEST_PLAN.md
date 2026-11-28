# Plan de pruebas y escenarios de aceptación

| ID | Escenario | Resultado esperado |
| :--- | :--- | :--- |
| `F-01` | Docente crea evaluación con 4 preguntas y habilidades. | Evaluación guardada; preguntas, puntajes y habilidades visibles al reabrir. |
| `F-02` | Docente intenta publicar pregunta sin respuesta/criterio requerido. | Validación clara; no se publica hasta completar campos obligatorios. |
| `F-03` | Carga una prueba válida para estudiante. | Se crea `submission` y pasa a `pending`/`processing`. |
| `F-04` | OCR reconoce respuestas con confianza suficiente. | Se evalúa y se guardan puntajes, texto y evidencia. |
| `F-05` | OCR no reconoce una respuesta. | Estado `needs_review`; **no** se asigna automáticamente cero por falta de lectura. |
| `F-06` | Dos estudiantes fallan una habilidad de forma similar. | Después de aceptar sus hallazgos, ambos aparecen en la propuesta de grupo de esa habilidad. |
| `F-07` | Un estudiante presenta dos dificultades. | Puede pertenecer a dos grupos superpuestos. |
| `F-08` | Se genera una recomendación. | Se guarda como `proposed`; no se aplica hasta aprobación docente. |
| `F-09` | Docente registra una intervención. | Intervención queda asociada a recomendación, fecha y participantes. |
| `F-10` | Se procesa reevaluación enlazada. | Se calcula comparativa por habilidad y estudiante. |
| `F-11` | Las pruebas inicial y posterior no miden las mismas habilidades. | Dashboard advierte que la comparación no es directa o excluye métricas no comparables. |
| `F-12` | Falla el proveedor de IA/OCR. | Workflow registra fallo (`failed`), conserva prueba y permite reintentar/revisar. |
| `F-13` | El modelo propone un paso inexistente o un prerrequisito sin vínculo. | FastAPI descarta la propuesta. La hipótesis respaldada queda en `pending_review`. |
| `F-14` | El estudiante usa un método correcto diferente. | La equivalencia matemática recibe crédito y los criterios de procedimiento se verifican según su regla. |
| `F-15` | n8n repite un callback de una entrega completada. | FastAPI devuelve el estado vigente y conserva los resultados ya guardados. |

## Verificación automatizada

Usa una base PostgreSQL de pruebas con permiso para crear esquemas. La suite crea y limpia su propio esquema aislado.

```powershell
$env:TEST_DATABASE_URL = 'postgresql://usuario:clave@127.0.0.1:5432/fallaraiz_test'
.\.venv\Scripts\python.exe -m unittest discover -s backend/tests -v
```

Sin `TEST_DATABASE_URL` se ejecutan las pruebas del motor matemático. La suite de integración simula la respuesta de OCR y el despacho a n8n. Para comprobar servicios externos, prueba una foto ficticia en modo proveedor y verifica la ejecución de ambos workflows en n8n con sus credenciales configuradas.
