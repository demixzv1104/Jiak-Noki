# Registro de decisiones técnicas — LinkGuard

Cada decisión indica qué se eligió, por qué y qué se descartó. Se actualiza en cada etapa.

## Etapa 1 — Motor de análisis

**D-01. Sin dependencias externas.** Node.js 22 con módulos nativos (`node:sqlite`, `crypto`, `url`). Menos superficie de ataque en la cadena de suministro y despliegue reproducible sin `npm install`.

**D-02. El motor es puro.** `engine/` no importa red, DNS, procesos ni archivos (lo verifica una prueba estática y otra en tiempo de ejecución). Recibe los resultados activos/externos ya obtenidos. Así el análisis pasivo nunca puede tocar la red, y el motor se prueba de forma determinista.

**D-03. Normalización con el parser WHATWG** (el mismo que usan los navegadores), para analizar exactamente lo que abriría el navegador y no una interpretación distinta. Antes se eliminan y se *señalan* caracteres invisibles (U+200B, U+202E…) y saltos/tabuladores, porque el navegador también los ignora.

**D-04. Solo `http` y `https`.** Cualquier otro esquema (javascript:, data:, file:, ftp:, ws:, blob:…) se rechaza antes de analizar, incluso con mayúsculas mezcladas o tabuladores intercalados. Si no se indica esquema se asume `http` y se informa.

**D-05. Detección de IP disfrazada** comparando la forma escrita del host con la normalizada (decimal, hexadecimal, octal, abreviada). IPv6 con IPv4 incrustada (mapeada, NAT64, 6to4, Teredo) se clasifica por la IPv4 incrustada.

**D-06. Imitación de marcas con lista curada** de ~40 marcas relevantes en México e internacionales, sus dominios oficiales y palabras clave. Técnicas: «silueta» de caracteres confundibles (subconjunto de Unicode TR39), mezcla de alfabetos, distancia Damerau-Levenshtein (1, o 2 para nombres de ≥9 letras), marca en subdominio (más grave si aparece el dominio oficial completo, p. ej. `www.paypal.com.algo.info`) y truco `texto@sitio`. Un dominio oficial nunca recibe puntos por marca ni por palabras de cebo. *Descartado:* listas de millones de dominios (pesadas y con falsos positivos).

**D-07. Dominio registrable** con un subconjunto de la Public Suffix List (sufijos multinivel como `com.mx`, `gob.mx` y plataformas de hospedaje compartido como `github.io`, `netlify.app`). Se documenta como limitación: un sufijo poco común puede tratarse como un nivel.

**D-08. Señales de confianza explicadas para principiantes** con texto técnico aparte. Cada indicador tiene: estado (Seguro/Sospechoso/Peligroso/No verificado), puntos, certeza (0–1), explicación sencilla, detalle técnico y evidencia.

**D-09. Puntuación** = suma de puntos × certeza, con tope en 100. Niveles: 0–20 bajo, 21–40 moderado, 41–60 elevado, 61–80 alto, 81–100 crítico. **HTTPS nunca resta puntos** (la mayoría del phishing actual usa HTTPS); su ausencia suma 10.

**D-10. Pisos por inteligencia de amenazas.** Una coincidencia confirmada en Safe Browsing, URLhaus activo o PhishTank verificado fija el mínimo en 90; ≥3 motores en VirusTotal, en 85; malware activo en el mismo host (URLhaus), en 75. Evidencia de terceros confiable pesa más que la heurística.

**D-11. Cobertura separada del riesgo.** Lo que no se comprobó aparece como «No verificado» con el motivo (no solicitado, fuente no configurada, error, no aplica). Nunca se cuenta como seguro. El informe muestra «Comprobaciones realizadas: N de 13».

**D-12. Seguridad del propio motor.** Sin expresiones regulares con retroceso catastrófico (prueba de 2 048 caracteres hostiles < 50 ms), sin `eval`, y 10 000 entradas aleatorias de fuzzing sin errores inesperados.

## Etapa 2 — Servidor, cuentas y datos

**D-13. Cuentas propias con scrypt y sesiones opacas.** Token aleatorio de 256 bits en cookie `__Host-` HttpOnly/Secure/SameSite=Strict; en base solo su SHA-256. *Descartado:* JWT (no se pueden revocar sin lista negra).

**D-14. Roles `user`/`admin`.** El primer administrador se crea por consola en el servidor (no por la web). La administración no puede cambiarse a sí misma y siempre debe quedar un admin activo. Bitácora de solo inserción (disparador en SQLite).

**D-15. Privacidad por diseño.** No se guardan IP ni navegador. El historial es opcional y, por defecto, sin parámetros ni fragmentos de la URL (se redactan también dentro del informe). Retención configurable con purga automática. La administración solo ve contadores anónimos (`daily_stats`) y correos enmascarados; no hay ruta para leer historiales ajenos.

**D-16. Confirmación explícita del análisis activo** en cada solicitud (`confirm: true`); sin ella, el servidor responde 409 y no contacta la red. Límites: 60 análisis/min, 10 activos/min y 100 activos/día por usuario.

**D-17. SQLite (`node:sqlite`)** en un solo archivo con WAL, `secure_delete` y permisos 600. Suficiente para una instancia; respaldos con `VACUUM INTO`.

## Etapa 3 — Interfaz

**D-18. Sin frameworks ni recursos externos.** HTML/CSS/JS propios, CSP `default-src 'self'` sin `unsafe-inline`. Todo dato dinámico con `textContent`; los `href` solo pueden ser internos, así la interfaz no puede enlazar al sitio analizado.

**D-19. Estado global honesto.** Un riesgo bajo sin fuentes externas consultadas se muestra como «No verificado», no como «Seguro».

## Etapa 4 — Servicio de red aislado

**D-20. Proceso y usuario separados (netcheck/lgnet).** La app web no tiene salida a internet ni claves. Comunicación por loopback con token de 32+ bytes comparado en tiempo constante.

**D-21. Anti-SSRF en tres capas:** validación + fijación de DNS en código; nftables por usuario; `IPAddressDeny` de systemd. IMDS solo para root con IMDSv2 y 1 salto.

**D-22. Sin navegador en el servidor.** Se descartó usar un navegador sin interfaz para «ver» la página: ejecutar JavaScript ajeno es justo lo que se pidió evitar. Se lee HTML como texto (≤128 KB).

**D-23. RDAP en vez de WHOIS**: JSON estándar sobre HTTPS, con el directorio oficial de IANA (caché 24 h).

## Etapa 5 — Fuentes externas

**D-24. Solo consulta, nunca envío.** VirusTotal se consulta con `GET /urls/{id}`; enviar una URL la haría pública. Caché de 30 min y límites por fuente (VT 4/min y 500/día).

**D-25. Sin clave = «no configurado».** Las pruebas de las fuentes usan servidores simulados locales, rotulados como tales; validan el formato y la interpretación de respuestas documentadas, no las APIs reales.

## Etapa 6 — AWS

**D-26. Una instancia EC2 con CloudFormation** en VPC propia. *Descartado:* Lambda/contenedores (más piezas y costo para este volumen; además la separación por usuario y firewall es más simple de auditar en una VM). Sin SSH: Session Manager. Claves en SSM Parameter Store (SecureString). Binarios de Node y Caddy oficiales verificados por suma SHA.

**D-27. Actualizaciones con respaldo y reversión automática**: carpeta por versión + enlace `current`; si `/api/health` no responde, se vuelve a la anterior.
