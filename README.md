# Jiak Noki

Plataforma educativa individual para aprender la lengua yaqui (Jiak Noki) y conocer aspectos de su cultura. El usuario juega contra retos generados por el sistema, no contra otras personas. Es un **prototipo académico**.

> **Contenido.** El vocabulario del curso y de los juegos proviene de fuentes documentadas: el *Diccionario yaqui de bolsillo* (UNISON, 2016) y la *Norma de escritura* del INALI. Cada palabra muestra su fuente y su estado, y **aún falta la validación por hablantes**. No hay audios de pronunciación todavía; el Duelo auditivo usa tonos de prueba marcados como tales. El saludo «Jaisiuwa» sigue siendo provisional. Ver [docs/CONTENIDO.md](docs/CONTENIDO.md) y [docs/VALIDACION-PENDIENTE.md](docs/VALIDACION-PENDIENTE.md).

---

## 1. Tecnologías y versiones

| Pieza | Tecnología | Versión probada |
|---|---|---|
| Servidor | Node.js (módulo `http` nativo) | 22.23.5 (compatible de 22.13 a 24) |
| Base de datos | SQLite integrado en Node (`node:sqlite`) | SQLite 3.54.1 |
| Contraseñas y tokens | `crypto` de Node (scrypt, SHA-256, aleatorios seguros) | incluida en Node |
| Interfaz | HTML, CSS y JavaScript sin framework | — |
| Tipografías | Fraunces y Nunito Sans (Google Fonts), con respaldo del sistema | — |
| Pruebas E2E | Playwright + Chromium | 1.63.0 |

El servidor **no tiene dependencias externas**: `npm install` solo hace falta para las pruebas de navegador. `node:sqlite` requiere Node 22.13 o superior y aún se marca como experimental; los scripts usan `--no-warnings` para ocultar el aviso.

> **¿Quieres usarla como app normal, sin comandos?** Sigue [docs/PUBLICAR.md](docs/PUBLICAR.md): se publica gratis en Render y se instala en celular o computadora con su ícono.

## 2. Instalación y ejecución desde cero

```bash
# 1. Instalar Node.js 22.13 o superior (https://nodejs.org) y comprobar:
node --version

# 2. Entrar a la carpeta del proyecto
cd jiak-noki

# 3. Iniciar el servidor (crea ./data/jiak-noki.db automáticamente)
npm start
# → abrir http://localhost:3000 y crear una cuenta

# 4. Pruebas automatizadas (motor + backend; no requieren instalar nada)
npm test

# 5. Pruebas de navegador (opcional)
npm install
npx playwright install chromium
npm run test:e2e
```

Variables de entorno:

| Variable | Valor por defecto | Uso |
|---|---|---|
| `PORT` | `3000` | Puerto HTTP |
| `JN_DB` | `./data/jiak-noki.db` | Archivo de la base de datos |
| `NODE_ENV` | — | Con `production`, la cookie de sesión lleva `Secure` (exige HTTPS) |
| `JN_ORIGINS` | — | Orígenes externos permitidos (CORS), separados por comas |
| `JN_TRUST_PROXY` | — | Con `1`, usa la IP real de `X-Forwarded-For` (necesario detrás del proxy de un hosting) |
| `JN_DEMO_EMAIL`, `JN_DEMO_PASSWORD` | `demo@jiaknoki.app`, — | Si hay contraseña, crea una cuenta de demostración al arrancar, si no existe |

Cierre de temporada (tarea administrativa, no expuesta por HTTP):

```bash
npm run close-season -- 2026-12
```

En producción hace falta HTTPS delante del servidor y `NODE_ENV=production`. El archivo `render.yaml` ya lo configura para Render.

### App instalable (PWA)

- **Archivos:** `public/manifest.webmanifest`, los íconos de `public/icons/` y `public/sw.js` permiten instalar Jiak Noki en Android, iPhone y computadora.
- **Caché:** el service worker guarda la interfaz para abrirla rápido, pero **nunca guarda las respuestas de `/api/`**: el progreso siempre viene del servidor.
- **Sin conexión:** la app abre y avisa que no hay conexión.

## 3. Arquitectura

```
Navegador (public/)  ──HTTP/JSON + cookie de sesión──▶  server/app.js (rutas, cabeceras, CORS/CSRF)
                                                            │
                                                     server/services.js (cuentas, rondas, clasificación)
                                                     │            │              │
                                       engine/progress-engine.js  ratingStore.js  xpStore.js
                                       (fórmulas, sin E/S)        (solo rating)   (solo XP, nivel, rachas, logros)
                                                                   └──────┬───────┘
                                                                    SQLite (data/jiak-noki.db)
```

