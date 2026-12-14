"use strict";
/* Pruebas del servidor por HTTP real (puerto efímero, base en memoria).
   El servicio de red se sustituye por un DOBLE DE PRUEBA explícito: estas pruebas validan la API, no la red. */
const assert = require("node:assert/strict");
const t = require("./harness")("Servidor: cuentas, roles, análisis, historial, administración");
const { openDb } = require("../server/db.js");
const { createApp } = require("../server/app.js");

function fakeNet(result) {
  const calls = [];
  return { calls, capabilities: () => ({ available: true, reason: null, sources: { safebrowsing: true, virustotal: false, urlhaus: true, phishtank: false } }),
    refresh: async () => {}, health: async () => ({ ok: true, testDouble: true }), check: async (u) => { calls.push(u); if (result instanceof Error) throw result; return result; } };
}
const ACTIVE_OK = { active: { dns: { status: "ok", resolved: [{ ip: "93.184.216.34", public: true }], a: ["93.184.216.34"] }, rdap: { status: "ok", ageDays: 5, registered: "2026-12-09" },
  tls: { status: "ok", authorized: true, issuer: "Test CA", validTo: "2027-01-01", daysLeft: 20 }, redirects: { status: "ok", hops: [], final: null, finalStatus: 200 }, content: { status: "ok", passwordForm: true } },
  intel: { safebrowsing: { status: "ok", matches: [] }, virustotal: { status: "no_configurado" }, urlhaus: { status: "ok", urlListed: false, hostOnline: 0 }, phishtank: { status: "no_configurado" } } };

async function boot(opts = {}) {
  const db = openDb(":memory:");
  const app = createApp(db, { secureCookies: false, registerLimit: 1000, ...opts });
  await new Promise((r) => app.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + app.address().port;
  const client = () => {
    let cookie = "";
    const req = async (method, path, body, headers = {}) => {
      const r = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined });
      const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0].endsWith("=") ? "" : sc.split(";")[0];
      let j = null; try { j = await r.json(); } catch (_) {}
      return { status: r.status, body: j, headers: r.headers };
    };
    return { req, get cookie() { return cookie; } };
  };
  return { db, app, base, client, close: () => new Promise((r) => { app.close(r); app.closeAllConnections(); }), svc: app.services };
}
const PW = "Clave-Segura-2026";
async function user(env, email, name) { const c = env.client(); const r = await c.req("POST", "/api/auth/register", { email, password: PW, displayName: name || "Usuario" }); assert.equal(r.status, 201, JSON.stringify(r.body)); return c; }

let E;
t.test("arranque", async () => { E = await boot({ netcheck: fakeNet(ACTIVE_OK) }); });

