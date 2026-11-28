# Arquitectura técnica de FALLARAÍZ

```mermaid
flowchart LR
    React["React y TypeScript · Persona 1"] -->|"REST / JSON"| API["FastAPI · Persona 2"]
    API --> DB[("PostgreSQL")]
    API --> Files["Archivos locales de la demo"]
    API -->|"ID del trabajo"| N8N["n8n"]
    N8N -->|"Callback autenticado"| API
    API --> SymPy["Reglas y SymPy"]
    API -->|"Diagnóstico de texto · clave opcional"| AI["Gemini Developer API"]
```

FastAPI conserva la lógica del producto. PostgreSQL guarda datos, estados y la base de conocimientos. Las imágenes y PDF se guardan en un directorio controlado. La API sirve el archivo original para revisión docente.

## Ciclo de una entrega

1. FastAPI registra la entrega y confirma la transacción antes de iniciar el procesamiento. Una entrega puede contener texto digitado o un archivo PNG, JPG o PDF.
2. FastAPI procesa los archivos directamente al subirlos. Si n8n está configurado, coordina las entregas de texto y las recomendaciones mediante callbacks autenticados.
3. El OCR extrae respuestas asociadas a preguntas. FastAPI asigna `needs_review` a una respuesta ausente, ambigua o de baja confianza. En modo demo la lectura usa OCR local. Si el proveedor de visión falla o deja respuestas vacías, se intenta leerlas localmente. Una lectura local se califica automáticamente cuando el texto reconocido y los pasos requeridos permiten verificar el puntaje completo. Las demás se envían a revisión.
4. Las reglas y SymPy verifican expresiones admitidas, asignan puntos y conservan la evidencia, el criterio aplicado y las versiones de rúbrica y motor.
5. El diagnóstico contrasta procedimiento, rúbrica y respuesta esperada con la habilidad y los prerrequisitos permitidos. Con `GEMINI_API_KEY`, Gemini describe la falencia y cita un paso literal; FastAPI valida evidencia y concepto antes de guardar el hallazgo. Sin esa clave se usan reglas heurísticas. Con `DEMO_MOCK_AI=true` el OCR sigue local.
6. FastAPI agrupa automáticamente propuestas respaldadas de dos o más estudiantes con la misma falencia. El docente puede ajustar integrantes y aprobar el grupo; la segunda automatización crea recomendaciones del catálogo para grupos aprobados. La intervención se registra tras aprobar la recomendación.
7. Una reevaluación usa el mismo procesamiento. La comparación se calcula con resultados pareados para el mismo estudiante, habilidad y nivel.

Los intentos incluyen un identificador único. El backend reclama el intento antes del procesamiento y verifica su vigencia antes de guardar datos. Un callback duplicado devuelve el estado del trabajo. Un intento fallido o detenido puede relanzarse desde la API.

## Entorno de demostración

La demo incluye cuatro ejercicios de secundaria y cinco estudiantes ficticios. La base de conocimientos inicial es un catálogo demostrativo editable. El modo local usa una sola identidad docente. Una publicación requiere un token de acceso docente y un origen CORS explícito para la interfaz. Los workflows guardan identificadores de trabajos. El backend conserva las transcripciones y archivos. El diagnóstico envía a Gemini solo enunciados, rúbricas, habilidades y pasos transcritos; no incluye nombres ni IDs de estudiantes.

Ver [contratos](API_CONTRACTS.md), [modelo de datos](DATA_DICTIONARY.md) y [configuración de n8n](../n8n/README.md).
