# FALLARAÍZ — The Classroom Debugger

> **n8n Hackathon Quito 2026 — Build with AI: EduTech (Track 1: Problemáticas de la educación · Categoría Open)**

**FALLARAÍZ** es un asistente de diagnóstico pedagógico para docentes. Analiza respuestas abiertas de una evaluación, detecta patrones observables de errores conceptuales, los relaciona con conocimientos previos (prerrequisitos) y presenta hipótesis explicables respaldadas por evidencia. A partir de las hipótesis aprobadas por el docente, propone actividades de refuerzo diferenciadas y permite comprobar, mediante una evaluación posterior paralela, si hubo una mejora descriptiva observable.

> **Propuesta de valor:** Pasar de *"estos estudiantes obtuvieron una mala nota"* a *"estas son las dificultades conceptuales que aparecen, estas evidencias las respaldan y estas intervenciones podemos probar"*.

---

## Problema

Un docente de Matemáticas de secundaria que enseña ecuaciones de primer grado a un curso de 30 estudiantes observa resultados bajos y variados al corregir una evaluación. Revisar individualmente cada procedimiento, detectar patrones repetidos y rastrear conocimientos previos consume tiempo que el docente no tiene. Si solo se observa la nota final, se termina aplicando el mismo refuerzo a estudiantes que cometieron errores por razones conceptuales distintas.

## Usuario

* **Usuario principal:** Docente de Matemáticas de secundaria.
* **Beneficiario:** Estudiante (recibe apoyo sobre el concepto específico que necesita reforzar, sin ser etiquetado).
* **Usuario secundario:** Coordinador académico (tendencias agregadas por curso/unidad, sin rankings individuales sensibles).

## Evidencia

### 1. Evidencia institucional y académica que sustenta el problema y enfoque
* **Carga docente y diversidad en el aula:** *OECD (2025), Results from TALIS 2024: The Demands of Teaching* y *OECD (2023), Digital Education Outlook* documentan las demandas de tiempo docente y la necesidad de herramientas digitales interoperables que apoyen la labor pedagógica.
* **Minería de respuestas abiertas y patrones de error:** *Michalenko et al. (2017), Data-Mining Textual Responses to Uncover Misconception Patterns* demuestra que analizar respuestas abiertas para identificar patrones de errores conceptuales es una línea técnica viable.
* **Supervisión humana y uso responsable de IA:** *UNESCO (2023), Guidance for Generative AI in Education and Research* respalda nuestro principio de que la IA solo propone hipótesis y el docente siempre revisa y decide.

*(Nota metodológica: estas fuentes sustentan el problema y la viabilidad del enfoque; no afirman validación empírica previa de FALLARAÍZ).*

### 2. Cómo maneja la evidencia el producto (trazabilidad)
Cada patrón mostrado al docente se construye exclusivamente a partir de **evidencia observable** en las respuestas procesadas:
* **Lenguaje basado en evidencia:** el sistema reporta *patrón observado*, *hipótesis pedagógica*, *confianza orientativa* y *limitaciones* (nunca afirma causalidad definitiva ni etiqueta al estudiante).
* **Ejemplo trazable:** ante la pregunta `Desarrolla 3(x + 2)`, respuestas repetidas como `3x + 2` se agrupan bajo `ERR-DIST-PARTIAL` (*Distribución incompleta*), mostrando los fragmentos exactos y los códigos seudónimos (`E01–E30`) que respaldan el patrón.
* **Abstención verificable:** si una respuesta está vacía o es ambigua, se clasifica como `ERR-INSUFFICIENT-EVIDENCE` en lugar de inventar un diagnóstico.

## Alcance MVP

* **Materia y unidad:** Matemáticas — Álgebra inicial y ecuaciones de primer grado.
* **Curso de demostración:** Curso ficticio de **30 estudiantes seudonimizados (`E01–E30`)** con respuestas **100% sintéticas** (sin datos reales de menores).
* **Qué NO es:** No es un chatbot escolar, no califica automáticamente, no reemplaza al docente, no diagnostica trastornos ni clasifica estudiantes, no hace OCR de hojas manuscritas y no es un LMS.

---

## Cómo funciona (Ciclo trazable de 4 etapas)

1. **Evidencia de respuestas:** El docente selecciona la clase demo, carga la evaluación (4 preguntas abiertas) y las respuestas seudonimizadas.
2. **Detección y agrupación de patrones:** El backend crea un `analysis_run` (`queued`), dispara el webhook de **n8n**, que procesa lotes con el **AI Service** usando una taxonomía cerrada de 6 códigos y devuelve etiquetas validadas al backend para agregarlas.
3. **Relación con prerrequisitos:** El backend consulta el grafo curricular (`concepts` y `concept_edges` en PostgreSQL) para mostrar posibles conocimientos previos relacionados, sin afirmar causalidad.
4. **Intervención aprobada y seguimiento:** El docente revisa evidencias y limitaciones, aprueba o edita el diagnóstico, solicita a n8n una intervención diferenciada (`pending_approval → approved`) y registra una evaluación posterior paralela para comparar resultados de forma descriptiva.

