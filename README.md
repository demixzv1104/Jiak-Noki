# LinkGuard

Analizador de seguridad de enlaces, en español. Se instala como app en el celular o la computadora (PWA) y recibe enlaces desde el menú «Compartir». Estima el riesgo de una URL (0–100), explica por qué en lenguaje sencillo y con detalle técnico, y **nunca abre el enlace en tu navegador ni ejecuta su código**.

- **Análisis pasivo** (siempre, sin tocar la red): imitación de marcas, homoglifos y mezcla de alfabetos, punycode, errores tipográficos, truco `texto@sitio`, IP disfrazadas o internas, acortadores, parámetros de redirección (con análisis del destino incrustado), codificación múltiple, archivos ejecutables, palabras de cebo, puertos y estructura.
- **Análisis activo** (opcional y con confirmación): DNS, antigüedad del dominio (RDAP), certificado TLS, cadena de redirecciones, formulario de contraseña y meta refresh — desde un servicio de red aislado con protección anti-SSRF.
- **Fuentes externas**: Google Safe Browsing, VirusTotal (solo consulta), URLhaus y PhishTank. Sin clave aparecen como «No verificado».
- **Cuentas** con historial privado (filtros, borrado), estadísticas, configuración de privacidad, exportación y eliminación de cuenta; **administración** con cifras agregadas y gestión de roles sin acceso a historiales.

Niveles: 0–20 bajo · 21–40 moderado · 41–60 elevado · 61–80 alto · 81–100 crítico. HTTPS nunca resta puntos.

## Inicio rápido (local)

Requiere Node.js ≥ 22.5. Sin dependencias (`npm install` no es necesario).
```bash
export LG_NETCHECK_TOKEN=$(openssl rand -hex 32)
node netcheck/index.js &
LG_NETCHECK_URL=http://127.0.0.1:3100 node server/index.js
# http://127.0.0.1:3000 — crea un admin: LG_ADMIN_PASSWORD='…' node server/cli.js create-admin tu@correo.com "Nombre"
```

## Pruebas

```bash
npm test            # motor, servidor, servicio de red y fuentes (135 pruebas)
npm run test:e2e    # navegador real (Playwright + Chromium; 16 pruebas)
```

## Documentación

| Documento | Contenido |
|---|---|
| [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) | Componentes, flujo de un análisis, datos |
| [docs/SEGURIDAD.md](docs/SEGURIDAD.md) | Modelo de amenazas, defensas y pruebas que las cubren, privacidad, limitaciones |
| [docs/CLAVES-API.md](docs/CLAVES-API.md) | Cómo obtener y configurar cada clave sin exponerla |
| [docs/DESPLIEGUE-AWS.md](docs/DESPLIEGUE-AWS.md) | Despliegue, costos, primer admin, actualizaciones, restauración, verificaciones |
| [docs/CONFIGURACION.md](docs/CONFIGURACION.md) | Variables de entorno y comandos de consola |
| [docs/PUBLICAR-RENDER.md](docs/PUBLICAR-RENDER.md) | Publicar gratis en Render e instalar en el celular |
| [docs/DECISIONES.md](docs/DECISIONES.md) | Registro de decisiones técnicas |

## Estructura

```
engine/    motor puro (sin red)          server/   API, cuentas, historial, administración
netcheck/  servicio de red aislado       public/   interfaz
infra/     AWS (CloudFormation, instalación, systemd, firewall, Caddy)
tests/     pruebas automáticas           docs/     documentación
```