// ---- Cuentas ----
t.test("registro crea sesión con cookie HttpOnly y SameSite=Strict", async () => {
  const c = E.client(); const r = await c.req("POST", "/api/auth/register", { email: "Ana@Ejemplo.com", password: PW, displayName: "Ana" });
  assert.equal(r.status, 201); assert.equal(r.body.email, "ana@ejemplo.com"); assert.equal(r.body.role, "user");
  assert.match(r.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/);
  assert.equal(r.body.password_hash, undefined);
});
t.test("registro rechaza duplicado, contraseña débil, campos extra y correo inválido", async () => {
  const c = E.client();
  assert.equal((await c.req("POST", "/api/auth/register", { email: "ana@ejemplo.com", password: PW, displayName: "Otra" })).status, 409);
  assert.equal((await c.req("POST", "/api/auth/register", { email: "b@ejemplo.com", password: "corta", displayName: "B" })).status, 400);
  assert.equal((await c.req("POST", "/api/auth/register", { email: "b@ejemplo.com", password: "1234567890", displayName: "B" })).status, 400);
  assert.equal((await c.req("POST", "/api/auth/register", { email: "b@ejemplo.com", password: PW, displayName: "B", role: "admin" })).status, 400);
  assert.equal((await c.req("POST", "/api/auth/register", { email: "no-es-correo", password: PW, displayName: "B" })).status, 400);
});
t.test("login correcto/incorrecto con mensaje genérico", async () => {
  const c = E.client();
  const bad1 = await c.req("POST", "/api/auth/login", { email: "ana@ejemplo.com", password: "mala-clave-123" });
  const bad2 = await c.req("POST", "/api/auth/login", { email: "nadie@ejemplo.com", password: "mala-clave-123" });
  assert.equal(bad1.status, 401); assert.equal(bad1.body.error.message, bad2.body.error.message);
  assert.equal((await c.req("POST", "/api/auth/login", { email: "ana@ejemplo.com", password: PW })).status, 200);
  assert.equal((await c.req("GET", "/api/me")).status, 200);
});
t.test("bloqueo tras 5 intentos fallidos", async () => {
  const c = E.client(); await user(E, "bloq@ejemplo.com");
  for (let i = 0; i < 5; i++) await c.req("POST", "/api/auth/login", { email: "bloq@ejemplo.com", password: "incorrecta-" + i });
  assert.equal((await c.req("POST", "/api/auth/login", { email: "bloq@ejemplo.com", password: PW })).status, 429);
});
t.test("sin sesión: 401 en rutas privadas; /api/session responde 200", async () => {
  const c = E.client();
  for (const [m, p] of [["GET", "/api/me"], ["POST", "/api/analyze"], ["GET", "/api/history"], ["GET", "/api/admin/stats"]]) assert.equal((await c.req(m, p, m === "POST" ? { url: "x.com" } : undefined)).status, 401, p);
  const s = await c.req("GET", "/api/session"); assert.equal(s.status, 200); assert.equal(s.body.me, null);
});
t.test("cookie falsificada o manipulada no da acceso", async () => {
  for (const ck of ["lg_session=abc", "lg_session=" + "A".repeat(43), "lg_session=' OR 1=1 --"]) {
    const r = await fetch(E.base + "/api/me", { headers: { Cookie: ck } }); assert.equal(r.status, 401);
  }
});
t.test("logout revoca la sesión en el servidor", async () => {
  const c = await user(E, "salir@ejemplo.com"); const ck = c.cookie;
  await c.req("POST", "/api/auth/logout", {});
  const r = await fetch(E.base + "/api/me", { headers: { Cookie: ck } }); assert.equal(r.status, 401);
});
t.test("cambio de contraseña: exige la actual y cierra otras sesiones", async () => {
  const c = await user(E, "cambio@ejemplo.com"); const other = E.client(); await other.req("POST", "/api/auth/login", { email: "cambio@ejemplo.com", password: PW });
  assert.equal((await c.req("POST", "/api/me/password", { currentPassword: "equivocada-1", newPassword: "Nueva-Clave-2026" })).status, 403);
  assert.equal((await c.req("POST", "/api/me/password", { currentPassword: PW, newPassword: "Nueva-Clave-2026" })).status, 200);
  assert.equal((await c.req("GET", "/api/me")).status, 200);
  assert.equal((await other.req("GET", "/api/me")).status, 401);
});

// ---- CSRF / cabeceras ----
t.test("rechaza peticiones de otro origen y sin JSON", async () => {
  const c = await user(E, "csrf@ejemplo.com");
  assert.equal((await c.req("POST", "/api/analyze", { url: "x.com" }, { Origin: "https://malo.example" })).status, 403);
  assert.equal((await c.req("POST", "/api/analyze", { url: "x.com" }, { "Sec-Fetch-Site": "cross-site" })).status, 403);
  const r = await fetch(E.base + "/api/analyze", { method: "POST", headers: { Cookie: c.cookie, "Content-Type": "text/plain" }, body: JSON.stringify({ url: "x.com" }) });
  assert.equal(r.status, 415);
});
t.test("cabeceras de seguridad presentes", async () => {
  const r = await fetch(E.base + "/api/health");
  for (const h of ["x-content-type-options", "x-frame-options", "content-security-policy", "referrer-policy", "cross-origin-opener-policy"]) assert.ok(r.headers.get(h), h);
});
t.test("cuerpo demasiado grande → 413", async () => {
  const c = await user(E, "grande@ejemplo.com");
  assert.equal((await c.req("POST", "/api/analyze", { url: "a".repeat(20000) })).status, 413);
});
t.test("ruta estática no permite salir de /public", async () => {
  for (const p of ["/../server/schema.sql", "/%2e%2e/package.json", "/..%2fpackage.json", "/%00"]) { const r = await fetch(E.base + p); assert.notEqual(r.status, 200, p); }
});

