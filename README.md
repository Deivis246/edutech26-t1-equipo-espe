# FALLARAÍZ — Plan Maestro (Hackathon n8n Quito 2026)

> **n8n Hackathon Quito 2026 — Build with AI: EduTech · Categoría Open**

**FALLARAÍZ** es una plataforma de apoyo docente que convierte evaluaciones tradicionales en un **ciclo cerrado de calificación asistida, diagnóstico por habilidades, refuerzo y seguimiento del aprendizaje**, con el docente como responsable de revisar, corregir y aprobar las decisiones.

No se limita a entregar una nota: reconoce respuestas de pruebas manuscritas (imágenes/PDF), califica con criterios configurables y evidencia, detecta patrones de dificultad por habilidad, agrupa estudiantes (permitiendo pertenencia múltiple), propone actividades de refuerzo y compara la evolución tras una reevaluación enlazada.

> **Propuesta de valor:** Pasar de una calificación aislada a un seguimiento basado en habilidades, evidencia de respuestas y comparación antes/después.

Las dificultades de prerrequisitos aparecen como hipótesis separadas de los errores observados en la rúbrica. Una propuesta muestra el paso exacto, el concepto relacionado y una actividad de verificación. Los hallazgos aceptados por el docente pueden alimentar grupos de refuerzo.

---

## Problema

Después de calificar una prueba, al docente le resulta difícil identificar con rapidez qué errores conceptuales se repiten, qué estudiantes comparten una misma dificultad y si las actividades de refuerzo posteriores produjeron una mejora observable. Corregir manualmente procedimiento por procedimiento y cruzar habilidades consume tiempo que el profesor no tiene.

## Usuario

* **Usuario principal:** Docente que configura evaluaciones (preguntas, puntaje, respuesta esperada, habilidad y rúbrica), carga pruebas, revisa casos dudosos (`needs_review`), aprueba grupos/recomendaciones y registra intervenciones.
* **Usuario secundario:** Estudiante que recibe actividades de refuerzo enfocadas en las habilidades que necesita fortalecer y vuelve a ser evaluado.

## Evidencia

