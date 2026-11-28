# Arquitectura técnica de FALLARAÍZ

```mermaid
flowchart LR
    React["React y TypeScript · Persona 1"] -->|"REST / JSON"| API["FastAPI · Persona 2"]
    API --> DB[("PostgreSQL")]
    API --> Files["Archivos locales de la demo"]
    API -->|"ID del trabajo"| N8N["n8n"]
    N8N -->|"Callback autenticado"| API
    API --> SymPy["Reglas y SymPy"]
    API -->|"Visión y diagnóstico · modo proveedor"| AI["Proveedor multimodal"]
```

FastAPI conserva la lógica del producto. PostgreSQL guarda datos, estados y la base de conocimientos. Las imágenes y PDF se guardan en un directorio controlado. La API sirve el archivo original para revisión docente.

## Ciclo de una entrega

1. FastAPI registra la entrega y confirma la transacción antes de iniciar el procesamiento. Una entrega puede contener texto digitado o un archivo PNG, JPG o PDF.
2. Con n8n configurado, el backend dispara el webhook y el workflow llama al endpoint interno autenticado. En local, la API invoca el mismo procesador directamente.
3. El OCR extrae respuestas asociadas a preguntas. FastAPI asigna `needs_review` a una respuesta ausente, ambigua o de baja confianza. En modo demo, un archivo requiere transcripción docente. El texto digitado se evalúa directamente.
4. Las reglas y SymPy verifican expresiones admitidas, asignan puntos y conservan la evidencia, el criterio aplicado y las versiones de rúbrica y motor.
5. El diagnóstico contrasta fallos observables con la base de conocimientos. El proveedor puede proponer prerrequisitos vinculados. FastAPI exige evidencia literal y una relación del catálogo antes de crear el hallazgo en `pending_review`.
6. El docente valida los hallazgos y aprueba los grupos propuestos. La segunda automatización crea recomendaciones del catálogo para grupos aprobados. La intervención se registra tras aprobar la recomendación.
7. Una reevaluación usa el mismo procesamiento. La comparación se calcula con resultados pareados para el mismo estudiante, habilidad y nivel.

Los intentos incluyen un identificador único. El backend reclama el intento antes del procesamiento y verifica su vigencia antes de guardar datos. Un callback duplicado devuelve el estado del trabajo. Un intento fallido o detenido puede relanzarse desde la API.

## Entorno de demostración

La demo incluye cuatro ejercicios de secundaria y cinco estudiantes ficticios. La base de conocimientos inicial es un catálogo demostrativo editable. El modo local usa una sola identidad docente. Una publicación requiere un token de acceso docente y un origen CORS explícito para la interfaz. Los workflows guardan identificadores de trabajos. El backend conserva las transcripciones y archivos. En modo proveedor, FastAPI envía a visión el archivo ficticio y el mapa de preguntas, y al modelo de diagnóstico únicamente los pasos y el catálogo relacionado.

Ver [contratos](API_CONTRACTS.md), [modelo de datos](DATA_DICTIONARY.md) y [configuración de n8n](../n8n/README.md).
