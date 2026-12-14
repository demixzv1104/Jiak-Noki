"use strict";
/* Servidor principal de LinkGuard. Escucha solo en 127.0.0.1 por defecto: en producción lo publica Caddy (TLS).
   Variables de entorno: ver docs/CONFIGURACION.md. Este proceso NO tiene claves de API: las tiene el servicio de red aislado. */
const { openDb } = require("./db.js");
const { createApp } = require("./app.js");
const { createNetClient } = require("./netclient.js");
const env = process.env, prod = env.NODE_ENV === "production";

const db = openDb(env.LG_DB || "./data/linkguard.db");
const netcheck = env.LG_NETCHECK_URL ? createNetClient({ url: env.LG_NETCHECK_URL, token: env.LG_NETCHECK_TOKEN }) : null;
if (prod && netcheck && !env.LG_NETCHECK_TOKEN) { console.error("LG_NETCHECK_TOKEN es obligatorio en producción"); process.exit(1); }
const app = createApp(db, {
  secureCookies: prod || env.LG_SECURE_COOKIES === "1",
  trustProxy: env.LG_TRUST_PROXY === "1",
  registration: env.LG_REGISTRATION === "closed" ? "closed" : "open",
  netcheck,
  version: require("../package.json").version
});
const port = Number(env.PORT || 3000), host = env.LG_HOST || "127.0.0.1";
app.listen(port, host, () => console.log("LinkGuard en http://" + host + ":" + port + (netcheck ? " · análisis activo: " + env.LG_NETCHECK_URL : " · análisis activo: no configurado")));
if (netcheck) netcheck.refresh().catch(() => {});
const purge = setInterval(() => { try { app.services.purgeAll(); } catch (e) { console.error("Purga:", e.message); } }, 3600e3); purge.unref();
const stop = () => { app.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);
