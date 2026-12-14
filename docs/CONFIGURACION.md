# Variables de entorno

## Aplicación web (`server/index.js`, usuario `lgapp`)

| Variable | Por defecto | Uso |
|---|---|---|
| `NODE_ENV` | — | `production` activa cookies `Secure` (`__Host-`) y HSTS. |
| `PORT` / `LG_HOST` | `3000` / `127.0.0.1` | Dónde escucha (detrás de Caddy). |
| `LG_DB` | `./data/linkguard.db` | Archivo SQLite (permisos 600). |
| `LG_TRUST_PROXY` | `0` | `1` detrás de Caddy (usa la última IP de `X-Forwarded-For` para límites). |
| `LG_REGISTRATION` | `open` | `closed` desactiva el registro público. |
| `LG_NETCHECK_URL` | — | `http://127.0.0.1:3100`. Sin ella, el análisis activo aparece «no configurado». |
| `LG_NETCHECK_TOKEN` | — | Token compartido (≥32 caracteres). |
| `LG_SECURE_COOKIES` | — | `1` fuerza cookies Secure fuera de producción. |

## Servicio de red (`netcheck/index.js`, usuario `lgnet`)

| Variable | Uso |
|---|---|
| `LG_NETCHECK_TOKEN` | Obligatoria, la misma que la app. |
| `LG_NETCHECK_PORT` | `3100`. |
| `GSB_API_KEY`, `VT_API_KEY`, `URLHAUS_AUTH_KEY`, `PHISHTANK_USERNAME`, `PHISHTANK_APP_KEY` | Opcionales (ver CLAVES-API.md). |

## Ejecución local

```bash
export LG_NETCHECK_TOKEN=$(openssl rand -hex 32)
node netcheck/index.js &                                            # terminal 1
LG_NETCHECK_URL=http://127.0.0.1:3100 node server/index.js          # terminal 2
LG_ADMIN_PASSWORD='…' node server/cli.js create-admin tu@correo.com "Nombre"
# abrir http://127.0.0.1:3000
```
Comandos de consola: `create-admin`, `set-role correo admin|user`, `purge`, `backup [carpeta] [conservar]`.
