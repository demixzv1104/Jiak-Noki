# Publicar Jiak Noki en internet e instalarla como app

Al terminar tendrás un enlace (por ejemplo `https://jiak-noki.onrender.com`) que abre la app desde cualquier celular o computadora, y la podrás **instalar** con su ícono, como una app normal.

Necesitas dos cuentas gratuitas: **GitHub** (guarda el código) y **Render** (lo pone en internet). No hace falta escribir comandos.

---

## Paso 1. Subir el proyecto a GitHub

1. Descomprime `jiak-noki.zip` en tu computadora.
2. Crea una cuenta en github.com (si no tienes).
3. Arriba a la derecha, pulsa **+** → **New repository**.
   - **Repository name:** `jiak-noki`.
   - Puede ser **Public** o **Private**.
   - Pulsa **Create repository**.
4. En la página del repositorio nuevo, pulsa **uploading an existing file**.
5. Abre la carpeta `jiak-noki` que descomprimiste, **selecciona todo su contenido** (las carpetas `server`, `public`, `engine`, etc., y los archivos `package.json`, `render.yaml`…) y arrástralo a la página.
   > Arrastra el **contenido** de la carpeta, no la carpeta misma: `package.json` debe quedar en la raíz del repositorio.
   > Si tu sistema oculta los archivos que empiezan con punto (`.node-version`, `.gitignore`), no pasa nada: la app funciona igual.
6. Abajo, pulsa **Commit changes** y espera a que termine de subir.

## Paso 2. Publicar en Render

1. Entra a render.com y pulsa **Get Started**. Elige **iniciar sesión con GitHub** y acepta los permisos.
2. En el panel, pulsa **New +** → **Blueprint**.
3. Conecta tu cuenta de GitHub si te lo pide y elige el repositorio **jiak-noki**.
4. Render lee el archivo `render.yaml` y te pide un valor:
   - **JN_DEMO_PASSWORD:** inventa la contraseña de la **cuenta de demostración**.
     - Debe tener **10 caracteres o más** y **no** debe contener la palabra «demo».
     - Ejemplo de formato: `presentacion-escolar-2026` (usa una propia).
     - Anótala: el correo de esa cuenta es `demo@jiaknoki.app`.
5. Pulsa **Apply** / **Deploy**. La primera vez tarda unos minutos.
6. Cuando el servicio diga **Live**, abre el enlace que aparece arriba (termina en `.onrender.com`).

## Paso 3. Instalarla como app

- **Android (Chrome):** abre el enlace, toca el menú **⋮** → **Instalar app** (o **Agregar a pantalla de inicio**).
- **iPhone (Safari):** abre el enlace, toca **Compartir** → **Agregar a inicio**.
- **Computadora (Chrome o Edge):** en la barra de direcciones aparece un ícono de instalar; o ve a **Ajustes → Instalar como app** dentro de Jiak Noki.

La app se abre en su propia ventana, sin barra del navegador, con el ícono del emblema.

## Antes de presentar (importante)

El plan gratuito de Render tiene dos limitaciones ([documentación de Render](https://render.com/docs/free)):

1. **Se duerme** tras 15 minutos sin visitas. Al abrirla de nuevo tarda **alrededor de un minuto** en despertar.
2. **Borra los datos** (cuentas, rating, XP) cuando se duerme, se reinicia o se actualiza.

Para que la presentación salga bien:
- **Ábrela 5 minutos antes** de presentar y deja la pestaña abierta.
- Entra con la **cuenta de demostración** (`demo@jiaknoki.app` y tu contraseña): se crea sola cada vez que la app despierta.
- Juega una o dos rondas antes, para que el perfil y la clasificación ya tengan datos que mostrar.
- Si tus compañeros crean cuentas durante la presentación, funcionan normalmente mientras la app siga despierta.

**Para conservar los datos permanentemente** hace falta un plan de pago con disco persistente. En Render: cambia el servicio a un plan de pago, agrega un **Disk** montado en `/var/data` y añade la variable `JN_DB=/var/data/jiak-noki.db`. No requiere cambiar el código.

## Actualizar la app

Sube los archivos modificados al mismo repositorio de GitHub (**Add file → Upload files**). Render vuelve a publicar automáticamente en unos minutos. En el plan gratuito, esto también borra los datos.

## Si algo falla

| Síntoma | Qué revisar |
|---|---|
| Render dice «Build failed» | Que `package.json` esté en la raíz del repositorio, no dentro de otra carpeta |
| La página tarda en abrir | Es normal la primera vez tras dormirse (alrededor de 1 minuto) |
| «No hay conexión con el servidor» | Que el servicio esté en **Live** en Render, y la conexión a internet del dispositivo |
| No puedo entrar con la cuenta demo | Revisa la contraseña en Render → servicio → **Environment** → `JN_DEMO_PASSWORD`. Si contiene «demo» o es corta, cámbiala y pulsa **Save, rebuild and deploy** |
| No aparece «Instalar app» | Debe abrirse con el enlace `https://` (no funciona desde un archivo descargado) y en Chrome, Edge o Safari |
