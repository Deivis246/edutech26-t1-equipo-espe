# Guion de Demo y Pitch de 3 Minutos

## Estructura sugerida del Pitch (180 segundos)
1. **Problema (25 s):** Las notas muestran cuánto obtuvo el estudiante, pero no siempre hacen visible qué habilidad necesita reforzar ni si el refuerzo funcionó.
2. **Solución (35 s):** FALLARAÍZ convierte evaluaciones tradicionales en un ciclo cerrado de calificación asistida, diagnóstico por habilidades, intervención y seguimiento.
3. **Demo en vivo (90 s):**
   * Crear evaluación de 4 ejercicios (operaciones inversas, suma de fracciones, propiedad distributiva, traducción verbal-algebraica) con puntaje, habilidad y rúbrica.
   * Cargar pruebas manuscritas de 5 estudiantes ficticios (plantilla numerada).
   * Mostrar ejecución real de **n8n** (`process_submission.json`): OCR/visión, calificación/SymPy y manejo de baja confianza (`needs_review`) revisado por el docente.
   * Mostrar diagnóstico por habilidades (grupos superpuestos), aprobar una recomendación y registrar la intervención.
   * Cargar reevaluación enlazada y mostrar la comparativa inicial vs. posterior por estudiante y habilidad.
4. **Impacto y viabilidad (30 s):** El docente mantiene el control; la plataforma organiza evidencias y facilita decisiones de refuerzo.
5. **Cierre (10 s):** *"No solo medimos una nota: hacemos visible la evolución de habilidades."*

## Reglas de transparencia en la demo
* No presentar datos ficticios o de respaldo como si fueran datos reales.
* Distinguir claramente qué parte fue reconocida automáticamente y qué parte fue revisada por el docente.
