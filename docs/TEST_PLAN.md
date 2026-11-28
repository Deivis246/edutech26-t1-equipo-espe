# Plan de Pruebas y Escenarios de Aceptación (`F-01` a `F-12`)

| ID | Escenario | Resultado esperado |
| :--- | :--- | :--- |
| `F-01` | Docente crea evaluación con 4 preguntas y habilidades. | Evaluación guardada; preguntas, puntajes y habilidades visibles al reabrir. |
| `F-02` | Docente intenta publicar pregunta sin respuesta/criterio requerido. | Validación clara; no se publica hasta completar campos obligatorios. |
| `F-03` | Carga una prueba válida para estudiante. | Se crea `submission` y pasa a `pending`/`processing`. |
| `F-04` | OCR reconoce respuestas con confianza suficiente. | Se evalúa y se guardan puntajes, texto y evidencia. |
| `F-05` | OCR no reconoce una respuesta. | Estado `needs_review`; **no** se asigna automáticamente cero por falta de lectura. |
| `F-06` | Dos estudiantes fallan una habilidad de forma similar. | Aparecen en el grupo de esa habilidad con evidencia. |
| `F-07` | Un estudiante presenta dos dificultades. | Puede pertenecer a dos grupos superpuestos. |
| `F-08` | Se genera una recomendación. | Se guarda como `proposed`; no se aplica hasta aprobación docente. |
| `F-09` | Docente registra una intervención. | Intervención queda asociada a recomendación, fecha y participantes. |
| `F-10` | Se procesa reevaluación enlazada. | Se calcula comparativa por habilidad y estudiante. |
| `F-11` | Las pruebas inicial y posterior no miden las mismas habilidades. | Dashboard advierte que la comparación no es directa o excluye métricas no comparables. |
| `F-12` | Falla el proveedor de IA/OCR. | Workflow registra fallo (`failed`), conserva prueba y permite reintentar/revisar. |
