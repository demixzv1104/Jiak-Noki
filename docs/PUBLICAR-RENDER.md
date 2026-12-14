# Publicar en Render (como Jiak Noki)

Opción rápida y gratuita para tener LinkGuard en línea con su enlace e instalarla en el celular.

1. El código está en GitHub (`Demixzv1104/LinkGuard`).
2. En Render se crea un **Web Service** con: runtime Node, plan Free, *Build command* `true`, *Start command* `node --no-warnings scripts/start-all.js`, *Health check* `/api/health`, variables `NODE_ENV=production` y `LG_TRUST_PROXY=1` (o se usa `render.yaml`).
3. `scripts/start-all.js` arranca el servicio de red aislado como proceso hijo (con un token aleatorio y las claves de API) y luego la app web **sin** las claves.
4. Claves de API (opcionales): en Render → el servicio → **Environment** → agrega `GSB_API_KEY`, `VT_API_KEY`, `URLHAUS_AUTH_KEY`, `PHISHTANK_USERNAME`, `PHISHTANK_APP_KEY` como variables (Render las guarda cifradas y nunca llegan al navegador). Guía: [CLAVES-API.md](CLAVES-API.md).
5. Primer administrador: Render → **Shell** → `LG_ADMIN_PASSWORD='…' node server/cli.js create-admin tu@correo.com "Nombre"`.

## Diferencias con AWS (importante)

| | Render gratis | AWS (infra/aws) |
|---|---|---|
| Datos | **Se borran** al reiniciar/redeplegar o tras dormir | Disco cifrado persistente + respaldos |
| Arranque | Se duerme tras 15 min sin uso; primera carga lenta | Siempre encendido |
| Aislamiento de red | Solo la capa de código (validación + fijación de DNS) | Código + firewall por usuario + systemd + IMDSv2 |
| Costo | 0 USD | ~20 USD/mes |

Render sirve para probar y enseñar la app; para uso real con cuentas que deben conservarse, AWS (o el plan de pago de Render con disco persistente).

## Instalar en el celular

Abre la URL en Chrome (Android) → menú ⋮ → **Instalar aplicación**, o en Safari (iPhone) → Compartir → **Agregar a pantalla de inicio**. En Android, LinkGuard aparece además en el menú **Compartir**: comparte un enlace desde WhatsApp o el correo y llega listo para analizar.
