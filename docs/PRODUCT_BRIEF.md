# Product Brief — FALLARAÍZ

## Propuesta de valor
Pasar de una calificación aislada a un seguimiento basado en habilidades, evidencia de respuestas y comparación antes/después, con el docente como responsable de validar y orientar las decisiones.

## Ciclo cerrado de 7 pasos
1. **Configurar:** El docente crea una evaluación con preguntas, puntajes, respuesta esperada, habilidad y criterios/rúbrica.
2. **Evaluar:** Carga pruebas manuscritas (imágenes/PDF) por estudiante; el sistema extrae respuestas (OCR/visión), aplica reglas de calificación (con SymPy cuando aplique) y devuelve puntaje, confianza y evidencia.
3. **Diagnosticar:** Detecta errores observables en categorías controladas y agrupa estudiantes por habilidades que necesitan refuerzo (un estudiante puede pertenecer a varios grupos).
4. **Recomendar:** Propone actividades o estrategias concretas por grupo en estado `proposed`.
5. **Intervenir:** El docente revisa casos dudosos (`needs_review`), aprueba/edita/descarta recomendaciones y registra la intervención aplicada.
6. **Volver a evaluar:** Registra una reevaluación enlazada a la evaluación inicial (`baseline_assessment_id`).
7. **Comparar:** El dashboard muestra cambios entre la evaluación inicial y la posterior por estudiante, grupo y habilidad.

## Alcance funcional del MVP (2 integrantes)

| Módulo | Incluido en el MVP | Fuera del alcance inicial |
| :--- | :--- | :--- |
| Configuración de evaluación | Crear evaluación, asignatura/curso, preguntas, puntaje, respuesta esperada, habilidad y criterios/rúbrica simples. | Banco institucional complejo, importación masiva desde LMS. |
| Carga de pruebas | Carga de imágenes/PDF por estudiante, asignación a evaluación y estado de procesamiento. | Aplicación móvil nativa y carga offline. |
| Reconocimiento y calificación | Extraer respuestas (OCR/visión), comparar con criterios (y SymPy) y devolver puntaje con nivel de confianza y evidencia; baja confianza va a `needs_review`. | Garantizar lectura perfecta de cualquier caligrafía o formato. |
| Diagnóstico | Clasificar errores en categorías predefinidas y resumir habilidades con dificultades. | Diagnóstico clínico o afirmaciones definitivas sobre capacidad del estudiante. |
| Grupos y recomendaciones | Agrupar por habilidad (pertenencia múltiple) y proponer actividades para aprobación docente. | Personalización curricular completa o recomendación autónoma sin aprobación. |
| Intervención y reevaluación | Registrar qué acción se aplicó y cargar una evaluación posterior enlazada. | Gestión completa de clases, tareas y calificaciones oficiales. |
| Comparativa | Comparar resultados iniciales y posteriores por estudiante, grupo y habilidad (advirtiendo si no son comparables). | Predicciones de rendimiento de largo plazo. |

## Escala de la demo
* **Curso ficticio:** 1 clase de Matemáticas de secundaria con **5 estudiantes ficticios**.
* **Evaluación inicial:** 4 ejercicios (operaciones inversas, suma de fracciones, propiedad distributiva, traducción verbal-algebraica).
* **Frontend:** 10 pantallas mínimas (Inicio/Cursos, Crear evaluación, Detalle de evaluación, Carga de pruebas, Procesamiento, Resultados, Diagnóstico de aula, Recomendaciones, Intervención, Comparativa).