---

## Arquitectura

```text
React + Vite + TypeScript (Frontend Docente)
        │ REST / JSON (camelCase)
        ▼
Node.js + Express API (Fuente de verdad) ──────────► PostgreSQL (Neon / Local)
        │                                                    ▲
        │ POST webhook (N8N_WEBHOOK_URL)                     │ Callback interno (INTERNAL_API_TOKEN)
        ▼                                                    │
   n8n Workflows ──────► AI Service (LLM / Fixture) ─────────┘
        │
        └──────────────► Actualización de estados / Intervenciones / Follow-up
```

**Principio arquitectónico:** El backend es la única fuente de verdad de los datos; n8n orquesta los procesos; el servicio de IA interpreta texto y propone contenido acotado; el frontend muestra resultados y recoge decisiones docentes.

Ver detalles completos en [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) y [`docs/API_CONTRACTS.md`](docs/API_CONTRACTS.md).

---

## Stack

| Capa | Tecnología |
| :--- | :--- |
| Frontend | React + Vite + TypeScript |
| Backend | Node.js + Express |
| Base de datos | PostgreSQL (Neon serverless / local) |
| Orquestación | n8n (3 workflows exportables en `n8n/`) |
| Servicio IA | Proveedor LLM vía API HTTP + `FIXTURE_MODE` determinista |
| Despliegue | Vercel + Neon + n8n |

---

## Estructura del repositorio

```text
.
├── README.md
├── PRIOR_WORK.md          # Declaración de trabajo previo vs. hackathon
├── AI_USAGE.md            # Uso responsable y criterio con herramientas de IA
├── LICENSE                # Licencia MIT
├── .env.example           # Variables de entorno (sin secretos)
├── .gitignore
├── data/
│   └── README.md          # Documentación del dataset sintético y privacidad
├── docs/                  # Arquitectura, contratos API, diccionario de datos y demo
└── n8n/                   # Workflows exportables de n8n (sin credenciales)
    ├── 01-diagnose.json
    ├── 02-generate-intervention.json
    ├── 03-followup.json
    └── README.md
```

---

## Requisitos

* Node.js 20+
* PostgreSQL 15+ (o cuenta en Neon)
* Instancia de n8n (Cloud o self-hosted accesible por HTTP/HTTPS)
* API Key de proveedor LLM (opcional: soporta `FIXTURE_MODE=true` sin credenciales externas)

## Configuración (`.env`)

1. Copiar `.env.example` a `.env` en la raíz (y en cada servicio cuando corresponda):
   ```bash
   cp .env.example .env
   ```
2. Completar `DATABASE_URL`, `N8N_WEBHOOK_URL`, `INTERNAL_API_TOKEN` y las variables del proveedor LLM (o dejar `FIXTURE_MODE=true` para demo offline/mock).

## Importar workflows n8n

Los tres workflows oficiales están en [`n8n/`](n8n/):
1. `n8n/01-diagnose.json` — Orquestación de diagnóstico por lotes y callback al backend.
2. `n8n/02-generate-intervention.json` — Generación de borrador de intervención en estado `pending_approval`.
3. `n8n/03-followup.json` — Registro y resumen descriptivo de evaluación posterior.

Consulta [`n8n/README.md`](n8n/README.md) para los pasos exactos de importación, variables y pruebas con `curl`.

---

## Limitaciones conocidas

* El dataset de demostración es **100% sintético** y el currículo cubre únicamente un subconjunto acotado de Álgebra inicial.
* La confianza entregada por el modelo es **orientativa**, no una probabilidad estadística calibrada.
* La evaluación posterior permite una comparación descriptiva; no constituye prueba causal de eficacia pedagógica.
* Toda intervención requiere revisión y aprobación explícita del docente.

## Privacidad y uso de datos sintéticos

* No se utilizan datos reales de menores ni información personal identificable (PII).
* Los estudiantes del curso demo se identifican exclusivamente por códigos seudónimos (`E01–E30`).
* No se almacenan API keys, tokens ni credenciales en el repositorio ni en los JSON exportados de n8n.

Ver [`data/README.md`](data/README.md) y [`AI_USAGE.md`](AI_USAGE.md).

## Referencias

Consulta las fuentes institucionales y académicas en [`docs/sources/references.md`](docs/sources/references.md).