// ---- Análisis ----
t.test("análisis pasivo devuelve informe completo y lo guarda", async () => {
  const c = await user(E, "an@ejemplo.com");
  const r = await c.req("POST", "/api/analyze", { url: "http://pаypal.com/login" });
  assert.equal(r.status, 200); assert.equal(r.body.report.mode, "pasivo"); assert.ok(r.body.report.score >= 61); assert.equal(r.body.saved, true);
  assert.equal(E.app.services.capabilities().active, true);
  const h = await c.req("GET", "/api/history"); assert.equal(h.body.total, 1); assert.equal(h.body.items[0].level, r.body.report.level);
});
t.test("URL inválida o esquema peligroso → 400 con motivo", async () => {
  const c = await user(E, "inv@ejemplo.com");
  const r = await c.req("POST", "/api/analyze", { url: "javascript:alert(1)" }); assert.equal(r.status, 400); assert.equal(r.body.error.code, "invalid_url");
  assert.equal((await c.req("POST", "/api/analyze", { url: 123 })).status, 400);
  assert.equal((await c.req("POST", "/api/analyze", { url: "x.com", extra: 1 })).status, 400);
});
t.test("análisis activo exige confirmación y NO llama a la red sin ella", async () => {
  const net = fakeNet(ACTIVE_OK), env = await boot({ netcheck: net }); const c = await user(env, "act@ejemplo.com");
  const r = await c.req("POST", "/api/analyze", { url: "https://ejemplo-nuevo.com", active: true });
  assert.equal(r.status, 409); assert.equal(r.body.error.code, "confirmation_required"); assert.equal(net.calls.length, 0);
  const ok = await c.req("POST", "/api/analyze", { url: "https://ejemplo-nuevo.com", active: true, confirm: true });
  assert.equal(ok.status, 200); assert.equal(ok.body.report.mode, "activo"); assert.equal(net.calls.length, 1);
  const ids = ok.body.report.sections.flatMap((s) => s.indicators.map((i) => i.id));
  assert.ok(ids.includes("dominio_nuevo") && ids.includes("pide_contrasena") && ids.includes("sb_limpio"));
  const vt = ok.body.report.checks.find((x) => x.id === "virustotal"); assert.equal(vt.status, "no_verificado"); assert.match(vt.reason, /no configurada/);
  await env.close();
});
t.test("sin servicio de red: activo se informa como no disponible (sin inventar resultados)", async () => {
  const env = await boot(); const c = await user(env, "sinred@ejemplo.com");
  const r = await c.req("POST", "/api/analyze", { url: "https://example.com", active: true, confirm: true });
  assert.equal(r.status, 200);
  for (const ch of r.body.report.checks.filter((x) => x.mode !== "pasivo")) { assert.equal(ch.status, "no_verificado"); assert.match(ch.reason, /no (está )?configurad|no disponible/i); }
  assert.equal((await c.req("GET", "/api/capabilities")).body.active, false);
  await env.close();
});
t.test("fallo del servicio de red → no verificado, sin error 500", async () => {
  const env = await boot({ netcheck: fakeNet(Object.assign(new Error("x"), { code: "timeout" })) }); const c = await user(env, "falla@ejemplo.com");
  const r = await c.req("POST", "/api/analyze", { url: "https://example.com", active: true, confirm: true });
  assert.equal(r.status, 200); assert.match(r.body.report.checks.find((x) => x.id === "dns").reason, /timeout/);
  await env.close();
});
t.test("límite de análisis por minuto", async () => {
  const env = await boot({ passiveLimit: 3, activeLimit: 1, netcheck: fakeNet(ACTIVE_OK) }); const c = await user(env, "lim@ejemplo.com");
  for (let i = 0; i < 3; i++) assert.equal((await c.req("POST", "/api/analyze", { url: "a" + i + ".com" })).status, 200);
  const r = await c.req("POST", "/api/analyze", { url: "b.com" }); assert.equal(r.status, 429); assert.ok(r.headers.get("retry-after"));
  await env.close();
});

