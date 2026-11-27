# Datos de Demostración y Privacidad (`data/`)

> **Declaración importante:** Todos los datos utilizados en FALLARAÍZ para la demostración de la hackathon son **100% sintéticos**. No se utilizan nombres, correos, identificaciones ni respuestas reales de menores de edad ni de instituciones educativas reales.

---

## 1. Descripción del Dataset Sintético

* **Contexto ficticio:** Curso de educación secundaria en Ecuador, asignatura **Matemáticas — Álgebra inicial y ecuaciones de primer grado**.
* **Estudiantes:** 30 estudiantes seudonimizados identificados únicamente por códigos estables **`E01` a `E30`**.
* **Evaluación inicial:** 4 preguntas abiertas breves asociadas a conceptos del grafo curricular (propiedad distributiva, igualdad/operaciones equivalentes, manejo de signos/fracciones y traducción verbal-algebraica).
* **Distribución de respuestas:** Incluye deliberadamente:
  * Respuestas correctas (no deben etiquetarse como error).
  * Errores conceptuales repetidos (para formar patrones colectivos trazables).
  * Errores aislados.
  * Respuestas ambiguas o vacías (para probar abstención con `ERR-INSUFFICIENT-EVIDENCE`).
* **Evaluación posterior paralela (Follow-up):** Preguntas nuevas con números y contextos diferentes que evalúan los mismos conceptos para medir transferencia y mostrar un cambio descriptivo, sin afirmar causalidad.

---

## 2. Taxonomía Cerrada de Errores (MVP)

| Código | Nombre | Indicador observable |
| :--- | :--- | :--- |
| `ERR-DIST-PARTIAL` | Distribución incompleta | El factor externo multiplica solo uno de los términos (ej. `3(x + 2) → 3x + 2`). |
| `ERR-EQUALITY-IMBALANCE` | Operación no equivalente | Se modifica un lado de la igualdad sin conservar equivalencia. |
| `ERR-SIGN-OPERATION` | Manejo de signos | Error al sumar/restar términos o al operar con signos negativos. |
| `ERR-FRACTION-OP` | Operación con fracciones | Error de denominador común, equivalencia o simplificación. |
| `ERR-WORD-TRANSLATION` | Traducción verbal-algebraica | La ecuación planteada no representa las relaciones del enunciado. |
| `ERR-INSUFFICIENT-EVIDENCE` | Evidencia insuficiente | Respuesta vacía, ilegible o demasiado breve para clasificar. |

---

## 3. Grafo Curricular Base

Relaciones permitidas entre conceptos: `PREREQUISITE_OF`, `SUPPORTS`, `RELATED_TO`.

```text
ARITH-OPERATIONS
 ├──► FRACTIONS-OPERATIONS
 ├──► ALG-EQUIVALENCE
 ├──► ALG-DISTRIBUTIVE
 ├──► ALG-LINEAR-EQUATIONS
 └──► ALG-WORD-PROBLEMS
```

*(Modelo demostrativo acotado para el MVP; no pretende sustituir el currículo nacional completo).*

---

## 4. Reglas de Privacidad y Ética

1. Nunca almacenar nombres reales, correos, cédulas ni datos sensibles.
2. Nunca enviar PII a proveedores LLM externos.
3. No usar los datos ni el diagnóstico para rankear, castigar o etiquetar estudiantes.
4. Mantener la trazabilidad exacta entre cada patrón diagnosticado y los fragmentos textuales de respuesta por código `E01–E30`.
