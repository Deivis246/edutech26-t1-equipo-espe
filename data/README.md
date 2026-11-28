# Datos de Demostración y Privacidad (`data/`)

> **Declaración importante:** Para la hackathon se utilizan **estudiantes, nombres e imágenes ficticias o material autorizado**, preparados específicamente para demostrar el ciclo completo de FALLARAÍZ sin exponer datos personales reales de menores.

---

## 1. Escenario de demostración vertical

En lugar de una simulación masiva frágil, la demo utiliza un conjunto pequeño y 100% verificable de extremo a extremo:

* **Curso ficticio:** 1 clase de Matemáticas de secundaria con **5 estudiantes ficticios**.
* **Evaluación inicial:** **4 ejercicios** configurados por el docente desde la interfaz, asociados a habilidades concretas:
  1. Operaciones inversas (ej. `2x + 4 = 10`).
  2. Suma de fracciones.
  3. Propiedad distributiva (ej. `3(x + 2)`).
  4. Traducción de un enunciado verbal a ecuación.
* **Pruebas cargadas (imágenes/PDF):** 5 pruebas manuscritas elaboradas con una **plantilla numerada**, fotografías claras y una sola prueba por archivo para reducir riesgo de OCR, incluyendo al menos un caso con baja confianza para demostrar la ruta **`needs_review`**.
* **Reevaluación enlazada:** 1 evaluación posterior vinculada a la inicial mediante `baseline_assessment_id`, midiendo las mismas habilidades con ejercicios nuevos para calcular la comparativa antes/después.

---

## 2. Reglas de manejo de datos y privacidad

1. **Sin PII innecesaria:** al enviar solicitudes al proveedor de visión/IA se utilizan identificadores internos (`submission_id`, `question_id`), evitando enviar nombres reales.
2. **Validación de archivos:** limitar tipos (PNG, JPG, PDF) y tamaño máximo (`MAX_UPLOAD_MB`), sin almacenar binarios pesados dentro de tablas de PostgreSQL.
3. **Transparencia en la interfaz:** distinguir claramente qué parte fue reconocida automáticamente por OCR/IA, qué parte requirió revisión (`needs_review`) y qué parte fue corregida/aprobada por el docente.
4. **Modo demo etiquetado:** si se muestran datos precargados o un adaptador de respaldo, la interfaz debe etiquetarlo explícitamente como modo demo.

## 3. Reproducir la demo con texto

1. Ejecuta la semilla descrita en el [README](../README.md).
2. Consulta cada evaluación para obtener sus preguntas en orden. Usa [demo_answers.json](demo_answers.json) para construir el campo `answers` de las entregas iniciales y posteriores.
3. En las respuestas iniciales de `est-01` y `est-02`, el paso `1/2+1/3=2/5` permite mostrar la hipótesis de dificultad con fracciones equivalentes. Revisa el paso y registra la verificación docente para aceptar la propuesta.
4. Aprueba el grupo, solicita una recomendación y registra el refuerzo tras aprobarla. Envía las respuestas de reevaluación para ver el cambio en la habilidad medida.
5. Para demostrar la revisión de OCR sin activar el proveedor, reserva uno de los cinco estudiantes y carga un archivo ficticio en vez de enviar su texto inicial. La entrega quedará en `needs_review` hasta que el docente confirme las transcripciones.
