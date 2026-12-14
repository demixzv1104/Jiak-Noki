# Claves de las fuentes externas — guía paso a paso

LinkGuard funciona sin ninguna clave: el análisis pasivo y las comprobaciones activas propias (DNS, antigüedad RDAP, certificado, redirecciones, contenido) no necesitan claves. Cada fuente sin clave aparece en los informes como **«No verificado — fuente no configurada»**. Nunca se inventa un resultado.

## Dónde viven las claves (y dónde no)

- **Sí:** en AWS SSM Parameter Store como *SecureString* (cifradas), bajo `/linkguard/<NOMBRE>`. Al arrancar el servicio de red, un script que corre como root las lee y las pasa solo a ese proceso (usuario `lgnet`).
- **No:** en el código, en el repositorio, en el navegador, en la aplicación web (usuario `lgapp`), ni en los registros. Los mensajes de error se filtran para no incluir claves (hay una prueba automática de esto).
- Para cargarlas usa `infra/aws/put-secret.sh NOMBRE`: pide el valor sin mostrarlo y no queda en el historial del shell. **No pegues claves en chats, correos ni capturas.**

| Variable | Fuente | ¿Obligatoria para esa fuente? |
|---|---|---|
| `GSB_API_KEY` | Google Safe Browsing v4 | Sí |
| `VT_API_KEY` | VirusTotal API v3 | Sí |
| `URLHAUS_AUTH_KEY` | URLhaus (abuse.ch) | Sí |
| `PHISHTANK_USERNAME` | PhishTank | Sí (se usa en el User-Agent que PhishTank exige) |
| `PHISHTANK_APP_KEY` | PhishTank | Opcional (da más cuota) |

---

## 1. Google Safe Browsing

> **Condición de uso importante:** la API Safe Browsing v4 es solo para uso **no comercial**. Si LinkGuard se usa con fines comerciales, Google indica usar **Web Risk API** (de pago) en su lugar.

1. Entra a <https://console.cloud.google.com/> con una cuenta de Google y crea un proyecto (p. ej. «linkguard»).
2. En **APIs y servicios → Biblioteca**, busca **Safe Browsing API** y pulsa **Habilitar**.
3. En **APIs y servicios → Credenciales → Crear credenciales → Clave de API**.
4. Pulsa **Restringir clave** → *Restricciones de API* → elige solo **Safe Browsing API**. (Opcional: restricción por IP con la IP pública que entrega el despliegue.)
5. Copia la clave y ejecútala: `infra/aws/put-secret.sh GSB_API_KEY`.

## 2. VirusTotal

> La API pública es gratuita con límites (LinkGuard aplica 4 consultas/minuto y 500/día) y **no está permitida en productos o servicios comerciales**. LinkGuard solo **consulta** el último análisis conocido de una URL (`GET /api/v3/urls/{id}`); nunca la envía a analizar, porque eso la haría visible para la comunidad de VirusTotal.

1. Crea una cuenta en <https://www.virustotal.com/gui/join-us> y confirma tu correo.
2. Abre tu perfil (arriba a la derecha) → **API key**.
3. Copia la clave: `infra/aws/put-secret.sh VT_API_KEY`.

## 3. URLhaus (abuse.ch)

1. Entra a <https://auth.abuse.ch/> e inicia sesión (permite cuentas de GitHub, Google, LinkedIn o X).
2. En tu perfil, en **Optional / Auth-Key**, genera una **Auth-Key**.
3. Guárdala: `infra/aws/put-secret.sh URLHAUS_AUTH_KEY`.
Uso gratuito bajo «fair use»; LinkGuard limita a 60 consultas/minuto y guarda en caché 30 minutos.

## 4. PhishTank

1. Regístrate en <https://phishtank.org/register.php> (el registro de nuevas cuentas a veces está cerrado; si es así, deja la fuente sin configurar).
2. Tu **nombre de usuario** se usa en el encabezado `User-Agent: phishtank/<usuario>` que PhishTank solicita: `infra/aws/put-secret.sh PHISHTANK_USERNAME`.
3. Opcional: en **Developer → Application key**, crea una clave: `infra/aws/put-secret.sh PHISHTANK_APP_KEY`.

## Comprobación

Tras cargar una clave, `put-secret.sh` reinicia el servicio de red. Entra como administración → **Administración → Estado del sistema**: la fuente debe aparecer como «Disponible». Después analiza una URL con análisis activo y revisa en el informe que la fuente aparezca como «Realizada». Si muestra un error (p. ej. `HTTP 403`), revisa la clave o sus restricciones.

## Sin AWS (desarrollo local)

Exporta las variables solo en la terminal del servicio de red, nunca en archivos del repositorio:
```bash
export LG_NETCHECK_TOKEN=$(openssl rand -hex 32)
read -rs VT_API_KEY && export VT_API_KEY
node netcheck/index.js
```
