"use strict";
/* Salida a la red controlada (anti-SSRF). Única puerta de salida del servicio netcheck.
   - Solo http/https y puertos permitidos.
   - Resuelve el nombre UNA vez, rechaza si CUALQUIER dirección no es pública y se conecta a la IP ya verificada
     (fijación de DNS: evita DNS rebinding entre la verificación y la conexión).
   - Revalida cada salto de redirección; máximo de saltos; tiempos límite; límite de bytes leídos.
   - Comprueba además la IP real del socket conectado (defensa en profundidad).
   - Nunca envía cookies ni credenciales; no ejecuta nada de lo descargado. */
const http = require("http"), https = require("https"), dns = require("dns"), net = require("net");
const { classifyIp } = require("../engine/ip.js");

const PORTS = new Set([80, 443, 8080, 8443]);
const UA = "LinkGuard/1.0 (analizador de seguridad de enlaces)";
class NetBlocked extends Error { constructor(reason, detail) { super(reason); this.code = "blocked"; this.reason = reason; this.detail = detail; } }

function createSafeNet(opts = {}) {
  const prod = process.env.NODE_ENV === "production";
  // SOLO PRUEBAS: permite 127.0.0.1 para servidores locales de prueba. Se ignora en producción.
  const allowLoopback = !!opts.allowLoopbackForTests && !prod;
  const resolver = opts.resolver || ((host) => dns.promises.lookup(host, { all: true, verbatim: true }).then((r) => r.map((x) => x.address)));
  const ports = opts.ports || PORTS;

  function ipVerdict(ip) {
    if (allowLoopback && (ip === "127.0.0.1" || ip === "::1")) return { public: true, reason: "loopback (solo pruebas)" };
    return classifyIp(ip);
  }
  // Resuelve y verifica. Devuelve la IP fijada.
  async function resolveSafe(hostname) {
    const bare = hostname.replace(/^\[|\]$/g, "");
    let ips;
    if (net.isIP(bare)) ips = [bare];
    else {
      try { ips = await withTimeout(resolver(bare), opts.dnsTimeoutMs || 4000, "dns_timeout"); }
      catch (e) { const err = new Error("No se pudo resolver " + bare + ": " + (e.code || e.message)); err.code = e.code === "ENOTFOUND" || e.code === "ENODATA" ? "nxdomain" : e.code || "dns_error"; throw err; }
    }
    if (!ips || !ips.length) { const err = new Error("Sin direcciones"); err.code = "nxdomain"; throw err; }
    const verdicts = ips.map((ip) => ({ ip, ...ipVerdict(ip) }));
    const bad = verdicts.find((v) => !v.public);
    if (bad) throw new NetBlocked("El destino resuelve a una dirección no pública (" + bad.ip + ": " + bad.reason + ")", verdicts);
    return { ip: ips.find((x) => net.isIPv4(x)) || ips[0], all: verdicts };
  }
  function checkUrl(u) {
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new NetBlocked("Esquema no permitido: " + u.protocol);
    if (u.username || u.password) throw new NetBlocked("No se envían credenciales incrustadas en la URL");
    const port = Number(u.port || (u.protocol === "https:" ? 443 : 80));
    if (!ports.has(port)) throw new NetBlocked("Puerto no permitido: " + port);
    return port;
  }

  /* Una sola petición (sin seguir redirecciones). method HEAD/GET. Lee como máximo maxBytes del cuerpo. */
  async function request(urlStr, o = {}) {
    const u = new URL(urlStr), port = checkUrl(u);
    const pinned = await resolveSafe(u.hostname);
    const lib = u.protocol === "https:" ? https : http;
    const timeoutMs = o.timeoutMs || 8000, maxBytes = o.maxBytes == null ? 128 * 1024 : o.maxBytes;
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (fn, v) => { if (!done) { done = true; clearTimeout(timer); fn(v); } };
      const req = lib.request({
        protocol: u.protocol, hostname: u.hostname.replace(/^\[|\]$/g, ""), port, method: o.method || "GET", path: u.pathname + u.search,
        headers: { "User-Agent": UA, Accept: o.accept || "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "Accept-Encoding": "identity", Connection: "close", ...(o.headers || {}) },
        agent: false, // sin reutilizar conexiones
        lookup: (_h, _o, cb) => { const fam = net.isIPv6(pinned.ip) ? 6 : 4; if (_o && _o.all) cb(null, [{ address: pinned.ip, family: fam }]); else cb(null, pinned.ip, fam); },  // IP fijada
        servername: net.isIP(u.hostname.replace(/^\[|\]$/g, "")) ? undefined : u.hostname,
        rejectUnauthorized: o.rejectUnauthorized !== false,
        ca: opts.ca, maxHeaderSize: 16 * 1024
      }, (res) => {
        const ra = res.socket && res.socket.remoteAddress;
        if (ra && !ipVerdict(ra.replace(/^::ffff:/, "")).public) { req.destroy(); return finish(reject, new NetBlocked("Conexión a dirección no pública detectada: " + ra)); }
        const out = { status: res.statusCode, headers: res.headers, ip: pinned.ip, body: "", bytes: 0, truncated: false };
        const ct = String(res.headers["content-type"] || "");
        const want = o.method !== "HEAD" && maxBytes > 0 && (!o.onlyTypes || o.onlyTypes.some((t) => ct.includes(t)));
        if (!want) { res.destroy(); return finish(resolve, out); }
        const chunks = [];
        res.on("data", (c) => {
          out.bytes += c.length;
          if (out.bytes > maxBytes) { chunks.push(c.subarray(0, c.length - (out.bytes - maxBytes))); out.bytes = maxBytes; out.truncated = true; res.destroy(); finish(resolve, Object.assign(out, { body: Buffer.concat(chunks).toString("utf8") })); }
          else chunks.push(c);
        });
        res.on("end", () => finish(resolve, Object.assign(out, { body: Buffer.concat(chunks).toString("utf8") })));
        res.on("error", (e) => finish(reject, e));
      });
      const timer = setTimeout(() => { req.destroy(); finish(reject, Object.assign(new Error("Tiempo de espera agotado"), { code: "timeout" })); }, timeoutMs);
      req.on("error", (e) => finish(reject, e));
      if (o.body) req.write(o.body);
      req.end();
    });
  }

  /* Sigue redirecciones con revalidación en cada salto. */
  async function follow(urlStr, o = {}) {
    const maxHops = o.maxHops == null ? 5 : o.maxHops, hops = [];
    let cur = urlStr;
    for (let i = 0; ; i++) {
      let r;
      try { r = await request(cur, o); }
      catch (e) { if (e instanceof NetBlocked) return { hops, final: cur, blocked: { url: cur, reason: e.reason }, truncated: false }; throw Object.assign(e, { hops }); }
      const loc = r.headers.location;
      if (r.status >= 300 && r.status < 400 && loc) {
        let next;
        try { next = new URL(loc, cur).href; } catch (_) { return { hops, final: cur, response: r, blocked: { url: String(loc).slice(0, 300), reason: "Redirección inválida" } }; }
        hops.push({ status: r.status, url: cur, ip: r.ip });
        if (!/^https?:$/.test(new URL(next).protocol)) return { hops, final: next, blocked: { url: next.slice(0, 300), reason: "Redirección a esquema no permitido" }, truncated: false };
        if (i + 1 > maxHops) return { hops, final: next, truncated: true };
        cur = next; continue;
      }
      return { hops, final: cur, response: r, truncated: false };
    }
  }
  return { request, follow, resolveSafe, checkUrl, ipVerdict, allowLoopback };
}
const withTimeout = (p, ms, code) => new Promise((res, rej) => { const t = setTimeout(() => rej(Object.assign(new Error(code), { code })), ms); p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); });
module.exports = { createSafeNet, NetBlocked, withTimeout, PORTS, UA };
