"use strict";
/* Pruebas del servicio de red aislado (anti-SSRF) con servidores LOCALES de prueba.
   Los nombres *.test se resuelven con un resolvedor inyectado; nada sale a internet.
   «allowLoopbackForTests» solo permite 127.0.0.1 (para alcanzar estos servidores) y se ignora en producción. */
const assert = require("node:assert/strict");
const http = require("http"), https = require("https"), fs = require("fs"), path = require("path");
const t = require("./harness")("Servicio de red aislado: anti-SSRF, redirecciones, TLS, contenido, RDAP");
const { createSafeNet, NetBlocked } = require("../netcheck/safenet.js");
const { createChecks } = require("../netcheck/checks.js");
const { createNetcheckServer } = require("../netcheck/server.js");
const { parseUrl } = require("../engine/url.js");
const { evaluate } = require("../engine/evaluate.js");

const servers = [];
function listen(handler, tlsOpts) {
  const srv = tlsOpts ? https.createServer(tlsOpts, handler) : http.createServer(handler);
  servers.push(srv);
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv.address().port)));
}
let P = {}; // puertos
const hostsMap = { "sitio.test": ["127.0.0.1"], "seguro.test": ["127.0.0.1"], "rdap.test": ["127.0.0.1"], "privado.test": ["10.0.0.5"], "mixto.test": ["127.0.0.1", "192.168.1.9"], "meta.test": ["169.254.169.254"], "v6.test": ["::ffff:10.0.0.1"] };
const resolver = async (h) => { if (!hostsMap[h]) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }); return hostsMap[h]; };
let safe, strictSafe;
const ok = (res, body, headers) => { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ...(headers || {}) }); res.end(body); };

t.test("arranque de servidores de prueba", async () => {
  P.a = await listen((req, res) => {
    const u = req.url;
    if (u === "/") return ok(res, "<html><form><input name=u><input type='password' name=p></form></html>");
    if (u === "/meta") return ok(res, '<meta http-equiv="refresh" content="0; url=https://otro.example/x">');
    if (u === "/a-metadatos") { res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" }); return res.end(); }
    if (u === "/a-privado") { res.writeHead(301, { Location: "http://privado.test:" + P.a + "/" }); return res.end(); }
    if (u === "/a-ftp") { res.writeHead(302, { Location: "ftp://sitio.test/archivo" }); return res.end(); }
    if (u === "/a-js") { res.writeHead(302, { Location: "javascript:alert(1)" }); return res.end(); }
    const m = /^\/bucle\/(\d+)$/.exec(u); if (m) { res.writeHead(302, { Location: "/bucle/" + (+m[1] + 1) }); return res.end(); }
    if (u === "/dos-saltos") { res.writeHead(302, { Location: "/salto2" }); return res.end(); }
    if (u === "/salto2") { res.writeHead(302, { Location: "/" }); return res.end(); }
    if (u === "/grande") { res.writeHead(200, { "Content-Type": "text/html" }); const chunk = "A".repeat(64 * 1024); let n = 0; const w = () => { while (n < 80) { n++; if (!res.write(chunk)) return res.once("drain", w); } res.end(); }; return w(); }
    if (u === "/binario") { res.writeHead(200, { "Content-Type": "application/octet-stream" }); return res.end(Buffer.alloc(1024 * 1024)); }
    if (u === "/lento") { return; /* nunca responde */ }
    if (u === "/cookies") return ok(res, JSON.stringify({ cookie: req.headers.cookie || null, auth: req.headers.authorization || null, ua: req.headers["user-agent"] }));
    if (u.startsWith("/domain/")) { res.writeHead(200, { "Content-Type": "application/rdap+json" }); return res.end(JSON.stringify({ events: [{ eventAction: "registration", eventDate: "2026-12-01T00:00:00Z" }], entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["fn", {}, "text", "Registrador de Prueba"]]] }] })); }
    res.writeHead(404); res.end();
  });
  const dir = path.join(__dirname, "fixtures");
  P.tls = await listen((req, res) => ok(res, "<p>hola</p>"), { key: fs.readFileSync(path.join(dir, "selfsigned.key")), cert: fs.readFileSync(path.join(dir, "selfsigned.crt")) });
  const ports = new Set([80, 443, P.a, P.tls]);
  safe = createSafeNet({ allowLoopbackForTests: true, resolver, ports });
  strictSafe = createSafeNet({ resolver, ports });
});

