# FALLARAÍZ — Plan Maestro (Hackathon n8n Quito 2026)

> **n8n Hackathon Quito 2026 — Build with AI: EduTech · Categoría Open**

**FALLARAÍZ** es una plataforma de apoyo docente que convierte evaluaciones tradicionales en un **ciclo cerrado de calificación asistida, diagnóstico por habilidades, refuerzo y seguimiento del aprendizaje**, con el docente como responsable de revisar, corregir y aprobar las decisiones.

No se limita a entregar una nota: reconoce respuestas de pruebas manuscritas (imágenes/PDF), califica con criterios configurables y evidencia, detecta patrones de dificultad por habilidad, agrupa estudiantes (permitiendo pertenencia múltiple), propone actividades de refuerzo y compara la evolución tras una reevaluación enlazada.

> **Propuesta de valor:** Pasar de una calificación aislada a un seguimiento basado en habilidades, evidencia de respuestas y comparación antes/después.

---

## Problema

Después de calificar una prueba, al docente le resulta difícil identificar con rapidez qué errores conceptuales se repiten, qué estudiantes comparten una misma dificultad y si las actividades de refuerzo posteriores produjeron una mejora observable. Corregir manualmente procedimiento por procedimiento y cruzar habilidades consume tiempo que el profesor no tiene.

## Usuario

* **Usuario principal:** Docente que configura evaluaciones (preguntas, puntaje, respuesta esperada, habilidad y rúbrica), carga pruebas, revisa casos dudosos (`needs_review`), aprueba grupos/recomendaciones y registra intervenciones.
* **Usuario secundario:** Estudiante que recibe actividades de refuerzo enfocadas en las habilidades que necesita fortalecer y vuelve a ser evaluado.

## Evidencia

### 1. Evidencia institucional y académica que sustenta el problema y enfoque
* **Carga docente y diversidad en el aula:** *OECD (2025), Results from TALIS 2024: The Demands of Teaching* y *OECD (2023), Digital Education Outlook* documentan las demandas de tiempo docente y la necesidad de herramientas digitales que apoyen la labor pedagógica.
* **Análisis de respuestas abiertas y patrones de error:** *Michalenko et al. (2017), Data-Mining Textual Responses to Uncover Misconception Patterns* demuestra la viabilidad técnica de detectar patrones de errores conceptuales en respuestas abiertas.
* **Supervisión humana y uso responsable de IA:** *UNESCO (2023), Guidance for Generative AI in Education and Research* respalda nuestro diseño *human-in-the-loop*: la IA apoya el reconocimiento, calificación y diagnóstico, pero el docente siempre valida casos dudosos y aprueba recomendaciones.

*(Nota metodológica: estas fuentes sustentan el problema y el enfoque; no afirman validación empírica previa de FALLARAÍZ).*

### 2. Evidencia observable dentro del producto
* Cada puntaje y error sugerido muestra la **transcripción reconocida**, la **evidencia textual/paso** que lo sustenta, la **habilidad asociada** y el **nivel de confianza**.
* **No se confunde texto no reconocido con respuesta incorrecta:** si la lectura OCR/visión tiene baja confianza, la prueba pasa a **`needs_review`** (sin asignar cero automáticamente) mostrando imagen y transcripción tentativa al docente.
* **Sin sobrediagnóstico ni causalidad forzada:** se describe *"posible dificultad observada"* y la comparativa antes/después muestra cambios descriptivos verificando que las habilidades comparadas sean equivalentes.

---

## Ciclo cerrado de 7 pasos

1. **Configurar:** El docente crea la evaluación, preguntas, puntajes, respuesta esperada, habilidad y criterios/rúbrica desde la interfaz.
2. **Evaluar:** Carga fotografías o PDF de las pruebas por estudiante; el sistema extrae respuestas (OCR/visión), aplica reglas de calificación (incluyendo `SymPy` para expresiones matemáticas compatibles) y genera puntaje + evidencia + confianza.
3. **Diagnosticar:** Clasifica errores en categorías controladas y agrupa estudiantes por habilidades con dificultad (un estudiante puede pertenecer a varios grupos).
4. **Recomendar:** Propone actividades de refuerzo por grupo con evidencia y objetivo (`proposed`).
5. **Intervenir:** El docente aprueba, edita o descarta las recomendaciones y registra la intervención aplicada.
6. **Volver a evaluar:** Carga una reevaluación enlazada a la evaluación inicial (`baseline_assessment_id`).
7. **Comparar:** El dashboard muestra cambios por estudiante, grupo y habilidad.

