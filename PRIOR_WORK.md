# PRIOR WORK — Declaración de Trabajo Previo

Este documento declara con transparencia qué existía antes del inicio de la **n8n Hackathon Quito 2026 (Build with AI: EduTech)** y qué se construye durante el evento.

## 1. Trabajo previo al inicio de la hackathon

* **Documento de diseño y acuerdo técnico (Plan Maestro):** Antes del evento, el equipo preparó la especificación conceptual del problema educativo, el alcance del MVP (Matemáticas — Álgebra inicial), la propuesta de contratos API (A–F), el esquema lógico de datos y la taxonomía cerrada de errores conceptuales.
* **Software de terceros / Open Source:** Se utilizan exclusivamente frameworks y herramientas estándar de código abierto o servicios administrados (React, Vite, TypeScript, Node.js, Express, PostgreSQL/Neon, n8n y SDKs oficiales).

## 2. Trabajo construido durante la hackathon

Todo el código fuente, configuración de base de datos, workflows ejecutables de n8n, prototipo visual en Figma, catálogo JSON validado, dataset sintético de 30 estudiantes (`E01–E30`), pruebas y despliegue en línea se desarrollan durante las horas oficiales de la hackathon:

* Implementación del repositorio base, documentación viva (`docs/`), licenciamiento y configuración de entorno.
* Diseño de pantallas MVP en Figma y construcción del frontend docente.
* Implementación de la API REST, migraciones PostgreSQL, seed reproducible e idempotencia por `runId`.
* Implementación del servicio de IA con validación estricta de esquemas y `FIXTURE_MODE`.
* Construcción, conexión, pruebas y exportación de los workflows `01-diagnose.json`, `02-generate-intervention.json` y `03-followup.json` en `n8n/`.
* Integración de punta a punta, validación humana de una muestra de respuestas y ensayo de demo.

## 3. Declaración de integridad

* No se reutilizó código propietario de proyectos previos ni bases de datos reales de instituciones educativas.
* Todos los datos de estudiantes y respuestas son sintéticos y fueron creados específicamente para esta demostración.
