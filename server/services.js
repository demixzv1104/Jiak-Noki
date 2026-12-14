"use strict";
const crypto = require("crypto");
const { tx } = require("./db.js");
const S = require("./security.js");
const { evaluate, textReport } = require("../engine/evaluate.js");
const { UrlError } = require("../engine/url.js");
const { HttpError } = S;

const LEVELS = ["bajo", "moderado", "elevado", "alto", "critico"];
const isUnique = (e) => /UNIQUE/i.test(String(e && e.message));
const newId = () => crypto.randomBytes(12).toString("base64url");

/* Redacción de datos potencialmente sensibles antes de guardar un informe en el historial:
   parámetros (?…) y fragmentos (#…) pueden contener tokens, correos o códigos. */
function redactReport(report, secrets) {
  const subs = [...new Set(secrets.filter((s) => s && s.length >= 3))].sort((a, b) => b.length - a.length);
  const URL_Q = /(https?:\/\/[^\s?#"'<>]*)[?#][^\s"'<>]*/gi;
  const fix = (s) => { for (const x of subs) s = s.split(x).join("[omitido]"); return s.replace(URL_Q, "$1?[omitido]"); };
  const walk = (v) => typeof v === "string" ? fix(v) : Array.isArray(v) ? v.map(walk) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v;
  return walk(report);
}

function createServices(db, opts = {}) {
  const now = opts.now || (() => new Date());
  const iso = () => now().toISOString();
  const sessionMs = opts.sessionTtlMs || 7 * 864e5;
  const limiter = opts.limiter || new S.RateLimiter(() => now().getTime());
  const net = opts.netcheck || null;                 // cliente del servicio de red aislado (o null si no está configurado)
  const registration = opts.registration || "open"; // open | closed
  const L = { passive: opts.passiveLimit || 60, active: opts.activeLimit || 10, activeDay: opts.activeDayLimit || 100 };
  const audit = (actor, action, target, detail) => db.prepare("INSERT INTO audit_log(actor_id,action,target_user_id,detail,created_at) VALUES(?,?,?,?,?)").run(actor || null, action, target || null, detail || null, iso());

  /* ===================== Cuentas ===================== */
  async function register(input) {
    if (registration !== "open") throw new HttpError(403, "El registro de cuentas está cerrado en este servidor", "forbidden");
    const d = S.strict(input, { email: S.V.email, password: S.V.password, displayName: S.V.displayName });
    if (!d.email || !d.password || !d.displayName) throw S.bad("Faltan datos");
    const local = d.email.split("@")[0];
    if (local.length >= 4 && d.password.toLowerCase().includes(local)) throw S.bad("La contraseña no debe contener tu correo");
    return createUser(d.email, d.password, d.displayName, "user");
  }
  async function createUser(email, password, displayName, role) {
    const hash = await S.hashPassword(password), at = iso();
    try {
      return tx(db, () => {
        const id = Number(db.prepare("INSERT INTO users(email,password_hash,display_name,role,created_at) VALUES(?,?,?,?,?)").run(email, hash, displayName, role, at).lastInsertRowid);
        db.prepare("INSERT INTO settings(user_id,updated_at) VALUES(?,?)").run(id, at);
        return { userId: id };
      });
    } catch (e) { if (isUnique(e)) throw new HttpError(409, "No se pudo crear la cuenta con ese correo", "conflict"); throw e; }
  }
  async function login(input, ip) {
    const d = S.strict(input, { email: S.V.email, password: S.V.loginPassword });
    if (!d.email || !d.password) throw S.bad("Credenciales inválidas");
    const key = "login:" + (ip || "?") + ":" + d.email, keyMail = "loginmail:" + d.email;
    if (limiter.blocked(key, 5) || limiter.blocked(keyMail, 20)) throw new HttpError(429, "Demasiados intentos. Intenta de nuevo en unos minutos", "rate_limited");
    const u = db.prepare("SELECT id, password_hash, status FROM users WHERE email=?").get(d.email);
    const ok = await S.verifyPassword(d.password, u ? u.password_hash : await S.dummyHash());
    if (!u || !ok || u.status !== "active") { limiter.hit(key, 5, 15 * 60e3); limiter.hit(keyMail, 20, 60 * 60e3); throw new HttpError(401, "Correo o contraseña incorrectos", "unauthorized"); }
    limiter.clear(key);
    return startSession(u.id);
  }
  function startSession(userId) {
    const token = S.newToken(), at = now(), exp = new Date(at.getTime() + sessionMs).toISOString();
    db.prepare("INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)").run(S.hashToken(token), userId, at.toISOString(), exp);
    db.prepare("UPDATE users SET last_login_at=? WHERE id=?").run(at.toISOString(), userId);
    db.prepare("DELETE FROM sessions WHERE user_id=? AND (expires_at<=? OR revoked_at IS NOT NULL)").run(userId, at.toISOString());
    return { token, expiresAt: exp, userId };
  }
  const logout = (token) => { if (token) db.prepare("UPDATE sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL").run(iso(), S.hashToken(token)); };
  function authenticate(token) {
    if (!token || typeof token !== "string" || token.length > 100) return null;
    return db.prepare(`SELECT u.id AS userId, u.role FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND u.status='active'`).get(S.hashToken(token), iso()) || null;
  }
  function getMe(userId) {
    const u = db.prepare("SELECT email, display_name AS displayName, role, created_at AS createdAt, last_login_at AS lastLoginAt FROM users WHERE id=?").get(userId);
    return { ...u, settings: getSettings(userId) };
  }
  function updateProfile(userId, input) {
    const d = S.strict(input, { displayName: S.V.displayName });
    if (!d.displayName) throw S.bad("Nada que actualizar");
    db.prepare("UPDATE users SET display_name=? WHERE id=?").run(d.displayName, userId);
    return getMe(userId);
  }
  async function changePassword(userId, input) {
    const d = S.strict(input, { currentPassword: S.V.loginPassword, newPassword: S.V.password });
    if (!d.currentPassword || !d.newPassword) throw S.bad("Faltan datos");
    const key = "pw:" + userId;
    if (limiter.blocked(key, 5)) throw new HttpError(429, "Demasiados intentos. Intenta más tarde", "rate_limited");
    const u = db.prepare("SELECT email, password_hash FROM users WHERE id=?").get(userId);
    if (!(await S.verifyPassword(d.currentPassword, u.password_hash))) { limiter.hit(key, 5, 15 * 60e3); throw new HttpError(403, "La contraseña actual no es correcta", "forbidden"); }
    if (d.newPassword === d.currentPassword) throw S.bad("La nueva contraseña debe ser distinta");
    const hash = await S.hashPassword(d.newPassword);
    db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(hash, userId);
    db.prepare("UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").run(iso(), userId);   // cierra todas las sesiones
    audit(userId, "cambio_contrasena", userId);
    return startSession(userId);
  }
  async function deleteAccount(userId, input) {
    const d = S.strict(input, { password: S.V.loginPassword, confirm: S.V.bool });
    if (d.confirm !== true || !d.password) throw S.bad("Confirma la eliminación con tu contraseña");
    const u = db.prepare("SELECT password_hash, role FROM users WHERE id=?").get(userId);
    if (!(await S.verifyPassword(d.password, u.password_hash))) throw new HttpError(403, "La contraseña no es correcta", "forbidden");
    if (u.role === "admin" && activeAdmins() <= 1) throw new HttpError(409, "Eres el único administrador activo. Asigna otro administrador antes de eliminar tu cuenta", "last_admin");
    tx(db, () => { audit(null, "cuenta_eliminada", null, "usuario #" + userId); db.prepare("DELETE FROM users WHERE id=?").run(userId); });
    return { ok: true };
  }
  function exportData(userId) {
    return { exportedAt: iso(), account: getMe(userId),
      analyses: db.prepare("SELECT id, created_at AS createdAt, report_json FROM analyses WHERE user_id=? ORDER BY created_at DESC").all(userId).map((r) => ({ id: r.id, createdAt: r.createdAt, report: JSON.parse(r.report_json) })) };
  }

  /* ===================== Configuración ===================== */
  function getSettings(userId) {
    const s = db.prepare("SELECT save_history, strip_query, retention_days FROM settings WHERE user_id=?").get(userId);
    return { saveHistory: !!s.save_history, stripQuery: !!s.strip_query, retentionDays: s.retention_days };
  }
  function updateSettings(userId, input) {
    const d = S.strict(input, { saveHistory: S.V.bool, stripQuery: S.V.bool, retentionDays: S.V.oneOf([7, 30, 90, 365], "Retención no permitida") });
    if (!Object.keys(d).length) throw S.bad("Nada que actualizar");
    const c = getSettings(userId), n = { ...c, ...d };
    db.prepare("UPDATE settings SET save_history=?, strip_query=?, retention_days=?, updated_at=? WHERE user_id=?").run(n.saveHistory ? 1 : 0, n.stripQuery ? 1 : 0, n.retentionDays, iso(), userId);
    purgeOld(userId);
    return getSettings(userId);
  }

  /* ===================== Análisis ===================== */
  function capabilities() {
    const st = net ? net.capabilities() : null;
    return {
      passive: true,
      active: !!(st && st.available),
      activeReason: !net ? "El servicio de análisis activo no está configurado en este servidor" : st && st.available ? null : st && st.reason || "Servicio de red no disponible",
      sources: st ? st.sources : { safebrowsing: false, virustotal: false, urlhaus: false, phishtank: false },
      limits: { passivePerMinute: L.passive, activePerMinute: L.active, activePerDay: L.activeDay }
    };
  }
  async function analyze(userId, input) {
    const d = S.strict(input, { url: S.V.url, active: S.V.bool, confirm: S.V.bool });
    if (!d.url) throw S.bad("Escribe una URL");
    if (!limiter.hit("an:" + userId, L.passive, 60e3)) throw new HttpError(429, "Has hecho muchos análisis seguidos. Espera un minuto", "rate_limited", { retryAfter: limiter.retryAfter("an:" + userId) });
    let base;
    try { base = evaluate(d.url, { now: now() }); } catch (e) { if (e instanceof UrlError) throw new HttpError(400, e.message, "invalid_url", { reason: e.code }); throw e; }
    let active = null, intel = null;
    if (d.active) {
      // El análisis activo consulta la red y servicios externos: requiere confirmación explícita en cada solicitud.
      if (d.confirm !== true) throw new HttpError(409, "El análisis activo requiere tu confirmación", "confirmation_required");
      if (!limiter.hit("act:" + userId, L.active, 60e3) || !limiter.hit("actd:" + userId, L.activeDay, 864e5))
        throw new HttpError(429, "Alcanzaste el límite de análisis activos. Intenta más tarde", "rate_limited", { retryAfter: limiter.retryAfter("act:" + userId) });
      if (!net) { active = { error: "El servicio de análisis activo no está configurado en este servidor" }; intel = notAvailable("Servicio de red no configurado"); }
      else {
        try { const r = await net.check(base.url.normalized); active = r.active; intel = r.intel; }
        catch (e) { active = { error: "El servicio de análisis activo no respondió (" + (e.code || e.message) + ")" }; intel = notAvailable("Servicio de red no disponible"); }
      }
    }
    const report = d.active ? evaluate(d.url, { now: now(), active, intel }) : base;
    report.mode = d.active ? "activo" : "pasivo";
    return { report, text: textReport(report), ...store(userId, report, d.url) };
  }
  const notAvailable = (why) => ({ safebrowsing: { status: "error", error: why }, virustotal: { status: "error", error: why }, urlhaus: { status: "error", error: why }, phishtank: { status: "error", error: why } });

  function store(userId, report, rawInput) {
    const day = report.analyzedAt.slice(0, 10);
    db.prepare("INSERT INTO daily_stats(day,level,mode,n) VALUES(?,?,?,1) ON CONFLICT(day,level,mode) DO UPDATE SET n=n+1").run(day, report.level, report.mode);
    const s = getSettings(userId);
    if (!s.saveHistory) return { saved: false, id: null };
    let saved = report;
    if (s.stripQuery) {
      const u = new URL(report.url.normalized);
      const secrets = [u.search.slice(1), u.hash.slice(1)];
      for (const x of [...secrets]) { try { secrets.push(decodeURIComponent(x)); } catch (_) {} }
      const i = rawInput.search(/[?#]/); if (i >= 0) secrets.push(rawInput.slice(i + 1));
      saved = redactReport(report, secrets);
      saved.url.input = saved.url.normalized = u.origin + u.pathname + (u.search || u.hash ? "?[omitido]" : "");
      saved.redacted = true;
    }
    const id = newId();
    db.prepare("INSERT INTO analyses(id,user_id,created_at,url_display,host,registrable,score,level,mode,coverage_done,coverage_total,report_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, userId, report.analyzedAt, saved.url.normalized.slice(0, 2100), report.url.host, report.url.registrable || null, report.score, report.level, report.mode, report.coverage.done, report.coverage.total, JSON.stringify(saved));
    purgeOld(userId);
    return { saved: true, id };
  }
  function purgeOld(userId) {
    const s = getSettings(userId), cut = new Date(now().getTime() - s.retentionDays * 864e5).toISOString();
    db.prepare("DELETE FROM analyses WHERE user_id=? AND created_at<?").run(userId, cut);
  }
  function purgeAll() {
    db.prepare("DELETE FROM analyses WHERE created_at < (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', ?, '-' || s.retention_days || ' days') FROM settings s WHERE s.user_id=analyses.user_id)").run(iso());
    db.prepare("DELETE FROM sessions WHERE expires_at<=? OR revoked_at IS NOT NULL").run(iso());
  }

  /* ===================== Historial ===================== */
  function history(userId, q) {
    const where = ["user_id=?"], args = [userId];
    if (q.level) { where.push("level=?"); args.push(q.level); }
    if (q.mode) { where.push("mode=?"); args.push(q.mode); }
    if (q.search) { where.push("(host LIKE ? ESCAPE '\\' OR url_display LIKE ? ESCAPE '\\')"); const s = "%" + q.search.replace(/[\\%_]/g, (c) => "\\" + c) + "%"; args.push(s, s); }
    if (q.from) { where.push("created_at>=?"); args.push(q.from); }
    if (q.to) { where.push("created_at<?"); args.push(q.to); }
    const W = where.join(" AND ");
    const total = db.prepare("SELECT COUNT(*) AS n FROM analyses WHERE " + W).get(...args).n;
    const items = db.prepare("SELECT id, created_at AS createdAt, url_display AS url, host, registrable, score, level, mode, coverage_done AS done, coverage_total AS total FROM analyses WHERE " + W + " ORDER BY created_at DESC, id LIMIT ? OFFSET ?").all(...args, q.limit, q.offset);
    return { total, items };
  }
  function getAnalysis(userId, id) {
    const r = db.prepare("SELECT report_json FROM analyses WHERE id=? AND user_id=?").get(id, userId);   // el dueño se toma de la sesión: no hay acceso cruzado
    if (!r) throw new HttpError(404, "Análisis no encontrado", "not_found");
    const report = JSON.parse(r.report_json);
    return { id, report, text: textReport(report) };
  }
  function deleteAnalysis(userId, id) {
    const n = db.prepare("DELETE FROM analyses WHERE id=? AND user_id=?").run(id, userId).changes;
    if (!n) throw new HttpError(404, "Análisis no encontrado", "not_found");
    return { deleted: 1 };
  }
  function clearHistory(userId, input) {
    const d = S.strict(input, { confirm: S.V.bool });
    if (d.confirm !== true) throw S.bad("Confirma que quieres borrar todo tu historial");
    const n = db.prepare("DELETE FROM analyses WHERE user_id=?").run(userId).changes;
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    return { deleted: n };
  }
  function myStats(userId) {
    const byLevel = Object.fromEntries(LEVELS.map((l) => [l, 0]));
    for (const r of db.prepare("SELECT level, COUNT(*) AS n FROM analyses WHERE user_id=? GROUP BY level").all(userId)) byLevel[r.level] = r.n;
    const byMode = { pasivo: 0, activo: 0 };
    for (const r of db.prepare("SELECT mode, COUNT(*) AS n FROM analyses WHERE user_id=? GROUP BY mode").all(userId)) byMode[r.mode] = r.n;
    const since = new Date(now().getTime() - 29 * 864e5).toISOString().slice(0, 10);
    const daily = db.prepare("SELECT substr(created_at,1,10) AS day, COUNT(*) AS n, SUM(level IN ('alto','critico')) AS risky FROM analyses WHERE user_id=? AND created_at>=? GROUP BY day ORDER BY day").all(userId, since);
    const topRisky = db.prepare("SELECT registrable AS domain, COUNT(*) AS n, MAX(score) AS maxScore FROM analyses WHERE user_id=? AND level IN ('alto','critico') AND registrable IS NOT NULL GROUP BY registrable ORDER BY n DESC, maxScore DESC LIMIT 5").all(userId);
    const avg = db.prepare("SELECT ROUND(AVG(score),1) AS a FROM analyses WHERE user_id=?").get(userId).a;
    return { total: Object.values(byLevel).reduce((a, b) => a + b, 0), averageScore: avg, byLevel, byMode, daily: fillDays(daily, since), topRisky, settings: getSettings(userId) };
  }
  function fillDays(rows, since) {
    const m = new Map(rows.map((r) => [r.day, r])), out = [];
    for (let t = new Date(since + "T00:00:00Z").getTime(), end = now().getTime(); t <= end; t += 864e5) {
      const day = new Date(t).toISOString().slice(0, 10), r = m.get(day);
      out.push({ day, n: r ? r.n : 0, risky: r ? r.risky || 0 : 0 });
    }
    return out;
  }

  /* ===================== Administración (datos agregados; sin URL ni historiales) ===================== */
  const activeAdmins = () => db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin' AND status='active'").get().n;
  function requireAdmin(userId) {
    const u = db.prepare("SELECT role, status FROM users WHERE id=?").get(userId);
    if (!u || u.role !== "admin" || u.status !== "active") throw new HttpError(403, "Solo administración", "forbidden");
  }
  function adminStats(userId) {
    requireAdmin(userId);
    const since = new Date(now().getTime() - 29 * 864e5).toISOString().slice(0, 10);
    const u = db.prepare(`SELECT COUNT(*) AS total, SUM(status='active') AS active, SUM(status='disabled') AS disabled, SUM(role='admin') AS admins,
      SUM(created_at>=?) AS new30, SUM(last_login_at>=?) AS active30 FROM users`).get(since, since);
    const rows = db.prepare("SELECT day, level, mode, n FROM daily_stats WHERE day>=? ORDER BY day").all(since);
    const all = db.prepare("SELECT level, mode, SUM(n) AS n FROM daily_stats GROUP BY level, mode").all();
    const byLevel = Object.fromEntries(LEVELS.map((l) => [l, 0])), byMode = { pasivo: 0, activo: 0 };
    for (const r of all) { byLevel[r.level] += r.n; byMode[r.mode] += r.n; }
    const dm = new Map();
    for (const r of rows) { const e = dm.get(r.day) || { day: r.day, n: 0, risky: 0 }; e.n += r.n; if (r.level === "alto" || r.level === "critico") e.risky += r.n; dm.set(r.day, e); }
    return {
      users: { total: u.total || 0, active: u.active || 0, disabled: u.disabled || 0, admins: u.admins || 0, new30: u.new30 || 0, active30: u.active30 || 0 },
      analyses: { total: Object.values(byLevel).reduce((a, b) => a + b, 0), byLevel, byMode, daily: fillDays([...dm.values()], since) },
      privacyNote: "Estas cifras son agregadas y anónimas: no incluyen URL, historiales ni a qué usuario pertenece cada análisis."
    };
  }
  function adminUsers(userId, q) {
    requireAdmin(userId);
    const where = [], args = [];
    if (q.email) { where.push("email=?"); args.push(q.email); }   // búsqueda exacta: no permite explorar correos
    if (q.role) { where.push("role=?"); args.push(q.role); }
    if (q.status) { where.push("status=?"); args.push(q.status); }
    const W = where.length ? " WHERE " + where.join(" AND ") : "";
    const total = db.prepare("SELECT COUNT(*) AS n FROM users" + W).get(...args).n;
    const items = db.prepare("SELECT id, email, display_name AS displayName, role, status, created_at AS createdAt, last_login_at AS lastLoginAt, (SELECT COUNT(*) FROM analyses a WHERE a.user_id=users.id) AS analyses FROM users" + W + " ORDER BY id LIMIT ? OFFSET ?")
      .all(...args, q.limit, q.offset).map((r) => ({ ...r, email: S.maskEmail(r.email), self: r.id === userId }));
    return { total, items };
  }
  function adminUpdateUser(userId, targetId, input) {
    requireAdmin(userId);
    const d = S.strict(input, { role: S.V.oneOf(["user", "admin"], "Rol no permitido"), status: S.V.oneOf(["active", "disabled"], "Estado no permitido") });
    if (!d.role && !d.status) throw S.bad("Nada que actualizar");
    if (targetId === userId) throw new HttpError(409, "No puedes cambiar tu propio rol o estado (evita quedarte sin acceso)", "self_change");
    return tx(db, () => {
      const t = db.prepare("SELECT id, role, status FROM users WHERE id=?").get(targetId);
      if (!t) throw new HttpError(404, "Usuario no encontrado", "not_found");
      const n = { role: d.role || t.role, status: d.status || t.status };
      if (t.role === "admin" && t.status === "active" && (n.role !== "admin" || n.status !== "active") && activeAdmins() <= 1) throw new HttpError(409, "Debe quedar al menos un administrador activo", "last_admin");
      db.prepare("UPDATE users SET role=?, status=? WHERE id=?").run(n.role, n.status, targetId);
      if (n.status === "disabled") db.prepare("UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").run(iso(), targetId);
      if (n.role !== t.role) audit(userId, "cambio_rol", targetId, t.role + " → " + n.role);
      if (n.status !== t.status) audit(userId, "cambio_estado", targetId, t.status + " → " + n.status);
      return { id: targetId, role: n.role, status: n.status };
    });
  }
  function adminAudit(userId) {
    requireAdmin(userId);
    return { items: db.prepare("SELECT a.id, a.action, a.target_user_id AS targetId, a.detail, a.created_at AS createdAt, u.display_name AS actor FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 100").all() };
  }
  async function adminSystem(userId) {
    requireAdmin(userId);
    let netStatus = null;
    if (net) { try { netStatus = await net.health(); } catch (e) { netStatus = { ok: false, error: e.code || e.message }; } }
    return { version: opts.version || "1.0.0", node: process.version, uptimeSec: Math.round(process.uptime()), registration, capabilities: capabilities(), netcheck: net ? netStatus : { ok: false, error: "No configurado" } };
  }
  // Solo CLI: asigna rol sin pasar por la API (para crear el primer administrador).
  async function cliCreateAdmin(email, password, name) {
    const e = S.V.email(email); S.V.password(password);
    const u = db.prepare("SELECT id FROM users WHERE email=?").get(e);
    if (u) { db.prepare("UPDATE users SET role='admin', status='active' WHERE id=?").run(u.id); audit(null, "cli_admin", u.id, "rol admin asignado por consola"); return { userId: u.id, created: false }; }
    const r = await createUser(e, password, S.V.displayName(name || "Administración"), "admin");
    audit(null, "cli_admin", r.userId, "administrador creado por consola");
    return { ...r, created: true };
  }

  return { limiter, register, login, logout, authenticate, startSession, getMe, updateProfile, changePassword, deleteAccount, exportData,
    getSettings, updateSettings, capabilities, analyze, history, getAnalysis, deleteAnalysis, clearHistory, myStats, purgeAll,
    adminStats, adminUsers, adminUpdateUser, adminAudit, adminSystem, cliCreateAdmin };
}
module.exports = { createServices, redactReport, LEVELS };
