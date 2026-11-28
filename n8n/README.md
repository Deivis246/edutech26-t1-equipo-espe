# Workflows de n8n

Los dos JSON son importables y vienen inactivos. FastAPI procesa los archivos al subirlos. Al configurar n8n, los workflows coordinan las entregas de texto y las recomendaciones. Las reglas de calificación, la validación de evidencia y los cambios de estado se ejecutan en FastAPI.

| Archivo | Webhook | Trabajo en FastAPI |
| --- | --- | --- |
| `process_submission.json` | `POST /fallaraiz/process-submission` | Extrae o usa texto digitado, califica, valida hipótesis y guarda resultados. La rama de error notifica una entrega que haya quedado pendiente. La reevaluación usa el mismo flujo. |
| `generate_recommendations.json` | `POST /fallaraiz/generate-recommendations` | Consulta grupos aprobados y guarda una actividad del catálogo por grupo con evidencia aceptada. |

## Conexión

1. Importa ambos JSON desde el editor de workflows.
2. En ambos nodos Webhook, vincula una credencial **Header Auth** con el nombre de cabecera `x-fallaraiz-webhook` y el valor de `N8N_WEBHOOK_TOKEN`. En los nodos HTTP Request, vincula una segunda credencial **Header Auth** con `x-internal-token` y el valor de `INTERNAL_API_TOKEN`.
3. En cada nodo HTTP Request, cambia `https://backend.example.com` por la URL base de FastAPI. Usa una URL accesible desde la instancia. n8n Cloud necesita una URL HTTPS alcanzable y una instancia local puede usar la red local correspondiente.
4. Publica ambos workflows. En el `.env` de FastAPI configura `N8N_WEBHOOK_URL` con la base de la URL de producción, por ejemplo `https://mi-instancia.app.n8n.cloud/webhook`. Incluye ambos tokens en el backend y reinícialo. Los tokens deben tener al menos 24 caracteres.
5. Crea una entrega y revisa su estado con `GET /api/submissions/{id}/analysis`. Acepta los hallazgos, aprueba un grupo y genera las recomendaciones para probar el segundo workflow.

Los webhooks intercambian IDs y estados. FastAPI mantiene los archivos y las transcripciones. El callback de un intento vencido y las solicitudes duplicadas no reemplazan resultados persistidos. Los nodos HTTP reintentan una vez y el docente puede solicitar un nuevo intento para una entrega fallida o detenida.

## Prueba temporal desde n8n Cloud

Si FastAPI está en tu equipo, puedes levantar la aplicación de callbacks en otro puerto y usar su URL HTTPS temporal en los nodos HTTP Request. Ejecuta desde la raíz, con la misma configuración de PostgreSQL, archivos y tokens que el backend.

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.app.n8n_callbacks:app --host 127.0.0.1 --port 8001
```

Un túnel para la prueba debe apuntar al puerto `8001`. Esta aplicación solo sirve los tres callbacks autenticados. La interfaz docente y los archivos se siguen consultando por el servidor local principal. Al detener el túnel, n8n Cloud pierde acceso y tendrás que actualizar su URL al iniciar otra prueba.

[Documentación del Webhook de n8n](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook) · [Credenciales de HTTP Request](https://docs.n8n.io/integrations/builtin/credentials/httprequest)