- **Autoridad del servidor:** el navegador nunca envía resultados, puntajes, rating ni XP. Solo envía «elegí la opción X», «volteé la tarjeta Y» o «escribí Z». El servidor guarda las respuestas correctas, las evalúa y calcula todo al cerrar la ronda.
- **Motor centralizado:** `engine/progress-engine.js` contiene todas las fórmulas y no tiene entrada ni salida. El servidor reconstruye el estado desde la BD, llama al motor y guarda el resultado.
- **Separación rating / XP:** `ratingStore.js` solo escribe `ratings` y `rating_history`; `xpStore.js` solo escribe XP, nivel, rachas, actividad y logros. Las pruebas lo verifican.

## 4. Estructura de carpetas

```
jiak-noki/
├── engine/progress-engine.js   Motor de rating, XP, niveles, rachas, logros y temporadas
├── server/
│   ├── index.js                Punto de entrada
│   ├── app.js                  Servidor HTTP: rutas, archivos estáticos, CSP, CORS, errores
│   ├── services.js             Lógica: cuentas, perfil, rondas de las 5 modalidades, clasificación
│   ├── ratingStore.js          Acceso a datos de rating (único que lo escribe)
│   ├── xpStore.js              Acceso a datos de XP (único que la escribe)
│   ├── security.js             Contraseñas, tokens, validación estricta, limitador de intentos
│   ├── db.js                   Conexión, migraciones aditivas y siembra de contenido demo
│   ├── schema.sql              Esquema de la base de datos
│   ├── content/lexico.json     Banco central de vocabulario (fuentes, entradas, estados)
│   ├── content/curso.json      Estructura del curso (unidades y lecciones)
│   ├── learningStore.js        Progreso de aprendizaje y repetición espaciada (único que lo escribe)
│   ├── content.js              Contenido de DEMOSTRACIÓN (solo respaldo cuando el banco no alcanza)
│   ├── modalities.js           Definición de las modalidades
│   └── cli.js                  Tareas administrativas (cerrar temporada)
├── public/                     Interfaz (index.html, styles.css, app.js), manifiesto, íconos y service worker
├── tests/                      progress-engine, backend (integración HTTP) y e2e (navegador)
├── docs/                       PROGRESO.md (rating/XP), CONTENIDO.md (contenido) y PUBLICAR.md (internet + instalar)
├── render.yaml, .node-version  Configuración de despliegue en Render
└── prototipos/                 Prototipos aprobados en etapas previas (HUD y quiz independientes)
```

## 5. Navegación e interfaz

Es una aplicación de una sola página con rutas por `#`. Cada sección es una vista independiente:

| Ruta | Sección | Contenido |
|---|---|---|
| `#/diccionario` | Diccionario | Explorar por categorías con buscador, ficha de cada palabra, modo Estudiar, Tarjetas (repetición espaciada) y Mis palabras (estudiadas, aprendidas, pendientes, favoritas, repaso) |
| `#/aprender` | Aprender Jiak Noki | Curso de 5 unidades desbloqueables, lecciones paso a paso, repaso, diccionario personal y progreso |
| `#/revision` | Revisión | Solo para revisores (docentes o hablantes): aprobar, retirar o marcar entradas, con nota y bitácora |
| `#/inicio` | Inicio (HUD) | Saludo, usuario con nivel, barra de progreso, XP y notificaciones; panel «Comenzar»; juegos destacados; actividad reciente; tabla de posiciones |
| `#/perfil` | Perfil | Nombre y avatar editables, XP y nivel, rachas, logros, rating por modalidad, historial |
| `#/juegos` y `#/juegos/<modalidad>` | Juegos | Las 5 modalidades, cada una con introducción, instrucciones, actividad y resultados |
| `#/clasificacion/<modalidad>` | Clasificación | Selector de modalidad y temporada, posición propia, top 3, estadísticas, evolución e historial de temporadas |
| `#/conocimiento` | Conocimiento | Estructura lista para contenido cultural; pendiente de validación |
| `#/ajustes` | Ajustes | Tema, tamaño de texto, animaciones, volumen, cuenta, cierre de sesión e instalación como app |
| `#/informacion` | Información | Propósito, aviso de contenido, rating y XP, privacidad |

El panel «Amigos» de la referencia se reemplazó por **Actividad reciente**, porque la función social no está implementada y la aplicación es individual.

**Diseño:** la paleta beige y crema domina, con marrón chocolate, terracota, salvia y dorado discreto. Tiene modo oscuro, se adapta a escritorio, tableta y móvil (el menú pasa a una barra superior con iconos) y respeta «reducir movimiento».

## 6. Modalidades educativas