### 1. Evidencia institucional y académica que sustenta el problema y enfoque
* **Carga docente y demandas del aula:** *OECD (2025), Results from TALIS 2024: The Demands of Teaching* ([fuente](https://www.oecd.org/en/publications/results-from-talis-2024_90df6235-en/full-report/the-demands-of-teaching_0e941e2f.html)) y *OECD (2023), Digital Education Outlook* documentan la sobrecarga operativa del profesorado y la necesidad de herramientas digitales de apoyo pedagógico.
* **Problemática educativa y diagnóstico en el contexto hispanohablante:** Los estudios de *Dialnet* ([código 10876459](https://dialnet.unirioja.es/servlet/articulo?codigo=10876459)) y *CICIAP · Ideas & Voces* ([artículo 237](https://ciciap.org/ideasvoces/index.php/BCIV/article/view/237)) respaldan la necesidad de detectar brechas de aprendizaje a tiempo y acompañar la retroalimentación formativa sin saturar al docente.
* **Análisis de respuestas abiertas y patrones de error:** *Michalenko et al. (2017), Data-Mining Textual Responses to Uncover Misconception Patterns* demuestra la viabilidad técnica de detectar patrones de errores conceptuales en respuestas abiertas.
* **Supervisión humana y uso responsable de IA:** *UNESCO (2023), Guidance for Generative AI in Education and Research* respalda nuestro diseño *human-in-the-loop*: la IA apoya el reconocimiento, calificación y diagnóstico, pero el docente siempre valida casos dudosos y aprueba recomendaciones.

*(Nota metodológica: estas fuentes sustentan el problema y el enfoque; no afirman validación empírica previa de FALLARAÍZ).*

### 2. Qué NO resuelve este MVP (alcance acotado)
* **No sustituye el juicio pedagógico ni el sistema oficial de notas:** todas las lecturas dudosas (`needs_review`), hallazgos y grupos de refuerzo quedan sujetos a aprobación o edición docente.
* **No evalúa ensayos abiertos extensos ni asignaturas ajenas a notación matemática/numérica en esta etapa:** está optimizado para ejercicios de Matemáticas de secundaria con procedimiento paso a paso, ecuaciones lineales/cuadráticas, fracciones y expresiones algebraicas.
* **No realiza diagnóstico psicológico ni etiquetado definitivo del estudiante:** solo describe posibles dificultades observables respaldadas en pasos literales de la entrega.

### 3. Evidencia observable dentro del producto
* Cada puntaje y error sugerido muestra la **transcripción reconocida**, la **evidencia textual/paso** que lo sustenta, la **habilidad asociada** y el **nivel de confianza**.
* **Calificación automática y revisión excepcional.** Una respuesta legible y comparable recibe la nota de su rúbrica, sea correcta o incorrecta. Solo se pide revisión si falta una lectura fiable, no está claro a qué pregunta corresponde el texto o la respuesta final no se puede interpretar para asignar los puntos. La entrega muestra el motivo junto al archivo y conserva las notas de las demás respuestas.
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

React consume la API de FastAPI. FastAPI administra PostgreSQL, archivos, calificación con SymPy y diagnóstico asistido por IA. n8n recibe los IDs de los trabajos y llama al backend mediante callbacks autenticados. El modo local puede ejecutar el mismo flujo con texto digitado y datos ficticios.

Ver [arquitectura](docs/ARCHITECTURE.md) y [contratos de la API](docs/API_CONTRACTS.md).

---

## Stack

| Componente | Tecnología |
| :--- | :--- |
| Frontend | React + TypeScript + Vite (diseño institucional Eight Academy) |
| Backend API | Python + FastAPI (único backend) |
| Motor matemático | Python + SymPy (lineales, cuadráticas, fracciones, equivalencias y LaTeX/HME100K) |
| OCR / Visión | RapidOCR + PyPDFium2 en local y proveedor multimodal con fallback |
| IA generativa y asistente | Cola multi-IA (`Gemini → xAI → Groq → OpenRouter → OpenAI`) + asistente RAG con voz (`edge-tts` / `gTTS`) |
| Automatización | n8n (`n8n/process_submission.json`, `n8n/generate_recommendations.json`) |
| Base de datos | PostgreSQL (local en Docker / Neon serverless) |
| Almacenamiento de archivos | Disco local controlado (`uploads/`) o Vercel Blob privado |

---

## Viabilidad e impacto en la institución educativa

* **Quién la usa:** Docentes de Matemáticas (registro rápido de pruebas en hoja, validación de casos `needs_review`, gestión de grupos de refuerzo y seguimiento longitudinal) y coordinación académica (visibilidad por curso y evolución entre diagnóstico inicial y reevaluación).
* **Quién la sostiene / adopta:** La institución educativa (por ejemplo, **Eight Academy** u otra unidad educativa de secundaria) sobre infraestructura web estándar, sin exigir hardware especializado a los estudiantes porque las entregas pueden subirse como fotos o PDF desde la cámara o computador del docente.
* **Costo aproximado operativo:** Para un piloto institucional (1 a 3 cursos), el despliegue en Vercel + Neon Postgres + Vercel Blob y cuota Free/baja de Gemini Developer API / OCR local mantiene costos cercanos a **\$0–\$25 USD/mes** dependiendo del volumen de llamadas a modelos externos (el OCR local con `RapidOCR` y la calificación matemática con `SymPy` no tienen costo por token).
* **Siguiente paso concreto:** Ejecutar un piloto controlado de 2 semanas en 1 curso real de secundaria (con consentimiento informado e identidades seudonimizadas) midiendo tiempo de corrección ahorrado por evaluación y tasa de coincidencia entre calificación asistida y revisión docente.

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
├── backend/                      # FastAPI, modelo SQL, calificación y pruebas
├── frontend/                     # Panel docente React, TypeScript y Vite
├── database/                     # Creación de tablas y semilla ficticia
├── data/                         # Ejemplos de respuesta y privacidad
├── docs/                         # Arquitectura, contratos, pruebas y demo
└── n8n/                          # Workflows exportables de n8n (sin credenciales)
    ├── process_submission.json
    ├── generate_recommendations.json
    └── README.md
```

*(Equipo de 3 integrantes en desarrollo colaborativo distribuido: `Deivis246`, `Christian-Davidd` y `saoricoder` entre `/frontend`, `/backend`, `/database`, `/n8n` y casos de prueba en `/docs/test_demo`).*

---

## Alcance de la demo (vertical completa)

* **Asignatura:** Matemáticas de secundaria (operaciones inversas, suma de fracciones, propiedad distributiva, traducción verbal-algebraica).
* **Escala verificable:** 1 clase ficticia de **5 estudiantes**, **1 evaluación inicial de 4 ejercicios** (plantilla numerada con fotos claras) y **1 reevaluación enlazada**.

## Arranque rápido para el equipo

Con Docker Desktop abierto (o Docker Engine con Compose), ejecuta desde la raíz del repositorio.

```bash
docker compose up --build
```

Abre el [panel docente local](http://127.0.0.1:5173) cuando los servicios estén listos. Compose instala las dependencias dentro de los contenedores, inicia PostgreSQL y FastAPI, y carga el curso ficticio y sus evaluaciones. Puedes entrar sin token docente. FastAPI analiza automáticamente cada entrega JPG, PNG o PDF. El modo demo usa OCR local. Si habilitas el proveedor de visión, FastAPI usa OCR local cuando el proveedor falla o deja respuestas vacías.

En **Cursos** puedes crear más cursos y agregar estudiantes a cada uno. Para crear una evaluación, selecciónala desde el curso correspondiente; así queda vinculada a su lista de estudiantes.

Si ya tenías Vite o FastAPI corriendo manualmente, deténlos con `Ctrl+C` antes de usar Compose para liberar los puertos `5173` y `8000`. Puedes usar `docker compose logs backend` para revisar el inicio. `docker compose down` detiene el entorno y conserva los datos en los volúmenes locales.

## Arranque manual sin Docker

Usa Python 3.12, Node.js 24 y un servidor PostgreSQL activo. Crea una base vacía llamada `fallaraiz` en PostgreSQL, por ejemplo desde pgAdmin o con `createdb -h 127.0.0.1 -U postgres fallaraiz` si el usuario `postgres` administra tu instalación. Los comandos siguientes se ejecutan desde la raíz en PowerShell.

### Entorno virtual de Python (`.venv`)

La carpeta `.venv` contiene Python y las dependencias instaladas para este proyecto. Está excluida de Git porque es local de cada equipo: **cada integrante que use el arranque manual debe crearla después de clonar el repositorio**. No se descarga con `git pull`, no se copia de otra computadora y no se sube a Git. Si usas Docker Compose, no necesitas crearla: Docker instala las dependencias dentro del contenedor.

En PowerShell, desde la raíz del repositorio:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r backend/requirements.txt
```

Si PowerShell bloquea la activación, puedes dejarla sin activar y ejecutar Python con su ruta completa: `.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt` y `.\.venv\Scripts\python.exe -m database.init_demo --seed`. Para salir del entorno activado usa `deactivate`.

Después copia `.env.example` como `.env`, configura `DATABASE_URL` y continúa con los pasos de arranque manual. No compartas el `.env`; cada persona configura sus propias claves y conexión.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Completa `DATABASE_URL` en el `.env` de la raíz con tu conexión, por ejemplo `postgresql://postgres:TU_CLAVE@127.0.0.1:5432/fallaraiz`. Deja `DEMO_API_TOKEN` y `N8N_WEBHOOK_URL` vacíos y `DEMO_MOCK_AI=true` para usar la demo local. Para diagnóstico generativo sin cargo, crea una clave de Gemini Developer API en un proyecto Free Tier de Google AI Studio **sin asociar facturación** y ponla en `GEMINI_API_KEY`; deja `DEMO_MOCK_AI=true` para mantener el OCR local. En la cuota gratuita Google puede usar el contenido enviado para mejorar sus productos; no envíes datos reales de estudiantes sin autorización. La API puede limitar solicitudes gratuitas.

```powershell
.\.venv\Scripts\python.exe -m database.init_demo --seed
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

Abre `http://127.0.0.1:8000/docs` para consultar y ejecutar las rutas. El script de semilla muestra los IDs de las evaluaciones. [Ejemplos de la demo](data/README.md) · [Pruebas del backend](docs/TEST_PLAN.md)

## Abrir el panel docente local

Con FastAPI activo en el puerto `8000`, ejecuta estos comandos desde otra terminal en la raíz del repositorio.

```powershell
cd frontend
npm ci
npm run dev
```

Abre `http://127.0.0.1:5173`. El panel consume la API real y usa los datos ficticios de PostgreSQL en modo demo. Abre una evaluación semilla, selecciona un estudiante en **Entregas** y pulsa **Usar respuestas de ejemplo** para recorrer el flujo. Si configuraste `DEMO_API_TOKEN`, introdúcelo desde el indicador de conexión del panel.

Ejecuta `npm run build` dentro de `frontend/` para comprobar los tipos y generar la compilación. En desarrollo, Vite reenvía `/api` y `/health` a FastAPI. Para servir la compilación, configura esas rutas en el proxy de tu servidor o establece `VITE_API_BASE_URL` con la URL completa de la API antes de compilar. Configura también el retorno a `index.html` para las rutas del panel.

### Diagnóstico de conexión

| Qué ves | Qué revisar |
| --- | --- |
| `http://127.0.0.1:8000/health` no abre | Inicia FastAPI o, con Compose, ejecuta `docker compose logs backend`. |
| `/health` abre y `/health/ready` devuelve `503` | Lee el mensaje. Puede faltar `DATABASE_URL`, el servidor PostgreSQL o la inicialización con `python -m database.init_demo --seed`. |
| La API devuelve `401` | Revisa el token docente solo si configuraste `DEMO_API_TOKEN`. |

## Workflows n8n

Los workflows exportables están en [`n8n/`](n8n/).

* [Procesar entrega](n8n/process_submission.json) invoca OCR o texto digitado, evaluación, diagnóstico y persistencia en FastAPI.
* [Generar recomendaciones](n8n/generate_recommendations.json) crea propuestas del catálogo para grupos aprobados.

Consulta [`n8n/README.md`](n8n/README.md) para instrucciones de importación y variables.

## Privacidad y datos ficticios

Para la hackathon se utilizan **estudiantes, nombres e imágenes ficticias o material autorizado**, sin exponer datos personales reales. Ver [`data/README.md`](data/README.md) y [`AI_USAGE.md`](AI_USAGE.md).

## Referencias

Ver [`docs/sources/references.md`](docs/sources/references.md).
