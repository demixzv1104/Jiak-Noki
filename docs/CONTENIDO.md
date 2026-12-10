# Contenido lingüístico y cultural

## Estado actual

**Todo el contenido de la aplicación es de demostración.** Nada de lo que se muestra es lengua yaqui verificada.

| Banco | Archivo | Qué contiene |
|---|---|---|
| `vocabulario` | `server/content.js` | 24 marcadores «Palabra demo NN» emparejados al azar con palabras en español. Lo usan Vocabulario, Memorama y Escritura. |
| `expresiones` | `server/content.js` | 16 marcadores «Expresión demo NN» con usos comunicativos en español (saludar, agradecer…). |
| `auditivo` | `server/content.js` | 16 «Clip demo NN» con **tonos sintéticos** generados en el navegador. No son grabaciones ni pronunciaciones. |

Elementos provisionales de la interfaz:
- **«Jaisiuwa»** y **«Jiak Noki»:** son provisionales hasta contar con validación lingüística.
- **Emblema:** es un diseño gráfico propio del proyecto, no un símbolo tradicional.
- **Silueta del fondo:** es neutra y no reproduce indumentaria ceremonial.
- **Sección Conocimiento:** no publica textos culturales; solo muestra la estructura, marcada como «Pendiente de validación».

## Cómo sustituir el contenido

1. **Revisión:** obtener el contenido de hablantes o de fuentes verificables, con permiso de uso.
2. **Carga:** cargarlo en la tabla `content_items`, con `modality_id` (banco), `label` (forma en yaqui), `meaning` (significado), `difficulty` (de 800 a 1400 aprox., misma escala que el rating), `media` (ruta del audio) e `is_demo = 0`.
3. **Audio real:** guardar los archivos en `public/audio/` con `media = "audio:/audio/archivo.mp3"`, y adaptar `playTones()` en `public/app.js` para reproducir el archivo con `<audio>`. La CSP ya permite `media-src 'self'`.
4. **Escritura:** hoy el usuario escribe el significado en español de una palabra demo. Con contenido real, hay que invertir la dirección: mostrar el significado y pedir la forma en yaqui. Para eso, cambiar en `services.js` (función `checkWriting`) el campo comparado de `meaning` a `label`, y definir con hablantes la tolerancia ortográfica.
5. **Retiro del demo:** quitar los marcadores demo (`DELETE FROM content_items WHERE is_demo = 1`) solo cuando no haya rondas en curso que los usen.

La siembra automática (`server/db.js`) solo inserta un banco si está vacío: nunca duplica ni reemplaza contenido existente.