| Modalidad | Tipo | Ronda | Rendimiento S (0 a 1) |
|---|---|---|---|
| Vocabulario | Opción múltiple con pictogramas cuando el significado lo permite | 8 preguntas | aciertos ÷ preguntas |
| Duelo auditivo | Clip (tonos de prueba) con hasta 3 reproducciones y transcripción como alternativa visual | 6 clips | aciertos ÷ clips |
| Memorama | 6 parejas palabra–significado; el servidor revela cada carta al voltearla y cuenta los intentos | hasta 18 intentos | `1 − (intentos − 6) / (18 − 6)`; 0 si no se termina |
| Expresiones | Opción múltiple: para qué se usa cada expresión | 6 expresiones | aciertos ÷ expresiones |
| Escritura | Texto libre validado en el servidor; mayúsculas y espacios no cuentan, los acentos sí; pistas («revisa los acentos», «casi») | 6 palabras | palabras exactas ÷ palabras |

- **Dificultad adaptativa:** cada reto se elige entre los 3 elementos cuya dificultad está más cerca del rating actual en esa modalidad.
- **Partidas incompletas:** una ronda abierta se puede **reanudar**. Iniciar otra la marca como **abandonada** y, tras 30 minutos, **vence**. Ni abandonar ni vencer modifican el rating ni la XP.

## 7. Rating y XP

El detalle completo está en [docs/PROGRESO.md](docs/PROGRESO.md). En resumen:

- **Rating** (por modalidad, uno por cada una):
  - Esperado: `E = 1 / (1 + 10^((D − R)/400))`; cambio: `Δ = round(K·(S − E))`.
  - K = 40 en las primeras 20 rondas, 24 después y 16 sobre 1600. Inicial 1000, mínimo 100.
  - Se actualiza una sola vez por ronda completa.
  - **Victoria** = la ronda subió el rating; **derrota** = lo bajó.
- **XP** (global, solo suma): 20 por ronda completada, 2 por acierto, 10 por ronda perfecta, bonus de racha y logros.
  - Desde la 6.ª ronda del día, la XP por actividad baja a la mitad; desde la 16.ª, es 0.
  - Nivel n → n+1 cuesta `100 + 25·n` XP.
- **Temporadas** (mensuales): solo organizan la clasificación. El rating continúa entre temporadas.
- **Configuración:** todos los valores están en `DEFAULT_CONFIG` del motor.

## 8. Base de datos

SQLite en un archivo, con migraciones aditivas por `PRAGMA user_version` (nunca borran datos).

| Tabla | Contenido | Relación |
|---|---|---|
| `users` | Correo y hash scrypt de la contraseña | — |
| `profiles` | Nombre visible (único) y avatar | 1:1 con `users` |
| `sessions` | Hash SHA-256 del token, caducidad, revocación | N:1 `users` |
| `modalities`, `content_items` | Catálogo de modalidades y bancos de contenido (`is_demo`) | — |
| `rounds` | Ronda: estado (`in_progress`, `completed`, `abandoned`, `expired`), temporada, resultado | N:1 `users`, `modalities` |
| `round_challenges` | Cada reto: opciones, respuesta correcta, respuesta del usuario | N:1 `rounds` |
| `ratings` | Rating actual, rondas y máximo **por usuario y modalidad** | PK (usuario, modalidad) |
| `rating_history` | Un cambio de rating por ronda (`round_id` UNIQUE), solo inserción | N:1 `users`, 1:1 `rounds` |
| `xp_accounts` | XP total y nivel (trigger: no puede disminuir) | 1:1 `users` |
| `xp_events` | Libro de XP: cada evento con monto ≥ 0, solo inserción | N:1 `users`, `rounds` |
| `streaks`, `daily_activity` | Racha actual y mejor; rondas por día (anti-abuso) | 1:1 y N:1 `users` |
| `user_achievements` | Logros obtenidos (únicos) | N:1 `users` |
| `seasons`, `season_results` | Temporadas y clasificación final guardada al cerrarlas | N:1 `users`, `modalities` |
| `content_items` (banco `lexico`) | Banco central: palabra, variantes, significado, categoría, contexto, ejemplo, audio, fuentes, estado | — |
| `lexicon_reviews` | Bitácora de revisiones lingüísticas (solo inserción) | N:1 `content_items`, `users` |
| `lesson_progress` | Lecciones estudiadas y completadas, mejor resultado, intentos | N:1 `users` |
| `word_progress` | Progreso por palabra (curso, diccionario y juegos): caja de repaso, aciertos, errores, próximo repaso, favorita, marca personal de aprendida | N:1 `users`, `content_items` |
| `learning_events` | Historial de aprendizaje | N:1 `users` |

## 9. Seguridad

- **Contraseñas:** scrypt (N=16384, sal aleatoria de 16 bytes), comparación en tiempo constante, mínimo 10 caracteres. El inicio de sesión responde con el mismo error y un tiempo similar exista o no el correo.
- **Sesiones:**
  - El token es aleatorio de 256 bits y solo su hash se guarda.
  - Va en una cookie `HttpOnly`, `SameSite=Strict` (`Secure` en producción), dura 7 días y se revoca al cerrar sesión.
