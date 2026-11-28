# AI USAGE — Declaración de Uso de Inteligencia Artificial

En **FALLARAÍZ**, la Inteligencia Artificial se utiliza en dos planos diferenciados: **(1) como herramienta de apoyo durante el desarrollo** y **(2) como componente de visión/OCR, clasificación de errores y recomendación dentro del producto**, siempre bajo control y revisión humana.

---

## 1. Uso de IA durante el desarrollo

| Área | Herramienta | Cómo se utilizó | Criterio y validación humana aplicada |
| :--- | :--- | :--- | :--- |
| Documentación y contratos | Asistente IA en IDE (Antigravity) | Estructuración de `README.md`, `docs/`, contratos API (17 endpoints) y plantillas de workflows n8n. | El equipo definió manualmente el alcance de 2 personas, los 10 estados consistentes, las reglas pedagógicas y la verificación de referencias. |
| Prototipado y Frontend | Figma + asistente IA | Diseño del flujo docente de 10 pantallas e implementación iterativa en React + TypeScript + Vite. | Validación manual de usabilidad docente: creación de pruebas sin JSON, visibilidad clara de `needs_review` y prohibición de lógica de calificación en el navegador. |
| Backend, Evaluación y DB | Asistente IA | Apoyo en estructura FastAPI, modelos SQL, integración con SymPy y pruebas unitarias. | Revisión estricta de reglas de calificación, separación entre lectura dudosa (`needs_review`) y error matemático, y cero secretos en código. |
| Orquestación n8n | n8n + asistente IA | Diseño de `process_submission.json` y `generate_recommendations.json` con rutas de error y revisión. | Validación de que n8n orqueste el flujo real sin contener lógica de negocio monolítica ni credenciales embebidas. |

---

## 2. Uso de IA dentro del producto

1. **Reconocimiento de escritura (OCR local + Visión multimodal + normalización HME100K):**
   * Extrae respuestas manuscritas por pregunta desde imágenes/PDF cargados con plantilla numerada (incluyendo marcadores `1.`, `1)`, `(1)` y `①`–`⑩`).
   * **Qué verifica y mejoras aplicadas:** Incorpora limpieza de notación LaTeX y patrones reales observados en el dataset **`SoyVitou/Latex-Math-HME100K`** (fracciones `\frac`, multiplicación/división, porcentajes, igualdades encadenadas, flechas de implicación, ecuaciones cuadráticas y múltiples raíces).
   * **Qué pasa si falla / límites:** Si un proveedor de visión no está disponible o falla, el sistema conmuta al OCR local (`RapidOCR` + `PyPDFium2` con preprocesado de contraste para cuaderno cuadriculado). Si la confianza es inferior a `OCR_CONFIDENCE_THRESHOLD` (`0.75`), faltan respuestas o la expresión final no es interpretable, **no se inventa texto ni se asigna cero automáticamente**: la pregunta se marca en estado **`needs_review`** (orquestado también por n8n) para revisión docente junto al archivo original.
2. **Calificación asistida (Reglas + SymPy):**
   * Las expresiones matemáticas compatibles (lineales, cuadráticas hasta grado 4, fracciones, polinomios y conjuntos de raíces) se validan de forma determinista con **SymPy** junto a la rúbrica configurada por el docente (permitiendo crédito parcial). No se depende de un LLM para calcular puntajes.
3. **Diagnóstico de errores, agrupación y cola multi-IA con fallback:**
   * En diagnóstico pedagógico y en el asistente docente RAG con síntesis de voz (`edge-tts` / `gTTS`), el sistema utiliza una **cola configurable de proveedores (`AI_TEXT_CHAIN`: `gemini → xai → groq → openrouter → openai`)** con *cooldown* automático ante límites `429` o fallos `5xx` para evitar puntos únicos de falla.
   * La IA debe proponer `concept_id` válidos y citar un `step` literal existente en la respuesta del estudiante. FastAPI rechaza y descarta cualquier propuesta con conceptos o evidencias inventadas. Si todas las APIs fallan o no hay claves configuradas, el backend degrada de forma segura a reglas heurísticas sobre el catálogo sin detener la calificación ni inventar hipótesis.
   * Los estudiantes con la misma dificultad respaldada se agrupan automáticamente como propuesta (`proposed`), permitiendo al docente editar integrantes antes de aprobar.
   * La cuota gratuita de Google AI Studio indica que el contenido puede usarse para mejorar sus productos. El diagnóstico no envía nombres ni identificadores reales de estudiantes, sino enunciados y pasos anónimos; para datos reales se requiere autorización institucional y de los participantes.
4. **Recomendaciones:**
   * Las actividades se generan en formato JSON restringido a partir de un catálogo permitido y se guardan en estado **`proposed`**, requiriendo aprobación explícita del docente.

---

## 3. Guardrails y principio rector

* **No sobrediagnosticar:** el sistema indica *"posible dificultad observada"*, nunca afirma capacidad definitiva del estudiante por un único error.
* **No afirmar causalidad en reevaluación:** la comparativa antes/después es descriptiva y advierte si las pruebas no miden exactamente las mismas habilidades.
* **Privacidad:** no se envían nombres reales ni datos personales innecesarios al proveedor de IA; se usan identificadores internos y datos ficticios en la demo.
* **Control docente:** queda registrado qué parte fue reconocida automáticamente y qué parte fue revisada o corregida por el profesor.
