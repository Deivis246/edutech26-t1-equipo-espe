# Plan de Pruebas y Aceptación

## Casos de prueba obligatorios
1. **Dataset normal:** 30 estudiantes (`E01–E30`), 4 preguntas y respuestas variadas.
2. **Respuesta correcta:** No debe etiquetarse como error.
3. **Respuesta ambigua o vacía:** Debe devolver baja confianza o `ERR-INSUFFICIENT-EVIDENCE`.
4. **Error repetido:** Debe agruparse con evidencias trazables en un mismo patrón.
5. **Proveedor IA caído:** El run pasa a `failed`, muestra mensaje legible y permite reintentar sin datos falsos.
6. **n8n inaccesible:** El run no queda eternamente en `processing`.
7. **Callback duplicado (idempotencia):** Repetir el mismo `runId` no duplica patrones ni evidencias.
8. **Intervención rechazada:** Nunca se marca como `approved` o `assigned`.
9. **Follow-up incompleto:** Muestra estado `insufficient_data`.
10. **Reinicio de demo:** El script seed/reset deja la base de datos en un estado limpio conocido.

## Validación humana de IA
Antes de la demo se revisa manualmente una muestra de **12 respuestas** evaluando:
* Coincidencia de etiquetas.
* Abstención adecuada en casos ambiguos/vacíos.
* Trazabilidad (patrones con evidencia verificable).
* Pertinencia pedagógica de la intervención propuesta.
