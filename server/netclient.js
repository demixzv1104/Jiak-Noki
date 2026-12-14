"use strict";
/* Cliente del servicio de red aislado (netcheck). La aplicación principal nunca sale a internet:
   le pide a netcheck (otro proceso, otro usuario del sistema) que haga las comprobaciones activas. */
const http = require("http");

function createNetClient({ url, token, timeoutMs }) {
  const base = new URL(url);
  if (base.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)) throw new Error("LG_NETCHECK_URL debe apuntar a 127.0.0.1 (servicio local)");
  let caps = { available: false, reason: "Comprobando el servicio de red…", sources: { safebrowsing: false, virustotal: false, urlhaus: false, phishtank: false } };

  function call(method, path, body, ms) {
    return new Promise((resolve, reject) => {
      const data = body ? JSON.stringify(body) : null;
      const req = http.request({ host: base.hostname.replace(/[[\]]/g, ""), port: base.port || 80, method, path, timeout: ms,
        headers: { Authorization: "Bearer " + (token || ""), ...(data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {}) } }, (res) => {
        let size = 0; const chunks = [];
        res.on("data", (c) => { size += c.length; if (size > 1024 * 1024) req.destroy(Object.assign(new Error("respuesta demasiado grande"), { code: "too_large" })); else chunks.push(c); });
        res.on("end", () => {
          let j; try { j = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch (_) { return reject(Object.assign(new Error("respuesta inválida"), { code: "bad_response" })); }
          if (res.statusCode >= 400) return reject(Object.assign(new Error(j && j.error || "error " + res.statusCode), { code: j && j.code || "http_" + res.statusCode }));
          resolve(j);
        });
      });
      req.on("timeout", () => req.destroy(Object.assign(new Error("tiempo agotado"), { code: "timeout" })));
      req.on("error", (e) => reject(Object.assign(e, { code: e.code || "net_error" })));
      if (data) req.write(data);
      req.end();
    });
  }
  async function refresh() {
    try { const h = await call("GET", "/health", null, 3000); caps = { available: !!h.ok, reason: h.ok ? null : "Servicio de red no disponible", sources: h.sources || caps.sources }; }
    catch (e) { caps = { ...caps, available: false, reason: "Servicio de red no disponible (" + e.code + ")" }; }
    return caps;
  }
  const timer = setInterval(() => refresh().catch(() => {}), 60e3); timer.unref();
  return {
    capabilities: () => caps,
    refresh,
    health: () => call("GET", "/health", null, 3000),
    async check(target) { const r = await call("POST", "/check", { url: target }, timeoutMs || 45000); caps.available = true; return r; }
  };
}
module.exports = { createNetClient };
