# AI USAGE — Declaración de Uso de Inteligencia Artificial

En **FALLARAÍZ**, la Inteligencia Artificial se utiliza en dos niveles claramente diferenciados: **(1) como herramienta de apoyo durante el desarrollo** y **(2) como componente acotado dentro del producto**. En ambos casos aplicamos supervisión humana, trazabilidad y límites explícitos.

---

## 1. Uso de IA durante el desarrollo del proyecto

| Área | Herramienta / Modelo | Cómo se usó | Criterio y validación humana aplicada |
| :--- | :--- | :--- | :--- |
| Documentación y contratos | Asistente IA en IDE (Antigravity) | Estructuración de documentación técnica (`docs/`), plantillas base y verificación de consistencia de contratos A–F. | El equipo revisó y congeló manualmente el alcance MVP, las reglas éticas, los contratos API y las referencias bibliográficas (sin inventar cifras ni citas). |
| Prototipado y Frontend | Figma + asistente IA | Apoyo en layout de las 7 pantallas MVP y generación iterativa de componentes React/Vite/TS. | Validación manual de UX docente: eliminación de rankings estigmatizantes, visibilidad obligatoria de evidencias/limitaciones y prueba en resolución `1366×768`. |
| Backend y Base de datos | Asistente IA | Apoyo en creación de migraciones SQL, validadores, manejo de errores y tests unitarios. | Revisión de seguridad: consultas parametrizadas, cero llamadas directas al LLM desde frontend/backend, idempotencia por `runId` y cero secretos en Git. |
| Orquestación n8n | n8n + asistente IA | Diseño de estructura de workflows, manejo de errores, timeouts y limpieza de exports JSON. | Validación de que n8n cumpla un rol real de orquestación y que ningún JSON exportado contenga API keys o credenciales. |
| Dataset sintético y catálogo | Asistente IA + revisión humana | Generación asistida de respuestas sintéticas variadas (`E01–E30`) para Álgebra inicial. | Revisión pedagógica humana para asegurar variedad realista (respuestas correctas, errores repetidos, aislados, ambiguos y vacíos) sin manipular la distribución. |

---

## 2. Uso de IA dentro del producto (AI Service)

* **Rol acotado:** El servicio de IA **solo propone** etiquetas estructuradas de error a partir de una taxonomía cerrada de 6 códigos (`ERR-DIST-PARTIAL`, `ERR-EQUALITY-IMBALANCE`, `ERR-SIGN-OPERATION`, `ERR-FRACTION-OP`, `ERR-WORD-TRANSLATION`, `ERR-INSUFFICIENT-EVIDENCE`) y genera borradores de actividades de refuerzo.
* **Qué NO hace la IA en el producto:**
  * No calcula conteos agregados (eso lo hace el backend de forma determinista).
  * No inventa códigos de error fuera de la taxonomía permitida.
  * No infiere condiciones clínicas, emocionales, familiares ni capacidad intelectual.
  * No asigna intervenciones ni califica estudiantes automáticamente.
* **Guardrails técnicos implementados:**
  * Validación estricta de esquema JSON en entrada y salida.
  * Abstención explícita (`ERR-INSUFFICIENT-EVIDENCE`) cuando la respuesta está vacía o es ambigua.
  * Registro obligatorio de `model` y `promptVersion` en cada ejecución (`analysis_runs`).
  * Modo `FIXTURE_MODE=true` determinista para contingencia y pruebas reproducibles (siempre declarado honestamente si se usa).
  * Validación humana previa a la demo sobre una muestra de 12 respuestas para medir coincidencia de etiquetas, abstención adecuada y trazabilidad.

---

## 3. Principio rector

> La IA acelera la detección de patrones y la preparación de propuestas, pero **el criterio pedagógico, la validación de evidencias y la decisión final pertenecen siempre al docente** (alineado con *UNESCO, Guidance for Generative AI in Education and Research, 2023*).
