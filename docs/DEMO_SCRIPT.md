# Guion de Demo Cronometrado (3 minutos)

| Tiempo | Qué mostrar | Mensaje clave |
| :--- | :--- | :--- |
| `0:00–0:25` | Dashboard con curso demo de 30 estudiantes (`E01–E30`). | *"Un docente puede ver notas, pero no siempre sabe qué concepto está detrás de los errores."* |
| `0:25–0:50` | Evaluación de 4 preguntas y respuestas sintéticas. | *"Estas respuestas son evidencia de una evaluación; usamos datos 100% sintéticos, sin datos reales de menores."* |
| `0:50–1:20` | Pulsar **Analizar**; mostrar n8n ejecutándose y cambio de estado. | *"n8n coordina el flujo entre la API, la base de conocimiento y el análisis IA."* |
| `1:20–1:55` | Mostrar 2–3 patrones con evidencias textuales y códigos `E01–E30`. | *"No etiquetamos estudiantes: agrupamos patrones observables y mostramos qué respuestas los respaldan."* |
| `1:55–2:25` | Abrir prerrequisitos del grafo e intervención propuesta; aprobar como docente. | *"El sistema relaciona el error con conceptos previos y propone una actividad; el docente decide."* |
| `2:25–2:45` | Mostrar resultado de evaluación paralela (follow-up). | *"Después comprobamos si el patrón disminuyó en una tarea nueva. Es seguimiento descriptivo, no prueba causal."* |
| `2:45–3:00` | Cierre con propuesta de valor. | *"FALLARAÍZ convierte respuestas en evidencia accionable para el docente."* |

## Plan de contingencia
* Si falla internet o el proveedor LLM: activar `FIXTURE_MODE=true` y declararlo explícitamente.
* Si falla n8n en vivo: mostrar los workflows exportados en `n8n/` y reproducir el callback con fixture declarando la limitación con transparencia.