---

## Arquitectura

```text
React + TypeScript + Vite (/frontend)
        │ REST / JSON (OpenAPI)
        ▼
Python + FastAPI (/backend) ──────────► PostgreSQL (Neon / Local)
  ├── Motor de evaluación (SymPy)       └── File Storage (Local / Vercel Blob)
  └── Reglas de negocio / Estado
        │                                     ▲
        │ POST Webhook (N8N_WEBHOOK_URL)      │ HTTP Request / Callback interno
        ▼                                     │
   n8n Workflows (/n8n) ──► Proveedor IA / Visión (OCR + Clasificación)
        ├── process_submission.json (incluye ruta needs_review y Error Trigger)
        └── generate_recommendations.json
```

**Decisión de consistencia:** **FastAPI** es el backend único en el MVP (no mezclar Express y FastAPI). **n8n** orquesta el procesamiento asíncrono (OCR, evaluación, revisión y recomendaciones). **PostgreSQL** es la fuente persistente de datos; las imágenes no se guardan como binarios en tablas SQL.

Ver detalles completos en [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) y [`docs/API_CONTRACTS.md`](docs/API_CONTRACTS.md).

---

## Stack

| Componente | Tecnología |
| :--- | :--- |
| Frontend | React + TypeScript + Vite |
| Backend API | Python + FastAPI (único backend) |
| Motor matemático | Python + SymPy (para ejercicios matemáticos compatibles) |
| IA / Visión | Proveedor multimodal / OCR (con adaptador de respaldo para demo) |
| Automatización | n8n (`n8n/process_submission.json`, `n8n/generate_recommendations.json`) |
| Base de datos | PostgreSQL (Neon serverless / local) |
| Almacenamiento de archivos | Carpeta local controlada / Vercel Blob |

---

## Estructura del repositorio

```text
.
├── README.md
├── PRIOR_WORK.md                 # Declaración de trabajo previo vs. hackathon
├── AI_USAGE.md                   # Uso responsable y criterio con herramientas de IA
├── LICENSE                       # Licencia MIT
├── .env.example                  # Variables de entorno (sin secretos)
├── .gitignore
├── data/
│   └── README.md                 # Dataset ficticio (5 estudiantes, 4 ejercicios) y privacidad
├── docs/                         # Arquitectura, contratos API (17 endpoints), pruebas y demo
└── n8n/                          # Workflows exportables de n8n (sin credenciales)
    ├── process_submission.json
    ├── generate_recommendations.json
    └── README.md
```

*(División para 2 integrantes: Persona 1 en `/frontend`; Persona 2 en `/backend`, `/database` y `/n8n`).*

---

## Alcance de la demo (vertical completa)

* **Asignatura:** Matemáticas de secundaria (operaciones inversas, suma de fracciones, propiedad distributiva, traducción verbal-algebraica).
* **Escala verificable:** 1 clase ficticia de **5 estudiantes**, **1 evaluación inicial de 4 ejercicios** (plantilla numerada con fotos claras) y **1 reevaluación enlazada**.

## Configuración (`.env`)

1. Copiar `.env.example` a `.env`:
   ```bash
   cp .env.example .env
   ```
2. Configurar `DATABASE_URL`, `N8N_WEBHOOK_URL`, `INTERNAL_API_TOKEN`, las credenciales del proveedor de Visión/LLM (o modo adaptador/demo) y `VITE_API_BASE_URL`.

## Workflows n8n

Los workflows exportables sin secretos están en [`n8n/`](n8n/):
* [`n8n/process_submission.json`](n8n/process_submission.json) — Procesamiento de prueba cargada (OCR/visión → validación de confianza/`needs_review` → calificación/SymPy → clasificación → persistencia).
* [`n8n/generate_recommendations.json`](n8n/generate_recommendations.json) — Generación de recomendaciones por grupo/habilidad en estado `proposed`.

Consulta [`n8n/README.md`](n8n/README.md) para instrucciones de importación y variables.

## Privacidad y datos ficticios

Para la hackathon se utilizan **estudiantes, nombres e imágenes ficticias o material autorizado**, sin exponer datos personales reales. Ver [`data/README.md`](data/README.md) y [`AI_USAGE.md`](AI_USAGE.md).

## Referencias

Ver [`docs/sources/references.md`](docs/sources/references.md).
