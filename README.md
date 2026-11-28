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

## Cómo ejecutar el proyecto en local (paso a paso)

Esta guía permite levantar **FALLARAÍZ** completo en una computadora local (PostgreSQL + FastAPI + React/Vite) de principio a fin.

### Requisitos previos

* **Opción 1 (Recomendada):** **Docker Desktop** (o Docker Engine con Docker Compose). No requiere instalar Python, Node ni PostgreSQL aparte.
* **Opción 2 (Manual sin Docker):** **Python 3.12**, **Node.js 24** y **PostgreSQL 17** (o compatible) en ejecución.
* **Navegador recomendado:** **Google Chrome** o **Microsoft Edge** para aprovechar todas las funciones del asistente docente, especialmente el dictado por micrófono (`Web Speech API`), ya que navegadores como Brave bloquean este servicio por defecto.

---

### Opción 1 (Recomendada): Arranque completo con Docker Compose

1. **Clona el repositorio y entra a la raíz del proyecto:**

```bash
git clone https://github.com/Deivis246/edutech26-t1-equipo-espe.git
cd edutech26-t1-equipo-espe
```

2. **(Opcional) Crea tu archivo `.env`:**

```powershell
# Windows (PowerShell)
Copy-Item .env.example .env
```

```bash
# macOS / Linux
cp .env.example .env
```

> Sin editar nada del `.env`, la aplicación ya funciona de extremo a extremo en **modo demo** (OCR local con `RapidOCR` + `PyPDFium2` + calificación simbólica con `SymPy` + reglas heurísticas). Si deseas activar diagnóstico generativo y asistente RAG con IA externa, añade al `.env` tu clave en `GEMINI_API_KEY` (y opcionalmente `XAI_API_KEY`, `GROQ_API_KEY` u `OPENROUTER_API_KEY`). Deja `DEMO_API_TOKEN=` vacío para entrar directo en local sin pedir token.

3. **Construye y levanta los servicios (`db`, `backend`, `frontend`):**

```bash
docker compose up --build
```

Al iniciar, Docker Compose:
- Levanta PostgreSQL en segundo plano y espera su `healthcheck`.
- Crea automáticamente todas las tablas y carga los datos iniciales ficticios (`python -m database.init_demo --seed`) antes de arrancar FastAPI en el puerto `8000`.
- Levanta el panel docente Vite/React en el puerto `5173` con proxy automático hacia `/api` y `/health`.

