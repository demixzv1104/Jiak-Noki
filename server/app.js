"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const S = require("./security.js");
const { createServices, LEVELS } = require("./services.js");
const { HttpError } = S;

const COOKIE = "lg_session", MAX_BODY = 16 * 1024;
const PUBLIC = path.join(__dirname, "..", "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
// CSP de la interfaz: sin scripts ni estilos en línea, sin orígenes externos. Nada del sitio analizado se carga en la página.
const PAGE_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests";

function serveStatic(req, res, pathname) {
  let rel;
  if (pathname === "/compartir") pathname = "/";   // destino de «Compartir» del celular (Web Share Target): misma interfaz
  try { rel = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, ""); } catch (_) { return false; }
  if (rel.includes("\0")) return false;
  const file = path.resolve(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) return false;     // bloquea ../
  let st; try { st = fs.statSync(file); } catch (_) { return false; }
  if (!st.isFile()) return false;
  const data = fs.readFileSync(file), ext = path.extname(file);
  res.setHeader("Content-Security-Policy", PAGE_CSP);
  res.setHeader("Cache-Control", ext === ".html" || rel === "sw.js" ? "no-cache" : "public, max-age=600");
  res.writeHead(200, { "Content-Type": TYPES[ext] || "application/octet-stream", "Content-Length": data.length });
  if (req.method === "HEAD") res.end(); else res.end(data);
  return true;
}

