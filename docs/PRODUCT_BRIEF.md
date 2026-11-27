# Product Brief — FALLARAÍZ (The Classroom Debugger)

## Propuesta de valor
FALLARAÍZ ayuda al docente a pasar de *"estos estudiantes obtuvieron una mala nota"* a *"estas son las dificultades conceptuales que aparecen, estas evidencias las respaldan y estas intervenciones podemos probar"*.

## Alcance MVP (21 horas)
* **Asignatura:** Matemáticas — Álgebra inicial y ecuaciones de primer grado.
* **Curso demo:** 30 estudiantes seudonimizados (`E01–E30`), respuestas 100% sintéticas.
* **Recorrido imprescindible:**
  1. Seleccionar clase demo y evaluación (4 preguntas abiertas).
  2. Ingresar o cargar respuestas preparadas.
  3. Disparar análisis vía webhook n8n desde el backend y visualizar estado (`queued`, `processing`, `completed`, `failed`).
  4. Mostrar 2–3 patrones de error con evidencias reales, códigos `E01–E30`, confianza orientativa, limitaciones y prerrequisitos del catálogo.
  5. Permitir al docente aprobar, editar o rechazar el diagnóstico y la intervención propuesta.
  6. Registrar evaluación paralela posterior y visualizar comparación descriptiva.

## Exclusiones explícitas (Won't Have)
* OCR de hojas manuscritas.
* Integraciones reales con Runachay, Moodle u otros LMS.
* Aplicación móvil nativa o modo offline.
* Predicción de deserción, calificaciones finales o diagnósticos clínicos/emocionales.
* Fine-tuning de modelos propios o grafo curricular nacional completo.
