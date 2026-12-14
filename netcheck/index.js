"use strict";
/* Arranque del servicio de red aislado. Variables: LG_NETCHECK_TOKEN (obligatoria), LG_NETCHECK_PORT (3100),
   GSB_API_KEY, VT_API_KEY, URLHAUS_AUTH_KEY, PHISHTANK_USERNAME, PHISHTANK_APP_KEY (opcionales). Ver docs/CLAVES-API.md. */
const { createNetcheckServer } = require("./server.js");
const port = Number(process.env.LG_NETCHECK_PORT || 3100);
let server;
try { server = createNetcheckServer({ token: process.env.LG_NETCHECK_TOKEN }); }
catch (e) { console.error(e.message); process.exit(1); }
server.listen(port, "127.0.0.1", () => {
  console.log("netcheck en http://127.0.0.1:" + port + " (solo local)");
});
const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);