// ---- Privacidad del historial ----
t.test("por defecto NO guarda parámetros ni fragmentos de la URL", async () => {
  const c = await user(E, "priv@ejemplo.com");
  const r = await c.req("POST", "/api/analyze", { url: "https://evil.example/login?token=SECRETO123&email=ana%40x.com#frag-secreta" });
  const h = await c.req("GET", "/api/history/" + r.body.id);
  const s = JSON.stringify(h.body);
  assert.ok(!s.includes("SECRETO123") && !s.includes("ana@x.com") && !s.includes("ana%40x.com") && !s.includes("frag-secreta"), s.slice(0, 400));
  assert.equal(h.body.report.redacted, true);
  const raw = E.db.prepare("SELECT report_json, url_display FROM analyses WHERE id=?").get(r.body.id);
  assert.ok(!raw.report_json.includes("SECRETO123") && !raw.url_display.includes("SECRETO123"));
  assert.ok(JSON.stringify(r.body.report).includes("SECRETO123"), "la respuesta inmediata sí muestra la URL completa al usuario");
});
t.test("con guardado desactivado no se almacena nada personal", async () => {
  const c = await user(E, "nosave@ejemplo.com");
  assert.equal((await c.req("PATCH", "/api/me/settings", { saveHistory: false })).body.saveHistory, false);
  const r = await c.req("POST", "/api/analyze", { url: "https://ejemplo.com" }); assert.equal(r.body.saved, false);
  assert.equal((await c.req("GET", "/api/history")).body.total, 0);
});
t.test("configuración rechaza valores no permitidos", async () => {
  const c = await user(E, "cfg@ejemplo.com");
  assert.equal((await c.req("PATCH", "/api/me/settings", { retentionDays: 5 })).status, 400);
  assert.equal((await c.req("PATCH", "/api/me/settings", { saveHistory: "no" })).status, 400);
});
t.test("historial: filtros, búsqueda, paginación", async () => {
  const c = await user(E, "hist@ejemplo.com");
  for (const u of ["https://github.com", "http://pаypal.com/login", "https://bbva-seguro.top/acceso", "https://es.wikipedia.org"]) await c.req("POST", "/api/analyze", { url: u });
  assert.equal((await c.req("GET", "/api/history")).body.total, 4);
  const crit = await c.req("GET", "/api/history?level=critico"); assert.ok(crit.body.items.every((x) => x.level === "critico"));
  assert.equal((await c.req("GET", "/api/history?q=wikipedia")).body.total, 1);
  assert.equal((await c.req("GET", "/api/history?q=%25")).body.total, 0, "comodín SQL escapado");
  assert.equal((await c.req("GET", "/api/history?limit=2&offset=2")).body.items.length, 2);
  assert.equal((await c.req("GET", "/api/history?level=hack")).status, 400);
  assert.equal((await c.req("GET", "/api/history?from=2020-13-45")).status, 400);
});
t.test("un usuario no puede ver ni borrar análisis de otro (IDOR)", async () => {
  const a = await user(E, "duena@ejemplo.com"), b = await user(E, "intruso@ejemplo.com");
  const r = await a.req("POST", "/api/analyze", { url: "https://privado.example/x" });
  assert.equal((await b.req("GET", "/api/history/" + r.body.id)).status, 404);
  assert.equal((await b.req("DELETE", "/api/history/" + r.body.id)).status, 404);
  assert.equal((await a.req("GET", "/api/history/" + r.body.id)).status, 200);
});
t.test("borrar un análisis y todo el historial (con confirmación)", async () => {
  const c = await user(E, "borra@ejemplo.com");
  const r1 = await c.req("POST", "/api/analyze", { url: "https://a.example" }); await c.req("POST", "/api/analyze", { url: "https://b.example" });
  assert.equal((await c.req("DELETE", "/api/history/" + r1.body.id)).status, 200);
  assert.equal((await c.req("GET", "/api/history")).body.total, 1);
  assert.equal((await c.req("DELETE", "/api/history", {})).status, 400);
  assert.equal((await c.req("DELETE", "/api/history", { confirm: true })).body.deleted, 1);
  assert.equal((await c.req("GET", "/api/history")).body.total, 0);
});
t.test("estadísticas propias", async () => {
  const c = await user(E, "stats@ejemplo.com");
  await c.req("POST", "/api/analyze", { url: "http://pаypal.com/login" }); await c.req("POST", "/api/analyze", { url: "https://github.com" });
  const s = (await c.req("GET", "/api/me/stats")).body;
  assert.equal(s.total, 2); assert.equal(s.daily.length, 30); assert.equal(s.byMode.pasivo, 2);
});
t.test("retención: purga análisis antiguos", async () => {
  let t0 = new Date("2026-01-01T00:00:00Z"); const env = await boot({ now: () => t0, sessionTtlMs: 30 * 864e5 }); const c = await user(env, "ret@ejemplo.com");
  await c.req("PATCH", "/api/me/settings", { retentionDays: 7 });
  await c.req("POST", "/api/analyze", { url: "https://viejo.example" });
  t0 = new Date("2026-01-10T00:00:00Z"); env.svc.purgeAll();
  assert.equal((await c.req("GET", "/api/history")).body.total, 0);
  await env.close();
});
t.test("exportar y eliminar mi cuenta (borra historial en cascada)", async () => {
  const c = await user(E, "adios@ejemplo.com"); await c.req("POST", "/api/analyze", { url: "https://x.example" });
  const ex = await c.req("GET", "/api/me/export"); assert.equal(ex.body.analyses.length, 1); assert.equal(ex.body.account.email, "adios@ejemplo.com");
  const id = E.db.prepare("SELECT id FROM users WHERE email='adios@ejemplo.com'").get().id;
  assert.equal((await c.req("DELETE", "/api/me", { password: "incorrecta-1", confirm: true })).status, 403);
  assert.equal((await c.req("DELETE", "/api/me", { password: PW, confirm: true })).status, 200);
  assert.equal(E.db.prepare("SELECT COUNT(*) AS n FROM analyses WHERE user_id=?").get(id).n, 0);
  assert.equal((await c.req("GET", "/api/me")).status, 401);
});

