"use strict";
/* Servicio de red aislado. Escucha SOLO en 127.0.0.1 y exige un token compartido.
   En producción corre como otro usuario del sistema (lgnet) con reglas de firewall que le impiden llegar a redes privadas
   y al servicio de metadatos de AWS; la aplicación principal (lgapp) no tiene salida a internet. */
const http = require("http"), crypto = require("crypto");
const { createSafeNet } = require("./safenet.js");
const { createChecks } = require("./checks.js");
const { createIntel } = require("./intel.js");
const { parseUrl, UrlError } = require("../engine/url.js");

function createNetcheckServer(opts = {}) {
  const token = opts.token || "";
  if (!token || token.length < 32) throw new Error("Se requiere un token de al menos 32 caracteres (LG_NETCHECK_TOKEN)");
  const safe = opts.safe || createSafeNet(opts.safeOptions || {});
  const checks = opts.checks || createChecks(safe, opts.checkOptions || {});
  const intel = opts.intel || createIntel(safe, opts.intelOptions || {});
  const maxConc = opts.maxConcurrent || 4, maxQueue = opts.maxQueue || 16;
  let running = 0; const queue = [];
  const slot = () => new Promise((res, rej) => { if (running < maxConc) { running++; res(); } else if (queue.length < maxQueue) queue.push(res); else rej(Object.assign(new Error("Servicio ocupado"), { status: 503 })); });
  const release = () => { const n = queue.shift(); if (n) n(); else running--; };
  const tokBuf = Buffer.from(token);
  const authOk = (h) => { const m = /^Bearer (.+)$/.exec(String(h || "")); if (!m) return false; const b = Buffer.from(m[1]); return b.length === tokBuf.length && crypto.timingSafeEqual(b, tokBuf); };
  const send = (res, st, obj) => { const d = JSON.stringify(obj); res.writeHead(st, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(d), "Cache-Control": "no-store" }); res.end(d); };

  const server = http.createServer(async (req, res) => {
    try {
      if (!authOk(req.headers.authorization)) return send(res, 401, { error: "no autorizado", code: "unauthorized" });
      if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, sources: intel.configured, running, queued: queue.length });
      if (req.method !== "POST" || req.url !== "/check") return send(res, 404, { error: "no encontrado", code: "not_found" });
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > 8192) return send(res, 413, { error: "demasiado grande", code: "too_large" }); chunks.push(c); }
      let url;
      try { url = JSON.parse(Buffer.concat(chunks).toString("utf8")).url; parseUrl(url); }
      catch (e) { return send(res, 400, { error: e instanceof UrlError ? e.message : "solicitud inválida", code: "validation" }); }
      await slot();
      try {
        const href = parseUrl(url).href;
        const [active, threat] = await Promise.all([checks.run(href), intel.lookup(href)]);
        send(res, 200, { active, intel: threat });
      } finally { release(); }
    } catch (e) {
      if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : "error interno", code: e.status === 503 ? "busy" : "server_error" });
      if (!e.status) console.error("netcheck:", e && e.message);
    }
  });
  server.requestTimeout = 60e3; server.headersTimeout = 10e3;
  return server;
}
module.exports = { createNetcheckServer };
