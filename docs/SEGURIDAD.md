# Seguridad

## Modelo de amenazas (resumen)

| Amenaza | Defensa | Prueba automática |
|---|---|---|
| SSRF: usar LinkGuard para llegar a redes internas o a los metadatos de AWS (169.254.169.254) | Solo http/https y puertos 80/443/8080/8443; resolución DNS con rechazo si **cualquier** IP es privada/reservada (IPv4, IPv6, mapeadas, NAT64, 6to4, Teredo); conexión a la IP verificada; revalidación en cada redirección; comprobación de la IP real del socket; además firewall por usuario (nftables) y `IPAddressDeny` de systemd; IMDSv2 con 1 salto y solo root. | `netcheck.test.js` (bloqueos, redirecciones a metadatos/privadas/ftp/javascript) |
| DNS rebinding | Una sola resolución por salto, conexión a esa IP (pinning). | prueba «fijación de DNS» |
| IP disfrazada (`http://3232235777`, `0x7f.1`, `[::ffff:127.0.0.1]`) | Normalización WHATWG + clasificación de la IP resultante; se señala el disfraz. | `engine.test.js` |
| Ejecutar código de la página analizada | Nunca se usa navegador en el servidor; el HTML se lee como texto (≤128 KB) con expresiones acotadas. La interfaz no enlaza, incrusta ni abre el sitio analizado. | E2E: `<script>alert()` del sitio no se ejecuta; ningún `<a>` externo |
| Agotamiento (slowloris, respuestas enormes) | Tiempos límite (DNS 4 s, HTTP 8 s, TLS 6 s), límite de bytes, máximo de saltos, concurrencia 4 + cola 16 en netcheck. | pruebas de límite y tiempo |
| XSS | Todo texto dinámico con `textContent`; `href` solo internos; CSP sin `unsafe-inline`, sin orígenes externos; nombres con `<>` rechazados. | E2E con cargas hostiles |
| CSRF | Cookie `__Host-…; Secure; HttpOnly; SameSite=Strict`; verificación de `Origin` y `Sec-Fetch-Site`; JSON obligatorio. | `backend.test.js` |
| Robo de sesión | Token de 256 bits, en base solo su SHA-256; revocación al cerrar sesión, cambiar contraseña o desactivar cuenta. | sí |
| Fuerza bruta / enumeración | scrypt; bloqueo 5 intentos/15 min por IP+correo y 20/h por correo; mismo mensaje y tiempo para correo inexistente; límite de registros por IP. | sí |
| Acceso a datos ajenos (IDOR) | El dueño siempre sale de la sesión; consultas con `user_id`. | sí |
| Escalada de privilegios | Rol solo cambiable por administración; no puede cambiarse a sí misma; siempre queda un admin activo; bitácora de solo inserción. | sí |
| Fuga de claves de API | Claves solo en SSM (SecureString) → proceso `lgnet`; nunca en la app, el navegador, el código ni los errores (se filtran). | «los errores nunca exponen la clave» |
| ReDoS | Sin expresiones con retroceso catastrófico; entradas hostiles de 2 048 caracteres < 50 ms. | sí |
| Entradas malformadas | Validación estricta (campos desconocidos rechazados), 10 000 entradas de fuzzing. | sí |

## Privacidad

- Sin registro de accesos HTTP en Caddy; la app no guarda IP ni navegador.
- Historial opcional; por defecto sin `?parámetros` ni `#fragmentos`; retención configurable (7–365 días); borrado individual o total; exportación y eliminación de cuenta.
- La administración solo ve contadores anónimos y correos enmascarados (búsqueda por correo exacto). No existe ninguna ruta para ver historiales ajenos.
- `PRAGMA secure_delete` para que lo borrado no quede en el archivo.

## Limitaciones conocidas

- Limitador de intentos en memoria: válido con una sola instancia (el despliegue propuesto). Con varias instancias habría que compartirlo.
- La lista de marcas y sufijos públicos es curada (no completa).
- VirusTotal y Safe Browsing tienen restricciones de uso comercial (ver CLAVES-API.md).
- Las reglas nftables, el endurecimiento systemd y Caddy se validaron sintácticamente aquí, pero **su efecto real se verifica en la instancia** (comandos en DESPLIEGUE-AWS.md).

## Reportar un problema

Revisa `docs/DECISIONES.md` para entender el diseño antes de cambiar cualquier protección.