- **Fuerza bruta:** 5 intentos fallidos por IP y correo bloquean el acceso 15 minutos; hay un límite de 20 registros por hora por IP. Detrás de un proxy se usa la IP real (`JN_TRUST_PROXY=1`), para que un grupo de alumnos no comparta el límite.
- **Validación:**
  - Todas las entradas pasan por un esquema estricto que rechaza campos desconocidos (por ejemplo `rating`, `xp`, `userId`).
  - Hay límites de tamaño (16 KB) y se exige `application/json`.
  - Todas las consultas SQL usan parámetros.
- **Control de acceso:**
  - El usuario sale solo de la sesión.
  - La ronda de otra persona responde 404, igual que una inexistente.
  - No hay rutas para escribir rating ni XP.
- **Integridad de datos:**
  - Un trigger impide bajar la XP y un `CHECK` impide montos de XP negativos.
  - Las tablas de historial son de solo inserción.
  - `round_id` es UNIQUE en `rating_history`, así que una ronda no cuenta dos veces. Además, completar es idempotente.
- **Protección del navegador:**
  - La CSP no permite scripts en línea y solo carga fuentes de Google como origen externo.
  - Cabeceras `nosniff`, `X-Frame-Options: DENY`, `no-store` y `no-referrer`.
  - Se verifica el `Origin` en peticiones que modifican datos, como defensa CSRF adicional.
  - Todo el texto dinámico se escapa antes de insertarse en la página.
- **Privacidad:** la clasificación solo expone el nombre visible, el avatar y el rating; nunca el correo ni los identificadores internos. Los errores internos no exponen detalles.
- **Secretos:** el código no contiene secretos, claves ni credenciales.

## 10. Pruebas (resultados reales de la última ejecución)

| Suite | Comando | Resultado |
|---|---|---|
| Motor de progreso | `node tests/progress-engine.test.js` | **33 correctas, 0 fallidas** |
| Backend (HTTP real + SQLite) | `node --no-warnings tests/backend.test.js` | **60 correctas, 0 fallidas** |
| Navegador (Chromium, Playwright) | `node --no-warnings tests/e2e.test.js` | **34 correctas, 0 fallidas** |

Lo que cubren:
- **Fórmulas y separación:** fórmulas y ejemplos aprobados, valores de K, mínimo 100, XP que nunca baja, tope diario, separación rating/XP e independencia entre modalidades.
- **Integridad de rondas:** idempotencia, rondas abandonadas, vencidas y reanudadas, y protecciones de la BD (triggers y `CHECK`).
- **Seguridad:** registro e inicio de sesión, bloqueo por intentos, aislamiento entre usuarios, CSRF y rutas con `../`.
- **Persistencia:** al cerrar sesión y al reiniciar el servidor.
- **Recorrido completo en navegador:** las 5 modalidades, todas las secciones, ausencia de botones sin función y teclado.
- **App instalable:** service worker activo, manifiesto e íconos válidos, apertura sin conexión con aviso, IP real detrás de proxy y cuenta de demostración.
- **Interfaz:** ausencia de desbordamiento horizontal en móvil (390 px) y tableta (820 px), botones de al menos 38 px y ausencia de errores en la consola.

**Comprobación manual:** se revisaron capturas en escritorio, móvil, tableta y modo oscuro.

**No verificado:**
- Lectores de pantalla reales (NVDA, VoiceOver).
- Safari y Firefox.
- El despliegue real en Render (no tengo acceso a internet desde aquí) y la instalación en un celular físico.
- Carga de las fuentes de Google: el entorno de pruebas no tenía internet, así que se vieron las fuentes de respaldo.

## 11. Pendientes

| Pendiente | Por qué |
|---|---|
| Validación por hablantes, audios, ejemplos y 4 discrepancias | Requiere hablantes o docentes (lista exacta en `docs/VALIDACION-PENDIENTE.md`) |
| Lecciones pendientes (sonidos, frases, estructuras, completar palabras) | Sin contenido documentado o validado; no se inventaron |
| Programa de Lengua Yaqui de la SEP | No se pudo consultar (error del servidor de la SEP) |
| Recuperar y cambiar contraseña, borrar cuenta | Requieren un servicio de correo y un flujo de verificación |
| Amigos y actividad entre usuarios | Fuera del alcance de una plataforma individual; no se simuló |
| Limitador de intentos compartido | Hoy vive en memoria; con varias instancias del servidor se necesita, por ejemplo, Redis |
| Datos permanentes en internet | El plan gratuito de Render borra la base de datos al dormirse; requiere un plan de pago con disco (ver `docs/PUBLICAR.md`) |
| Cierre automático de temporadas | Hoy se cierra con `npm run close-season`; falta programarlo |
| Calibrar la dificultad con datos reales | Las dificultades del contenido demo son asignadas a mano |