4. **Comprueba que todo esté funcionando:**
- **API lista:** abre [`http://127.0.0.1:8000/health/ready`](http://127.0.0.1:8000/health/ready) (debe devolver `"status": "ok"`) o la documentación interactiva en [`http://127.0.0.1:8000/docs`](http://127.0.0.1:8000/docs).
- **Panel docente:** abre [`http://127.0.0.1:5173`](http://127.0.0.1:5173). El indicador superior derecho mostrará **`API conectada`**.

5. **Cómo probar el flujo completo en vivo dentro del panel:**
   1. **Resumen de aula (`/`):** recorre los cursos con las flechas laterales de la tarjeta principal y observa cómo cambian métricas, evaluaciones recientes y cola de revisión.
   2. **Evaluaciones → Entregas:** abre una evaluación publicada, sube una o varias pruebas en foto (`PNG`/`JPG`) o `PDF` (puedes usar las hojas de ejemplo de [`docs/test_demo/`](docs/test_demo/)) mediante **Subir uno por uno** o **Subir todos los archivos** (`apellido_nombre.jpg`), y pulsa **Mandar a calificar**.
   3. **Revisión de entrega:** haz clic en **Ver entrega** para comprobar la transcripción, la evidencia de calificación con `SymPy` y, si algún ejercicio quedó en `Por revisar` (`needs_review`), confirma o corrige el paso junto al archivo original.
   4. **Hallazgos → Refuerzo:** revisa y valida los hallazgos detectados, aprueba un grupo de refuerzo y genera/aprueba actividades guiadas antes de registrar la intervención.
   5. **Comparativa:** consulta la evolución entre la evaluación inicial y la reevaluación por curso, estudiante o grupo.
   6. **Asistente docente (botón flotante inferior derecho):** pregunta en lenguaje natural sobre desempeño del curso, brechas o grupos de refuerzo (incluye respuesta con gráficas y síntesis de voz).

Comandos útiles para Docker Compose:

```bash
docker compose logs -f backend   # Ver logs del servidor FastAPI en tiempo real
docker compose down              # Detener contenedores conservando la base y archivos locales
docker compose down -v           # Detener y reiniciar la base de datos y subidas desde cero
```

---

### Opción 2: Arranque manual sin Docker

1. **Crea la base de datos vacía `fallaraiz` en PostgreSQL** (desde pgAdmin o terminal):

```bash
createdb -h 127.0.0.1 -U postgres fallaraiz
```

2. **Crea el entorno virtual `.venv` e instala las dependencias de Python** desde la raíz:

```powershell
# Windows (PowerShell)
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
```

```bash
# macOS / Linux
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r backend/requirements.txt
```

3. **Configura `.env` en la raíz:**

```powershell
Copy-Item .env.example .env   # En Linux/macOS: cp .env.example .env
```

Edita `.env` y coloca tu cadena de PostgreSQL en `DATABASE_URL` (por ejemplo `postgresql://postgres:TU_CLAVE@127.0.0.1:5432/fallaraiz`). Deja `DEMO_API_TOKEN=` y `N8N_WEBHOOK_URL=` vacíos para uso local sin autenticación adicional ni n8n externo.

4. **Inicializa las tablas con la semilla ficticia y arranca FastAPI (Terminal 1):**

### Variables para despliegue

No subas `.env` al repositorio: contiene claves privadas y `.gitignore` lo excluye. En el panel de variables de entorno del proveedor donde despliegues el backend, crea `GEMINI_API_KEY` con la clave nueva y configura `GEMINI_TEXT_MODEL=gemini-3.6-flash` y `GEMINI_FALLBACK_MODELS=gemini-3.5-flash-lite,gemini-2.5-flash,gemini-2.5-flash-lite`. Para habilitar los respaldos, configura también `AI_TEXT_CHAIN=gemini,xai,openrouter,openai` y agrega las credenciales que tengas para `XAI_API_KEY`, `OPENROUTER_API_KEY` y `AI_API_KEY`, junto con sus modelos `XAI_TEXT_MODEL`, `OPENROUTER_TEXT_MODEL` y `AI_TEXT_MODEL`. El sistema intenta cada proveedor en ese orden y, si todos fallan, conserva una recomendación local contextual. No configures proveedores de pago sin revisar primero sus condiciones y límites. Mantén `DEMO_MOCK_AI=true` si quieres conservar el OCR local; esa variable no desactiva el análisis generativo de recomendaciones.

```powershell
.\.venv\Scripts\python.exe -m database.init_demo --seed
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000
```

*(En macOS/Linux usa `python -m database.init_demo --seed` y `python -m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000` dentro del `.venv` activo).*

5. **Instala y arranca el panel frontend (Terminal 2, desde la raíz):**

```bash
cd frontend
npm ci
npm run dev
```

Abre [`http://127.0.0.1:5173`](http://127.0.0.1:5173) y recorre los mismos pasos indicados en el punto 5 de la Opción 1. [Ejemplos de la demo](data/README.md) · [Plan de pruebas](docs/TEST_PLAN.md).

---

### Verificación técnica rápida (pruebas y compilación)

Con Docker Compose levantado:

```bash
# Pruebas de fallback multi-IA, estudiantes/RAG, motor matemático (SymPy + HME100K) y OCR local
docker compose exec -T -e TEST_DATABASE_URL=postgresql://fallaraiz:fallaraiz_demo@db:5432/fallaraiz backend python -m unittest backend.tests.test_features backend.tests.test_mvp.MathTests backend.tests.test_mvp.OCRTests -v

# Verificación de tipos TypeScript y compilación de producción del frontend
docker compose exec -T frontend npm run build
```

### Diagnóstico de problemas comunes

| Qué ocurre | Causa probable y solución |
| --- | --- |
| Error al levantar el puerto `5173` o `8000` | Ya existe otra instancia de Vite o FastAPI corriendo. Detén esos procesos (`Ctrl+C`) antes de ejecutar `docker compose up --build`. |
| `http://127.0.0.1:8000/health` no responde | Verifica que el backend esté activo (`docker compose ps` y `docker compose logs backend`). |
| `/health` abre pero `/health/ready` devuelve `503` | Revisa `DATABASE_URL` en `.env`, confirma que PostgreSQL esté encendido o ejecuta `python -m database.init_demo --seed`. |
| El panel muestra `Acceso requerido` (`401`) | Configuraste `DEMO_API_TOKEN` en `.env`. Déjalo vacío en local o introduce el mismo token haciendo clic en el botón **Acceso a la API** / indicador superior derecho. |
| El dictado por micrófono del asistente da error (p. ej. en Brave) | Navegadores centrados en privacidad como Brave bloquean `Web Speech API` por defecto. Abre `http://127.0.0.1:5173` en **Google Chrome** o **Microsoft Edge** (o escribe la consulta por teclado). |

## Workflows n8n

Los workflows exportables están en [`n8n/`](n8n/).

* [Procesar entrega](n8n/process_submission.json) invoca OCR o texto digitado, evaluación, diagnóstico y persistencia en FastAPI.
* [Generar recomendaciones](n8n/generate_recommendations.json) crea propuestas del catálogo para grupos aprobados.

Consulta [`n8n/README.md`](n8n/README.md) para instrucciones de importación y variables.

## Privacidad y datos ficticios

Para la hackathon se utilizan **estudiantes, nombres e imágenes ficticias o material autorizado**, sin exponer datos personales reales. Ver [`data/README.md`](data/README.md) y [`AI_USAGE.md`](AI_USAGE.md).

## Referencias

Ver [`docs/sources/references.md`](docs/sources/references.md).
