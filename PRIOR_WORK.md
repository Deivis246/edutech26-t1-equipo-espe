# PRIOR WORK — Declaración de Trabajo Previo

Este documento declara con transparencia qué existía antes del inicio de la **n8n Hackathon Quito 2026 (Build with AI: EduTech)** y qué se construye durante el evento.

## 1. Trabajo previo al inicio de la hackathon

* **Plan Maestro de Desarrollo (2 integrantes):** Especificación funcional y técnica del ciclo cerrado (configurar evaluación, cargar pruebas manuscritas, calificar con revisión de incertidumbre `needs_review`, diagnosticar por habilidades, recomendar, intervenir y reevaluar), contratos API iniciales y criterios de aceptación.
* **Herramientas Open Source y servicios administrados:** React, TypeScript, Vite, Python, FastAPI, SymPy, PostgreSQL/Neon, n8n y SDKs oficiales de proveedores de IA/visión.

## 2. Trabajo construido durante la hackathon

Todo el código fuente, esquema SQL, seed ficticio, workflows de n8n, prototipo en Figma, pruebas y despliegue se construyen durante las horas oficiales del evento:

* Repositorio base, documentación viva (`docs/`), licenciamiento y configuración de entorno.
* Diseño de las 10 pantallas MVP en Figma y frontend en `/frontend` (React + TypeScript + Vite).
* Backend único en `/backend` (Python + FastAPI + SymPy) y esquema PostgreSQL en `/database`.
* Integración con proveedor de visión/OCR con ruta explícita de baja confianza (`needs_review`).
* Workflows ejecutables de n8n (`process_submission.json` y `generate_recommendations.json`) exportados sin secretos.
* Demo vertical completa con 5 estudiantes ficticios, 4 ejercicios y reevaluación enlazada.

## 3. Declaración de integridad

* No se reutilizó código propietario previo ni datos reales de estudiantes o instituciones educativas.
* Las pruebas de demostración corresponden a estudiantes ficticios y material preparado específicamente para el evento.
