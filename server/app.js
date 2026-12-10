"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const S = require("./security.js");
const { createServices } = require("./services.js");
const { HttpError } = S;

const COOKIE = "jn_session", MAX_BODY = 16 * 1024;
const PUBLIC = path.join(__dirname, "..", "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".webmanifest": "application/manifest+json", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".wav": "audio/wav" };
// CSP de la interfaz: sin scripts ni estilos en línea; solo fuentes de Google como origen externo.
const PAGE_CSP = "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; style-src-attr 'unsafe-inline'; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; media-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
function serveStatic(req, res, pathname) {
  const rel = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
  const file = path.resolve(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return false;   // bloquea ../
  const data = fs.readFileSync(file), ext = path.extname(file);
  res.setHeader("Content-Security-Policy", PAGE_CSP);
  res.setHeader("Cache-Control", ext === ".html" || rel === "sw.js" ? "no-cache" : "public, max-age=300");
  res.writeHead(200, { "Content-Type": TYPES[ext] || "application/octet-stream", "Content-Length": data.length });
  if (req.method === "HEAD") res.end(); else res.end(data);
  return true;
}
function createApp(db, opts = {}) {
  const svc = opts.services || createServices(db, opts);
  const allowed = new Set(opts.allowedOrigins || []);
  const secure = opts.secureCookies !== false;       // Secure por defecto; desactivar solo en desarrollo local
  const sessionMs = opts.sessionTtlMs || 7 * 864e5;
  // Detrás del proxy de un hosting (Render, etc.), la IP real viene en X-Forwarded-For. Solo se usa si se activa trustProxy.
  const clientIp = (req) => { if (opts.trustProxy) { const f = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim(); if (f) return f.slice(0, 64); } return req.socket.remoteAddress; };

  const cookies = (req) => Object.fromEntries(String(req.headers.cookie || "").split(";").map((c) => c.trim().split(/=(.*)/s).slice(0, 2)).filter((p) => p[0]));
  const setCookie = (res, token, maxAgeSec) => res.setHeader("Set-Cookie", COOKIE + "=" + token + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" + maxAgeSec + (secure ? "; Secure" : ""));
  function send(res, status, body) {
    const data = JSON.stringify(body);
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(data) });
    res.end(data);
  }
  function readBody(req, res) {
    return new Promise((resolve, reject) => {
      if (!["POST", "PATCH", "PUT"].includes(req.method)) return resolve(undefined);
      const ct = String(req.headers["content-type"] || "");
      let size = 0; const chunks = [];
      req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { res.setHeader("Connection", "close"); res.once("finish", () => req.destroy()); reject(new HttpError(413, "Cuerpo demasiado grande", "too_large")); } else chunks.push(c); });
      req.on("end", () => {
        if (!chunks.length) return resolve(undefined);
        if (!ct.startsWith("application/json")) return reject(new HttpError(415, "Se requiere application/json", "unsupported"));
        try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch (_) { reject(new HttpError(400, "JSON inválido", "validation")); }
      });
      req.on("error", reject);
    });
  }
  function checkOrigin(req) {   // defensa CSRF adicional a SameSite=Strict
    const o = req.headers.origin;
    if (!o || ["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
    const sameHost = req.headers.host && (o === "http://" + req.headers.host || o === "https://" + req.headers.host);
    if (!sameHost && !allowed.has(o)) throw new HttpError(403, "Origen no permitido", "forbidden");
  }

  async function route(req, res, url) {
    const m = req.method, p = url.pathname, q = url.searchParams;
    const ip = clientIp(req);
    const body = await readBody(req, res);
    const token = cookies(req)[COOKIE];
    const authed = () => { const a = svc.authenticate(token); if (!a) throw new HttpError(401, "Inicia sesión", "unauthorized"); return a.userId; };

    if (m === "GET" && p === "/api/health") return send(res, 200, { ok: true });
    if (m === "POST" && p === "/api/auth/register") {
      if (!svc.limiter.hit("reg:" + ip, opts.registerLimit || 20, 3600e3)) throw new HttpError(429, "Demasiados registros", "rate_limited");
      await svc.register(body);
      const s = await svc.login({ email: body.email, password: body.password }, ip);
      setCookie(res, s.token, Math.floor(sessionMs / 1000));
      return send(res, 201, svc.getMe(s.userId));
    }
    if (m === "POST" && p === "/api/auth/login") {
      const s = await svc.login(body, ip);
      setCookie(res, s.token, Math.floor(sessionMs / 1000));
      return send(res, 200, svc.getMe(s.userId));
    }
    // Consulta de sesión sin error: 200 con o sin sesión (evita un 401 esperado al abrir la aplicación).
    if (m === "GET" && p === "/api/session") { const a = svc.authenticate(token); return send(res, 200, { me: a ? svc.getMe(a.userId) : null }); }
    if (m === "POST" && p === "/api/auth/logout") { svc.logout(token); setCookie(res, "", 0); return send(res, 200, { ok: true }); }

    const uid = authed();                                    // todo lo demás exige sesión; el usuario sale SOLO de la sesión
    if (m === "GET" && p === "/api/me") return send(res, 200, svc.getMe(uid));
    if (m === "PATCH" && p === "/api/me/profile") return send(res, 200, svc.updateProfile(uid, body));
    if (m === "GET" && p === "/api/me/history") {
      const mod = q.get("modality"), lim = q.get("limit");
      const modality = mod ? S.V.modality(mod) : undefined, limit = lim ? S.V.int(1, 100)(Number(lim)) : 20;
      return send(res, 200, svc.getHistory(uid, { modality, limit }));
    }
    if (m === "GET" && p === "/api/modalities") return send(res, 200, { modalities: svc.modalities() });
    if (m === "GET" && p === "/api/me/stats") return send(res, 200, svc.stats(uid, S.V.modality(q.get("modality") || "")));
    if (m === "GET" && p === "/api/seasons") return send(res, 200, svc.seasons(uid, S.V.modality(q.get("modality") || "")));
    if (m === "GET" && p === "/api/leaderboard") return send(res, 200, svc.leaderboard(uid, { modality: S.V.modality(q.get("modality") || ""), season: q.get("season") || undefined }));
    if (m === "GET" && p === "/api/rounds/current") return send(res, 200, { round: svc.currentRound(uid, S.V.modality(q.get("modality") || "")) });
    if (m === "POST" && p === "/api/rounds") {
      const d = S.strict(body, { modality: S.V.modality, lessonId: (v) => { if (typeof v !== "string" || v.length > 40) throw S.bad("Lección inválida"); return v; },
        review: (v) => { if (typeof v !== "boolean") throw S.bad("review debe ser verdadero o falso"); return v; } });
      if (!d.modality) throw S.bad("Falta la modalidad");
      return send(res, 201, svc.startRound(uid, d.modality, { lessonId: d.lessonId, review: d.review }));
    }
    // Curso «Aprender Jiak Noki»
    if (m === "GET" && p === "/api/course") return send(res, 200, svc.getCourse(uid));
    const lm = /^\/api\/course\/lessons\/([a-z0-9-]{2,40})(\/study)?$/.exec(p);
    if (lm && m === "GET" && !lm[2]) return send(res, 200, svc.getLesson(uid, lm[1]));
    if (lm && m === "POST" && lm[2]) return send(res, 200, svc.studyLesson(uid, lm[1]));
    if (m === "GET" && p === "/api/learning") return send(res, 200, svc.learning(uid));
    // Diccionario
    if (m === "GET" && p === "/api/dictionary") return send(res, 200, svc.dictionary(uid));
    if (m === "GET" && p === "/api/dictionary/study") {
      const lim = q.get("limit"), set = q.get("set") || undefined, category = q.get("category") || undefined;
      if (set && set.length > 20 || category && category.length > 20) throw S.bad("Parámetro inválido");
      return send(res, 200, svc.studyQueue(uid, { set, category, limit: lim ? S.V.int(1, 100)(Number(lim)) : 20 }));
    }
    const dm = /^\/api\/dictionary\/entries\/([^/]{1,60})(\/grade)?$/.exec(p);
    if (dm && m === "GET" && !dm[2]) return send(res, 200, svc.dictEntry(uid, decodeURIComponent(dm[1])));
    if (dm && m === "PATCH" && !dm[2]) return send(res, 200, svc.dictUpdate(uid, decodeURIComponent(dm[1]), body));
    if (dm && m === "POST" && dm[2]) return send(res, 200, svc.dictGrade(uid, decodeURIComponent(dm[1]), body));
    if (m === "GET" && p === "/api/glossary") return send(res, 200, svc.glossary(uid));
    // Revisión lingüística (solo usuarios con rol reviewer o admin)
    if (m === "GET" && p === "/api/review/entries") return send(res, 200, svc.reviewList(uid, { status: q.get("status") || undefined }));
    const rv = /^\/api\/review\/entries\/([^/]{1,60})$/.exec(p);
    if (rv && m === "POST") return send(res, 200, svc.reviewEntry(uid, decodeURIComponent(rv[1]), body));
    const rm = /^\/api\/rounds\/([A-Za-z0-9-]{8,64})\/(answer|complete)$/.exec(p);
    if (m === "POST" && rm) return send(res, 200, rm[2] === "answer" ? svc.answer(uid, rm[1], body) : svc.complete(uid, rm[1]));
    throw new HttpError(404, "No encontrado", "not_found");
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Cache-Control", "no-store"); res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY"); res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    try {
      const url = new URL(req.url, "http://localhost");
      const o = req.headers.origin;
      if (o && allowed.has(o)) { res.setHeader("Access-Control-Allow-Origin", o); res.setHeader("Access-Control-Allow-Credentials", "true"); res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type"); res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,OPTIONS"); }
      if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
      if ((req.method === "GET" || req.method === "HEAD") && !url.pathname.startsWith("/api/") && opts.serveStatic !== false) {
        if (serveStatic(req, res, url.pathname)) return;
        throw new HttpError(404, "No encontrado", "not_found");
      }
      checkOrigin(req);
      await route(req, res, url);
    } catch (e) {
      if (e instanceof HttpError) { if (!res.headersSent) send(res, e.status, { error: { code: e.code, message: e.message } }); }
      else { console.error("Error interno:", e && e.message); if (!res.headersSent) send(res, 500, { error: { code: "server_error", message: "Error interno" } }); }
    }
  });
  server.services = svc;
  return server;
}
module.exports = { createApp };
