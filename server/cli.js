"use strict";
/* Tareas administrativas (no expuestas por HTTP).
   Uso: node --no-warnings server/cli.js close-season 2026-12
   Cierra una temporada: guarda la clasificación final en season_results. NO reinicia ratings. */
const { openDb } = require("./db.js");
const { createServices } = require("./services.js");
const [cmd, arg] = process.argv.slice(2);
const db = openDb(process.env.JN_DB || "./data/jiak-noki.db");
const svc = createServices(db);
if (cmd === "close-season" && /^\d{4}-(\d{2}|Q[1-4])$/.test(arg || "")) {
  console.log(svc.closeSeason(arg) ? "Temporada " + arg + " cerrada." : "La temporada " + arg + " ya estaba cerrada.");
} else { console.error("Uso: node --no-warnings server/cli.js close-season AAAA-MM"); process.exitCode = 1; }
db.close();
