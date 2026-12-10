# Contenido lingüístico: banco central y curso

## Fuentes y criterios

| Fuente | Uso en la app | Estado |
|---|---|---|
| Diccionario yaqui de bolsillo. Jiak noki–español / Español–Jiak noki (UNISON, 2016) | Vocabulario, significados y páginas de referencia | Consultado. Sin licencia abierta (D.R. ©): se citan entradas puntuales, no se copia el diccionario |
| Norma de escritura de la lengua Jiak noki (yaqui), INALI | Alfabeto, reglas de escritura y algunas palabras | Consultada |
| Programa de Lengua Yaqui, SEP (lmli_pe_00011) | — | **No consultado**: el servidor respondió con error |

Reglas que sigue la app:
- **Sin invención:** no se inventan palabras, traducciones, frases, gramática ni pronunciaciones.
- **Discrepancias:** cuando las fuentes difieren, la entrada queda **En revisión**, no se elige una forma y no se evalúa en los juegos.
- **Variantes:** las formas alternativas registradas en una fuente se guardan y se aceptan en Escritura.
- **Saltillo:** se escribe con apóstrofo recto ('), según la norma del INALI. Al escribir también se acepta el tipográfico (’), que es el mismo signo.

## Banco central (`server/content/lexico.json` → tabla `content_items`, banco `lexico`)

Cada entrada tiene: identificador (`key`), palabra, variantes, significado, categoría gramatical, tema, lección, tipo (palabra o expresión), dificultad, contexto, ejemplo y su traducción, audio (URL y estado de autorización), pictograma, fuentes con su referencia de página, estado de validación, observaciones y palabras relacionadas.

| Estado | Se muestra como | ¿Se usa en juegos? |
|---|---|---|
| `verificado_documental` | Documentado · falta validación de hablante | Sí |
| `validado_hablante` | Validado por hablante | Sí |
| `pendiente_hablante` | Pendiente de validación | No |
| `en_revision` | En revisión (con la discrepancia visible) | No |
| `no_aprobado` | (oculto al alumnado) | No |

**Ampliar el vocabulario no requiere tocar los juegos.** Agrega entradas a `lexico.json` con un `key` nuevo y reinicia el servidor. La siembra solo inserta claves nuevas y **nunca sobrescribe** una entrada existente, así que se conservan las decisiones de los revisores. Los juegos toman automáticamente las entradas aprobadas.

## Conexión con los juegos

| Modalidad | Contenido | Cómo funciona |
|---|---|---|
| Vocabulario | Palabras aprobadas | Palabra en Jiak noki → elegir significado (con pictograma cuando aplica). Tras responder, muestra variantes, contexto, estado y fuente |
| Memorama | Palabras aprobadas | Une cada palabra con su significado; nunca coloca dos significados que se traslapen en el mismo tablero |
| Expresiones | Expresiones aprobadas | Expresión → significado, con explicación tras responder |
| Escritura | Palabras aprobadas | Significado en español → escribir en Jiak noki. Valida letras, vocales dobles y saltillo; acepta solo formas registradas. Pistas: «revisa el saltillo», «revisa las vocales largas» |
| Duelo auditivo | Entradas con **audio autorizado** | Hoy no hay ninguno, así que usa tonos de prueba marcados como tales. Con 4 o más grabaciones autorizadas cambia solo al contenido real |

## Agregar audios auténticos

1. Obtén la grabación de un hablante competente, con autorización de uso por escrito.
2. Guarda el archivo en `public/audio/` (mp3, m4a, ogg o wav; nombre sin espacios, por ejemplo `maaso.mp3`).
3. En la entrada, pon `audio_url = "/audio/maaso.mp3"` y `audio_status = "autorizado"`, en la base de datos o en `lexico.json` para entradas nuevas.
4. La tarjeta de la palabra muestra el botón «Escuchar» y la palabra entra al Duelo auditivo.

## Revisión por docentes o hablantes

1. Crea la cuenta del revisor en la app.
2. Asígnale el rol: `node --no-warnings server/cli.js set-role correo@ejemplo.com reviewer`.
3. El revisor verá la sección **Revisión**. Ahí puede filtrar por estado y cambiarlo (por ejemplo, a «Validado por hablante» o «No aprobado»). Para aprobar, retirar o enviar a revisión debe escribir una nota.
4. Cada decisión queda en `lexicon_reviews`, una bitácora que solo admite inserciones, con el nombre del revisor, la fecha, el estado anterior y el nuevo.

## Curso «Aprender Jiak Noki» (`server/content/curso.json`)

Son 5 unidades. Cada lección es de lectura, de vocabulario, de práctica o está pendiente. Las de vocabulario siguen estos pasos: presentación → explicación → palabras nuevas (tarjetas) → práctica con tarjetas → evaluación (un juego con las palabras de la lección; se aprueba con 60 %) → resultados y repaso de errores.

**Desbloqueo:** una unidad se abre al completar todas las lecciones disponibles de la anterior.

## Diccionario (`#/diccionario`)

Usa el **mismo banco central** y el **mismo progreso por palabra** (`word_progress`) que el curso y los juegos; no hay bancos ni sistemas de progreso separados.

- **Explorar:** tarjetas por categoría (Saludos y expresiones, Familia y personas, Animales, Naturaleza, Agua, tierra y paisaje, Colores, Objetos cotidianos, Alimentos, Verbos, Números, Palabras relacionadas). El buscador funciona en Jiak noki y en español, ignora acentos y acepta ’ por '. Cada tarjeta muestra la palabra, el significado, la categoría, el audio (o «sin audio»), si está estudiada o aprendida, y un botón de favorita.
- **Ficha:** escritura, variantes, significado, explicación, ejemplo (o «Sin ejemplo validado»), fuentes con cita y páginas, validación lingüística, tu progreso personal, palabras relacionadas y lección donde aparece. Botones para marcarla como aprendida y como favorita. Abrir la ficha la marca como estudiada.
- **Estudiar:** una palabra a la vez; revelas el significado y respondes «Ya la conozco», «Necesito practicarla» o «Todavía no la recuerdo». Puedes avanzar y retroceder, y elegir todas, pendientes, para repasar, favoritas o una categoría.
- **Tarjetas:** sesión de repetición espaciada; primero las vencidas y las difíciles. Calificaciones: «No la recordé», «Me costó», «Bien» y «Fácil». Las no recordadas vuelven al final de la sesión y la siguiente fecha de repaso se programa según la calificación.
- **Mis palabras:** estudiadas, aprendidas, pendientes, favoritas y que necesitan repaso.
- **Dos estados distintos:** «Aprendida» es el progreso **personal** del usuario; la **validación lingüística** solo la cambia un revisor. Las palabras en revisión se ven en el diccionario, pero no se practican, no se marcan como aprendidas y no entran a los juegos.
- **Conexión con los juegos:** las palabras estudiadas y aún no dominadas tienen prioridad en el juego libre. Al responder en un juego aparece «Ver ficha en el diccionario», y los resultados de los juegos actualizan el mismo progreso por palabra.

## Progreso y repaso

- **Progreso educativo:** se guarda en `lesson_progress`, `word_progress` y `learning_events`. Es independiente del rating; la XP y el rating se siguen calculando con el motor existente.
- **Repetición espaciada (cajas de Leitner):**
  - Un error devuelve la palabra a la caja 0, para repasarla ya.
  - Cada acierto la sube de caja; los intervalos son 1, 3, 7, 14 y 30 días.
  - Las palabras dominadas vuelven cada 30 días y nunca desaparecen.
  - Una palabra cuenta como «aprendida» desde la caja 2.

Lo que falta validar está en [VALIDACION-PENDIENTE.md](VALIDACION-PENDIENTE.md).
