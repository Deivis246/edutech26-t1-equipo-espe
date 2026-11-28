# Registro de Decisiones de Arquitectura (ADRs)

## ADR-01: FastAPI como backend único
* **Decisión:** Utilizar `Python + FastAPI` como único backend del MVP junto a `PostgreSQL` (Neon), descartando mezclar Express y FastAPI.
* **Motivo:** Simplifica el trabajo en equipo de 2 personas, entrega documentación OpenAPI automática para el frontend e integra nativamente `SymPy` en Python.

## ADR-02: Calificación asistida con SymPy y ruta obligatoria `needs_review`
* **Decisión:** El sistema extrae respuestas manuscritas mediante OCR/visión multimodal y califica según rúbrica + `SymPy` (en expresiones matemáticas compatibles). Cuando la lectura tiene baja confianza, la prueba pasa a estado `needs_review` sin calcular nota definitiva ni asignar cero.
* **Motivo:** Evita penalizar al estudiante por fallos de lectura de caligrafía y mantiene al docente en control.

## ADR-03: Almacenamiento de archivos fuera de PostgreSQL
* **Decisión:** Guardar las imágenes/PDF de pruebas en carpeta controlada o almacenamiento de objetos (ej. Vercel Blob) y persistir únicamente `file_ref` en PostgreSQL.
* **Motivo:** Evita inflar la base de datos con binarios pesados y mantiene ágiles las consultas y migraciones.

## ADR-04: Demo vertical de 5 estudiantes y reevaluación comparable
* **Decisión:** Demostrar el ciclo completo con 1 clase ficticia de 5 estudiantes, 4 ejercicios y 1 reevaluación enlazada por `baseline_assessment_id`, advirtiendo cuando las habilidades medidas no son directamente comparables.
* **Motivo:** Una demo vertical verificable de principio a fin es más sólida y honesta que una simulación masiva frágil.