// ---- Bloqueos anti-SSRF ----
t.test("bloquea loopback, privadas, metadatos de AWS y mapeadas (modo estricto)", async () => {
  for (const u of ["http://127.0.0.1:" + P.a + "/", "http://10.0.0.1/", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://0x7f.1/", "http://privado.test/", "http://meta.test/", "http://v6.test/", "http://sitio.test:" + P.a + "/"]) {
    await assert.rejects(strictSafe.request(u), (e) => e instanceof NetBlocked, u);
  }
});
t.test("bloquea si CUALQUIER dirección resuelta es privada", async () => { await assert.rejects(safe.request("http://mixto.test:" + P.a + "/"), NetBlocked); });
t.test("bloquea esquemas, puertos no permitidos y credenciales en la URL", async () => {
  await assert.rejects(safe.request("ftp://sitio.test/"), NetBlocked);
  await assert.rejects(safe.request("http://sitio.test:22/"), NetBlocked);
  await assert.rejects(safe.request("http://sitio.test:6379/"), NetBlocked);
  await assert.rejects(safe.request("http://usuario:clave@sitio.test:" + P.a + "/"), NetBlocked);
});
t.test("la excepción de pruebas se ignora en producción", () => {
  const prev = process.env.NODE_ENV; process.env.NODE_ENV = "production";
  try { assert.equal(createSafeNet({ allowLoopbackForTests: true }).allowLoopback, false); } finally { process.env.NODE_ENV = prev; }
});
t.test("en modo prueba solo 127.0.0.1 se permite (no 10.x ni 169.254.x)", () => {
  assert.equal(safe.ipVerdict("127.0.0.1").public, true);
  for (const ip of ["127.0.0.2", "10.0.0.1", "169.254.169.254", "192.168.0.1", "::ffff:169.254.169.254"]) assert.equal(safe.ipVerdict(ip).public, false, ip);
});

// ---- Redirecciones ----
t.test("redirección a metadatos (169.254.169.254) se detiene y se informa", async () => {
  const r = await safe.follow("http://sitio.test:" + P.a + "/a-metadatos");
  assert.ok(r.blocked); assert.match(r.blocked.reason, /no pública/); assert.equal(r.hops.length, 1);
});
t.test("redirección a un nombre que resuelve a red privada se detiene", async () => {
  const r = await safe.follow("http://sitio.test:" + P.a + "/a-privado"); assert.ok(r.blocked); assert.match(r.blocked.url, /privado\.test/);
});
t.test("redirección a ftp: o javascript: se detiene", async () => {
  assert.ok((await safe.follow("http://sitio.test:" + P.a + "/a-ftp")).blocked);
  assert.ok((await safe.follow("http://sitio.test:" + P.a + "/a-js")).blocked);
});
t.test("máximo 5 saltos", async () => {
  const r = await safe.follow("http://sitio.test:" + P.a + "/bucle/0"); assert.equal(r.truncated, true); assert.equal(r.hops.length, 6);
});
t.test("cadena normal se sigue y registra cada salto", async () => {
  const r = await safe.follow("http://sitio.test:" + P.a + "/dos-saltos"); assert.equal(r.hops.length, 2); assert.equal(r.response.status, 200); assert.ok(!r.blocked);
});

// ---- DNS rebinding ----
t.test("fijación de DNS: una sola resolución por salto y conexión a la IP verificada", async () => {
  let calls = 0;
  const rebind = async () => (++calls === 1 ? ["127.0.0.1"] : ["10.0.0.1"]);
  const s2 = createSafeNet({ allowLoopbackForTests: true, resolver: rebind, ports: new Set([P.a]) });
  const r = await s2.request("http://rebind.test:" + P.a + "/");
  assert.equal(r.status, 200); assert.equal(calls, 1); assert.equal(r.ip, "127.0.0.1");
  await assert.rejects(s2.request("http://rebind.test:" + P.a + "/"), NetBlocked, "la segunda resolución (privada) se bloquea");
});

// ---- Límites ----
t.test("límite de 128 KB al leer HTML", async () => {
  const r = await safe.request("http://sitio.test:" + P.a + "/grande"); assert.equal(r.truncated, true); assert.equal(r.bytes, 128 * 1024);
});
t.test("no descarga contenido que no es HTML", async () => {
  const r = await safe.request("http://sitio.test:" + P.a + "/binario", { onlyTypes: ["text/html"] }); assert.equal(r.bytes, 0);
});
t.test("tiempo límite ante servidor que no responde", async () => {
  const t0 = Date.now(); await assert.rejects(safe.request("http://sitio.test:" + P.a + "/lento", { timeoutMs: 800 }), (e) => e.code === "timeout");
  assert.ok(Date.now() - t0 < 2000);
});
t.test("no envía cookies ni credenciales", async () => {
  const r = await safe.request("http://sitio.test:" + P.a + "/cookies"); const j = JSON.parse(r.body);
  assert.equal(j.cookie, null); assert.equal(j.auth, null); assert.match(j.ua, /LinkGuard/);
});

// ---- Comprobaciones ----
t.test("contenido: detecta formulario de contraseña y meta refresh sin ejecutar código", async () => {
  const c = createChecks(safe);
  const a = await c.checkHttp(parseUrl("http://sitio.test:" + P.a + "/")); assert.equal(a.content.passwordForm, true);
  const b = await c.checkHttp(parseUrl("http://sitio.test:" + P.a + "/meta")); assert.equal(b.content.metaRefresh, "https://otro.example/x");
});
t.test("TLS: certificado autofirmado y nombre que no coincide", async () => {
  const c = createChecks(safe, { tlsPort: P.tls });
  const r = await c.checkTls(parseUrl("https://seguro.test/"));
  assert.equal(r.status, "ok"); assert.equal(r.authorized, false); assert.equal(r.selfSigned, true); assert.match(r.authorizationError, /SELF_SIGNED/);
  hostsMap["otro-nombre.test"] = ["127.0.0.1"];
  const r2 = await c.checkTls(parseUrl("https://otro-nombre.test/")); assert.equal(r2.authorized, false);
  const ids = activeIds({ tls: r });
  assert.ok(ids.includes("certificado_autofirmado"));
});
t.test("TLS: certificado de confianza (CA de prueba) se reporta válido", async () => {
  const c = createChecks(safe, { tlsPort: P.tls, ca: fs.readFileSync(path.join(__dirname, "fixtures", "selfsigned.crt")) });
  const r = await c.checkTls(parseUrl("https://seguro.test/")); assert.equal(r.authorized, true, r.authorizationError); assert.ok(r.daysLeft > 300);
});
t.test("TLS a destino interno no se intenta", async () => {
  const c = createChecks(strictSafe); const r = await c.checkTls(parseUrl("https://privado.test/")); assert.equal(r.status, "skipped");
});
t.test("RDAP: antigüedad del dominio desde el servidor indicado por el bootstrap", async () => {
  const c = createChecks(safe, { now: () => new Date("2026-12-11T00:00:00Z"), rdapBootstrap: { services: [[["test"], ["http://rdap.test:" + P.a + "/"]]] } });
  const r = await c.checkRdap(parseUrl("https://ejemplo.test/")); assert.equal(r.status, "ok"); assert.equal(r.ageDays, 10); assert.equal(r.registrar, "Registrador de Prueba");
  const r2 = await c.checkRdap(parseUrl("https://ejemplo.zz/")); assert.equal(r2.status, "skipped");
});
t.test("DNS: inexistente y resolución a red privada", async () => {
  const fake = { resolve4: async (h) => { if (h === "no.test") throw Object.assign(new Error("x"), { code: "ENOTFOUND" }); return ["10.1.1.1"]; }, resolve6: async () => { throw Object.assign(new Error("x"), { code: "ENODATA" }); }, resolveNs: async () => ["ns1.test"], resolveMx: async () => [] };
  const c = createChecks(strictSafe, { dns: fake });
  assert.equal((await c.checkDns(parseUrl("http://no.test/"))).status, "nxdomain");
  const r = await c.checkDns(parseUrl("http://interno.test/")); assert.equal(r.status, "ok");
  assert.ok(activeIds({ dns: r }).includes("dns_interno"));
});
t.test("URL con IP interna: todo se omite sin conectar", async () => {
  const c = createChecks(strictSafe); const r = await c.run("http://192.168.1.1/admin");
  assert.equal(r.dns.status, "skipped"); assert.ok(r.redirects.blocked); assert.equal(r.content.status, "skipped");
});
function activeIds(part) {
  const base = { dns: { status: "skipped" }, rdap: { status: "skipped" }, tls: { status: "skipped" }, redirects: { status: "skipped" }, content: { status: "skipped" } };
  return evaluate("https://seguro.test/", { active: { ...base, ...part } }).sections.flatMap((s) => s.indicators.map((i) => i.id));
}

// ---- Servidor netcheck ----
const TOKEN = "t".repeat(40);
t.test("netcheck exige token y valida la entrada", async () => {
  const srv = createNetcheckServer({ token: TOKEN, safe, intelOptions: { env: {} } }); servers.push(srv);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const base = "http://127.0.0.1:" + srv.address().port;
  assert.equal((await fetch(base + "/health")).status, 401);
  assert.equal((await fetch(base + "/health", { headers: { Authorization: "Bearer " + "x".repeat(40) } })).status, 401);
  const h = await (await fetch(base + "/health", { headers: { Authorization: "Bearer " + TOKEN } })).json();
  assert.equal(h.ok, true); assert.deepEqual(h.sources, { safebrowsing: false, virustotal: false, urlhaus: false, phishtank: false });
  const bad = await fetch(base + "/check", { method: "POST", headers: { Authorization: "Bearer " + TOKEN }, body: JSON.stringify({ url: "file:///etc/passwd" }) });
  assert.equal(bad.status, 400);
  assert.throws(() => createNetcheckServer({ token: "corto" }));
});
t.test("integración: app principal ↔ netcheck ↔ sitio de prueba (análisis activo real en local)", async () => {
  const { openDb } = require("../server/db.js"), { createApp } = require("../server/app.js"), { createNetClient } = require("../server/netclient.js");
  const checks = createChecks(safe, { dns: { resolve4: async () => ["127.0.0.1"], resolve6: async () => [], resolveNs: async () => [], resolveMx: async () => [] }, rdapBootstrap: { services: [[["test"], ["http://rdap.test:" + P.a + "/"]]] }, now: () => new Date("2026-12-11T00:00:00Z") });
  const nc = createNetcheckServer({ token: TOKEN, safe, checks, intelOptions: { env: {} } }); servers.push(nc);
  await new Promise((r) => nc.listen(0, "127.0.0.1", r));
  const client = createNetClient({ url: "http://127.0.0.1:" + nc.address().port, token: TOKEN }); await client.refresh();
  const app = createApp(openDb(":memory:"), { secureCookies: false, netcheck: client }); servers.push(app);
  await new Promise((r) => app.listen(0, "127.0.0.1", r)); const base = "http://127.0.0.1:" + app.address().port;
  const reg = await fetch(base + "/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "i@ej.com", password: "Clave-Segura-2026", displayName: "Integra" }) });
  assert.equal(reg.status, 201, await reg.clone().text()); const cookie = reg.headers.get("set-cookie").split(";")[0];
  const r = await (await fetch(base + "/api/analyze", { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify({ url: "http://sitio.test:" + P.a + "/dos-saltos", active: true, confirm: true }) })).json();
  const ch = Object.fromEntries(r.report.checks.map((c) => [c.id, c.status]));
  assert.equal(ch.redirecciones, "realizado"); assert.equal(ch.contenido, "realizado"); assert.equal(ch.antiguedad, "realizado"); assert.equal(ch.safebrowsing, "no_verificado");
  const ids = r.report.sections.flatMap((s) => s.indicators.map((i) => i.id));
  assert.ok(ids.includes("pide_contrasena") && ids.includes("dominio_nuevo"), ids.join(","));
});
t.test("cierre", async () => { for (const s of servers) { s.close(); if (s.closeAllConnections) s.closeAllConnections(); } });

module.exports = t;
if (require.main === module) t.run();