function createApp(db, opts = {}) {
  const svc = opts.services || createServices(db, opts);
  const secure = opts.secureCookies !== false;
  const sessionMs = opts.sessionTtlMs || 7 * 864e5;
  const clientIp = (req) => { if (opts.trustProxy) { const f = String(req.headers["x-forwarded-for"] || "").split(",").pop().trim(); if (f) return f.slice(0, 64); } return req.socket.remoteAddress; };
  const cookies = (req) => { const out = {}; for (const c of String(req.headers.cookie || "").split(";")) { const i = c.indexOf("="); if (i > 0) out[c.slice(0, i).trim()] = c.slice(i + 1).trim(); } return out; };
  const setCookie = (res, token, maxAgeSec) => res.setHeader("Set-Cookie", (secure ? "__Host-" : "") + COOKIE + "=" + token + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" + maxAgeSec + (secure ? "; Secure" : ""));
  const cookieName = (secure ? "__Host-" : "") + COOKIE;
  function send(res, status, body) {
    const data = JSON.stringify(body);
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(data) });
    res.end(data);
  }
  function readBody(req, res) {
    return new Promise((resolve, reject) => {
      if (!["POST", "PATCH", "PUT", "DELETE"].includes(req.method)) return resolve(undefined);
      const ct = String(req.headers["content-type"] || "");
      let size = 0; const chunks = [];
      req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { res.setHeader("Connection", "close"); res.once("finish", () => req.destroy()); reject(new HttpError(413, "Solicitud demasiado grande", "too_large")); } else chunks.push(c); });
      req.on("end", () => {
        if (!chunks.length) return resolve(undefined);
        if (!ct.startsWith("application/json")) return reject(new HttpError(415, "Se requiere application/json", "unsupported"));
        try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch (_) { reject(new HttpError(400, "JSON inválido", "validation")); }
      });
      req.on("error", reject);
    });
  }
  // Defensa CSRF adicional a SameSite=Strict: los cambios exigen Origin del mismo sitio (o ausente, p. ej. clientes no navegador) y JSON.
  function checkOrigin(req) {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
    const o = req.headers.origin, sf = req.headers["sec-fetch-site"];
    if (sf && !["same-origin", "none"].includes(sf)) throw new HttpError(403, "Origen no permitido", "forbidden");
    if (!o) return;
    const host = req.headers.host;
    if (!host || (o !== "http://" + host && o !== "https://" + host)) throw new HttpError(403, "Origen no permitido", "forbidden");
  }
  const qInt = (v, min, max, def) => { if (v === null || v === "") return def; const n = Number(v); return S.V.int(min, max)(n); };
  const qDate = (v) => { if (!v) return undefined; if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v))) throw S.bad("Fecha inválida (AAAA-MM-DD)"); return v; };
  const qText = (v, max) => { if (!v) return undefined; if (v.length > max) throw S.bad("Texto de búsqueda demasiado largo"); return v; };

  async function route(req, res, url) {
    const m = req.method, p = url.pathname, q = url.searchParams;
    const ip = clientIp(req);
    const body = await readBody(req, res);
    const token = cookies(req)[cookieName];
    const login = (s) => { setCookie(res, s.token, Math.floor(sessionMs / 1000)); };

    if (m === "GET" && p === "/api/health") return send(res, 200, { ok: true });
    if (m === "POST" && p === "/api/auth/register") {
      if (!svc.limiter.hit("reg:" + ip, opts.registerLimit || 10, 3600e3)) throw new HttpError(429, "Demasiados registros desde esta red. Intenta más tarde", "rate_limited");
      const r = await svc.register(body);
      login(svc.startSession(r.userId));
      return send(res, 201, svc.getMe(r.userId));
    }
    if (m === "POST" && p === "/api/auth/login") { const s = await svc.login(body, ip); login(s); return send(res, 200, svc.getMe(s.userId)); }
    if (m === "GET" && p === "/api/session") { const a = svc.authenticate(token); return send(res, 200, { me: a ? svc.getMe(a.userId) : null, registration: opts.registration || "open" }); }
    if (m === "POST" && p === "/api/auth/logout") { svc.logout(token); setCookie(res, "", 0); return send(res, 200, { ok: true }); }

    const a = svc.authenticate(token);                          // todo lo demás exige sesión; el usuario sale SOLO de la sesión
    if (!a) throw new HttpError(401, "Inicia sesión para continuar", "unauthorized");
    const uid = a.userId;

    if (m === "GET" && p === "/api/me") return send(res, 200, svc.getMe(uid));
    if (m === "PATCH" && p === "/api/me") return send(res, 200, svc.updateProfile(uid, body));
    if (m === "POST" && p === "/api/me/password") { const s = await svc.changePassword(uid, body); login(s); return send(res, 200, { ok: true }); }
    if (m === "DELETE" && p === "/api/me") { await svc.deleteAccount(uid, body); setCookie(res, "", 0); return send(res, 200, { ok: true }); }
    if (m === "GET" && p === "/api/me/export") { res.setHeader("Content-Disposition", "attachment; filename=\"linkguard-mis-datos.json\""); return send(res, 200, svc.exportData(uid)); }
    if (m === "GET" && p === "/api/me/settings") return send(res, 200, svc.getSettings(uid));
    if (m === "PATCH" && p === "/api/me/settings") return send(res, 200, svc.updateSettings(uid, body));
    if (m === "GET" && p === "/api/me/stats") return send(res, 200, svc.myStats(uid));
    if (m === "GET" && p === "/api/capabilities") return send(res, 200, svc.capabilities());

    if (m === "POST" && p === "/api/analyze") return send(res, 200, await svc.analyze(uid, body));

    if (m === "GET" && p === "/api/history") {
      const level = q.get("level") || undefined, mode = q.get("mode") || undefined;
      if (level && !LEVELS.includes(level)) throw S.bad("Nivel inválido");
      if (mode && !["pasivo", "activo"].includes(mode)) throw S.bad("Modo inválido");
      const to = qDate(q.get("to"));
      return send(res, 200, svc.history(uid, { level, mode, search: qText(q.get("q"), 200), from: qDate(q.get("from")), to: to ? new Date(Date.parse(to) + 864e5).toISOString().slice(0, 10) : undefined,
        limit: qInt(q.get("limit"), 1, 100, 20), offset: qInt(q.get("offset"), 0, 100000, 0) }));
    }
    if (m === "DELETE" && p === "/api/history") return send(res, 200, svc.clearHistory(uid, body));
    const hm = /^\/api\/history\/([A-Za-z0-9_-]{8,40})$/.exec(p);
    if (hm && m === "GET") return send(res, 200, svc.getAnalysis(uid, hm[1]));
    if (hm && m === "DELETE") return send(res, 200, svc.deleteAnalysis(uid, hm[1]));

    if (p.startsWith("/api/admin/")) {
      if (m === "GET" && p === "/api/admin/stats") return send(res, 200, svc.adminStats(uid));
      if (m === "GET" && p === "/api/admin/system") return send(res, 200, await svc.adminSystem(uid));
      if (m === "GET" && p === "/api/admin/audit") return send(res, 200, svc.adminAudit(uid));
      if (m === "GET" && p === "/api/admin/users") {
        const role = q.get("role") || undefined, status = q.get("status") || undefined, email = q.get("email") ? S.V.email(q.get("email")) : undefined;
        if (role && !["user", "admin"].includes(role)) throw S.bad("Rol inválido");
        if (status && !["active", "disabled"].includes(status)) throw S.bad("Estado inválido");
        return send(res, 200, svc.adminUsers(uid, { role, status, email, limit: qInt(q.get("limit"), 1, 100, 50), offset: qInt(q.get("offset"), 0, 1e6, 0) }));
      }
      const um = /^\/api\/admin\/users\/(\d{1,10})$/.exec(p);
      if (um && m === "PATCH") return send(res, 200, svc.adminUpdateUser(uid, Number(um[1]), body));
    }
    throw new HttpError(404, "No encontrado", "not_found");
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Cache-Control", "no-store"); res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY"); res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin"); res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
    if (secure) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    try {
      if (String(req.url).length > 8192) throw new HttpError(414, "Dirección demasiado larga", "too_long");
      const url = new URL(req.url, "http://localhost");
      if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }   // sin CORS: la API solo se usa desde el mismo origen
      if ((req.method === "GET" || req.method === "HEAD") && !url.pathname.startsWith("/api/")) {
        if (serveStatic(req, res, url.pathname)) return;
        throw new HttpError(404, "No encontrado", "not_found");
      }
      checkOrigin(req);
      await route(req, res, url);
    } catch (e) {
      if (e instanceof HttpError) {
        if (e.status === 429 && e.extra && e.extra.retryAfter) res.setHeader("Retry-After", String(e.extra.retryAfter));
        if (!res.headersSent) send(res, e.status, { error: { code: e.code, message: e.message, ...(e.extra && e.extra.reason ? { reason: e.extra.reason } : {}) } });
      } else { console.error("Error interno:", e && e.message); if (!res.headersSent) send(res, 500, { error: { code: "server_error", message: "Error interno" } }); }
    }
  });
  server.requestTimeout = 60e3; server.headersTimeout = 15e3; server.keepAliveTimeout = 5e3;
  server.services = svc;
  return server;
}
module.exports = { createApp };
