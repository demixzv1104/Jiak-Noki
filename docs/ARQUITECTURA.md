# Arquitectura

```
 Navegador ──HTTPS──▶ Caddy (TLS, :443) ──▶ App web (lgapp, 127.0.0.1:3000) ──token──▶ netcheck (lgnet, 127.0.0.1:3100) ──▶ Internet público
                                              │  sin salida a internet              │  anti-SSRF, sin redes privadas
                                              ▼                                     ▼  claves de API solo aquí
                                         SQLite (cifrado en disco)          DNS · RDAP · TLS · HTTP · GSB · VT · URLhaus · PhishTank
```

## Componentes

| Carpeta | Qué hace | Red |
|---|---|---|
| `engine/` | Motor puro: normaliza la URL, análisis pasivo, puntuación, informe. | **Ninguna** (verificado por pruebas). |
| `server/` | API y cuentas: registro, sesiones, roles, historial, estadísticas, administración. Sirve la interfaz. | Solo loopback hacia netcheck. |
| `netcheck/` | Servicio de red aislado: DNS, RDAP, certificado, redirecciones, contenido y las 4 fuentes externas. | Internet público únicamente. |
| `public/` | Interfaz en español (HTML/CSS/JS sin dependencias, CSP estricta). | Solo su propio origen. |
| `infra/` | CloudFormation, instalación, systemd, firewall, Caddy. | — |

## Flujo de un análisis

1. El navegador envía `POST /api/analyze {url}` (sesión por cookie HttpOnly).
2. La app valida y normaliza la URL y ejecuta el **análisis pasivo** (motor puro).
3. Solo si el usuario activó el análisis activo **y confirmó** en el diálogo (`confirm: true`), la app pide a netcheck `POST /check` con un token compartido.
4. netcheck resuelve DNS una vez, verifica que todas las IP sean públicas, se conecta a esa IP fijada, sigue hasta 5 redirecciones revalidando cada salto, lee como máximo 128 KB de HTML (sin ejecutar nada), inspecciona el certificado, consulta RDAP y las fuentes externas configuradas.
5. El motor combina todo en el informe: puntuación 0–100, nivel, siete secciones, comprobaciones con su estado y motivo, recomendaciones y texto copiable.
6. Si el usuario tiene el historial activado, se guarda (por defecto sin parámetros ni fragmentos de la URL). Además se suma un contador anónimo (día, nivel, modo) para la administración.

## Datos

| Tabla | Contenido | Quién la ve |
|---|---|---|
| `users` | correo, hash scrypt, nombre, rol, estado | el propio usuario; la administración ve correos enmascarados |
| `sessions` | SHA-256 del token, caducidad | nadie (no se guarda IP ni navegador) |
| `settings` | guardar historial, quitar parámetros, retención | el propio usuario |
| `analyses` | informe del usuario | **solo** su dueño |
| `daily_stats` | conteos anónimos por día/nivel/modo | administración |
| `audit_log` | cambios de rol/estado, solo inserción | administración |

## Pruebas

`npm test` ejecuta motor, servidor, netcheck y fuentes (con servidores simulados locales). `npm run test:e2e` usa Chromium real. Ver el informe de pruebas en el README.
