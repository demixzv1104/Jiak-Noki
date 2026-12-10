"use strict";
const { openDb } = require("./db.js");
const { createApp } = require("./app.js");
const env = process.env, prod = env.NODE_ENV === "production";
const db = openDb(env.JN_DB || "./data/jiak-noki.db");
const app = createApp(db, {
  secureCookies: prod,
  trustProxy: env.JN_TRUST_PROXY === "1",
  allowedOrigins: (env.JN_ORIGINS || "").split(",").filter(Boolean)
});
const port = Number(env.PORT || 3000);
(async () => {
  // Opcional: JN_DEMO_EMAIL + JN_DEMO_PASSWORD crean una cuenta de demostración si no existe.
  if (env.JN_DEMO_PASSWORD) {
    try { if (await app.services.ensureDemoAccount(env.JN_DEMO_EMAIL || "demo@jiaknoki.app", env.JN_DEMO_PASSWORD)) console.log("Cuenta de demostración creada."); }
    catch (e) { console.error("No se pudo crear la cuenta de demostración:", e.message); }
  }
  app.listen(port, () => console.log("Jiak Noki en http://localhost:" + port));
})();
const stop = () => { app.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);
