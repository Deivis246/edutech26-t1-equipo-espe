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

1. **Reconocimiento de escritura (OCR / Visión multimodal):**
   * Extrae respuestas manuscritas por pregunta desde imágenes/PDF cargados con plantilla numerada.
   * **Regla de seguridad:** Si la confianza de lectura es baja o faltan respuestas, **no se inventa texto ni se asigna cero automáticamente**; n8n enruta la prueba a estado **`needs_review`** para revisión docente junto a la imagen original.
2. **Calificación asistida (Reglas + SymPy):**
   * Las expresiones matemáticas compatibles se validan de forma determinista con **SymPy** junto a la rúbrica configurada por el docente (permitiendo crédito parcial). No se depende de SymPy para comprensión pedagógica.
3. **Diagnóstico de errores y agrupación:**
   * Con `GEMINI_API_KEY` configurada, Gemini Developer API analiza las respuestas usando habilidades y prerrequisitos del catálogo; debe citar un paso literal. FastAPI valida que el concepto y la evidencia pertenezcan al catálogo y a la transcripción. El OCR permanece local con `DEMO_MOCK_AI=true`.
   * Los estudiantes con la misma dificultad respaldada se agrupan automáticamente como propuesta. El docente puede editar integrantes y aprobarla. Sin `GEMINI_API_KEY` solo se producen reglas heurísticas.
   * La cuota gratuita de Google AI Studio indica que el contenido puede usarse para mejorar sus productos. El diagnóstico no envía nombres ni identificadores de estudiantes, pero sí enunciados y procedimientos; para datos reales se requiere autorización institucional y de los participantes.
4. **Recomendaciones:**
   * Las actividades se generan en formato JSON restringido a partir de un catálogo permitido y se guardan en estado **`proposed`**, requiriendo aprobación explícita del docente.

---

## 3. Guardrails y principio rector

* **No sobrediagnosticar:** el sistema indica *"posible dificultad observada"*, nunca afirma capacidad definitiva del estudiante por un único error.
* **No afirmar causalidad en reevaluación:** la comparativa antes/después es descriptiva y advierte si las pruebas no miden exactamente las mismas habilidades.
* **Privacidad:** no se envían nombres reales ni datos personales innecesarios al proveedor de IA; se usan identificadores internos y datos ficticios en la demo.
* **Control docente:** queda registrado qué parte fue reconocida automáticamente y qué parte fue revisada o corregida por el profesor.
