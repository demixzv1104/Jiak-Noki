"use strict";
/* Arranque combinado para plataformas de un solo proceso (Render, etc.):
   lanza el servicio de red aislado como proceso hijo (con las claves de API) y luego la app web (SIN las claves).
   En AWS se usan servicios separados con usuarios distintos (ver infra/); esto es el equivalente para una sola máquina. */
const { spawn } = require("child_process");
const crypto = require("crypto"), path = require("path");
const KEYS = ["GSB_API_KEY", "VT_API_KEY", "URLHAUS_AUTH_KEY", "PHISHTANK_USERNAME", "PHISHTANK_APP_KEY"];
const token = crypto.randomBytes(32).toString("hex");
const port = String(process.env.LG_NETCHECK_PORT || 3100);
const childEnv = { PATH: process.env.PATH, NODE_ENV: process.env.NODE_ENV || "production", LG_NETCHECK_TOKEN: token, LG_NETCHECK_PORT: port };
for (const k of KEYS) if (process.env[k]) childEnv[k] = process.env[k];
const child = spawn(process.execPath, ["--no-warnings", path.join(__dirname, "..", "netcheck", "index.js")], { env: childEnv, stdio: "inherit" });
child.on("exit", (code) => { console.error("El servicio de red terminó (código " + code + "); se reinicia todo."); process.exit(1); });
for (const k of KEYS) delete process.env[k];          // la app web no conserva las claves
process.env.LG_NETCHECK_URL = "http://127.0.0.1:" + port;
process.env.LG_NETCHECK_TOKEN = token;
if (!process.env.LG_HOST) process.env.LG_HOST = "0.0.0.0";   // la plataforma enruta al puerto PORT
const stop = () => { child.kill("SIGTERM"); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);
setTimeout(() => require("../server/index.js"), 300);