// ---- Administración ----
let admin, adminId;
t.test("usuario normal no accede a administración", async () => {
  const c = await user(E, "normal@ejemplo.com");
  for (const p of ["/api/admin/stats", "/api/admin/users", "/api/admin/system", "/api/admin/audit"]) assert.equal((await c.req("GET", p)).status, 403, p);
  assert.equal((await c.req("PATCH", "/api/admin/users/1", { role: "admin" })).status, 403);
});
t.test("primer administrador por consola (servicio CLI)", async () => {
  const r = await E.svc.cliCreateAdmin("admin@ejemplo.com", PW, "Admin"); adminId = r.userId;
  admin = E.client(); assert.equal((await admin.req("POST", "/api/auth/login", { email: "admin@ejemplo.com", password: PW })).body.role, "admin");
});
t.test("estadísticas de administración son agregadas (sin URL ni historiales)", async () => {
  const r = await admin.req("GET", "/api/admin/stats"); assert.equal(r.status, 200);
  const s = JSON.stringify(r.body);
  assert.ok(r.body.analyses.total > 5); assert.ok(!s.includes("http") && !s.includes("@") && !s.includes("paypal"), "no debe contener URL ni correos");
});
t.test("lista de usuarios con correos enmascarados; búsqueda exacta", async () => {
  const r = await admin.req("GET", "/api/admin/users"); assert.equal(r.status, 200);
  assert.ok(r.body.items.every((u) => u.email.includes("***")));
  assert.ok(!JSON.stringify(r.body).includes("ana@ejemplo.com"));
  assert.equal((await admin.req("GET", "/api/admin/users?email=ana@ejemplo.com")).body.total, 1);
  assert.equal((await admin.req("GET", "/api/admin/users?email=ana")).status, 400);
});
t.test("admin no puede ver historiales ajenos por la API", async () => {
  const anaId = E.db.prepare("SELECT id FROM analyses LIMIT 1").get().id;
  assert.equal((await admin.req("GET", "/api/history/" + anaId)).status, 404);
});
t.test("cambiar rol/estado, auditoría y protecciones", async () => {
  const target = E.db.prepare("SELECT id FROM users WHERE email='normal@ejemplo.com'").get().id;
  const victim = E.client(); await victim.req("POST", "/api/auth/login", { email: "normal@ejemplo.com", password: PW });
  assert.equal((await admin.req("PATCH", "/api/admin/users/" + target, { status: "disabled" })).status, 200);
  assert.equal((await victim.req("GET", "/api/me")).status, 401, "sesión revocada al desactivar");
  assert.equal((await admin.req("PATCH", "/api/admin/users/" + target, { status: "active", role: "admin" })).body.role, "admin");
  assert.equal((await admin.req("PATCH", "/api/admin/users/" + adminId, { role: "user" })).status, 409, "no puede cambiarse a sí mismo");
  assert.equal((await admin.req("PATCH", "/api/admin/users/" + target, { role: "superadmin" })).status, 400);
  assert.equal((await admin.req("PATCH", "/api/admin/users/999999", { role: "user" })).status, 404);
  const au = await admin.req("GET", "/api/admin/audit"); assert.ok(au.body.items.some((x) => x.action === "cambio_rol"));
  assert.throws(() => E.db.prepare("UPDATE audit_log SET detail='x'").run(), /solo inserción/);
});
t.test("siempre queda al menos un administrador activo", async () => {
  const env = await boot(); const r = await env.svc.cliCreateAdmin("solo@ejemplo.com", PW, "Solo"); const r2 = await env.svc.cliCreateAdmin("otro@ejemplo.com", PW, "Otro");
  const a1 = env.client(); await a1.req("POST", "/api/auth/login", { email: "solo@ejemplo.com", password: PW });
  assert.equal((await a1.req("PATCH", "/api/admin/users/" + r2.userId, { role: "user" })).status, 200);
  assert.equal((await a1.req("DELETE", "/api/me", { password: PW, confirm: true })).status, 409);
  void r; await env.close();
});
t.test("estado del sistema para administración", async () => {
  const r = await admin.req("GET", "/api/admin/system"); assert.equal(r.status, 200); assert.equal(r.body.netcheck.ok, true); assert.ok(r.body.capabilities.sources);
});
t.test("registro cerrado", async () => {
  const env = await boot({ registration: "closed" }); const c = env.client();
  assert.equal((await c.req("POST", "/api/auth/register", { email: "x@ejemplo.com", password: PW, displayName: "X" })).status, 403);
  await env.close();
});
t.test("no se guardan contraseñas ni tokens en claro ni IP", async () => {
  const dump = JSON.stringify(E.db.prepare("SELECT * FROM users").all()) + JSON.stringify(E.db.prepare("SELECT * FROM sessions").all());
  assert.ok(!dump.includes(PW)); assert.ok(!dump.includes("127.0.0.1"));
  const cols = E.db.prepare("SELECT name FROM pragma_table_info('sessions')").all().map((r) => r.name); assert.ok(!cols.some((c) => /ip|agent/.test(c)));
});
t.test("cierre", async () => { await E.close(); });

module.exports = t;
if (require.main === module) t.run();
