"use strict";
/* Pruebas de extremo a extremo con Chromium real (Playwright).
   Levanta en el mismo proceso: la app, el servicio netcheck y un sitio de prueba local (*.test → 127.0.0.1 con resolvedor inyectado).
   Las fuentes externas NO están configuradas aquí: se verifica que la interfaz las muestre como «No verificado». */
const assert = require("node:assert/strict");
const http = require("http");
const { chromium } = require("playwright");
const t = require("./harness")("Extremo a extremo (navegador)");
const { openDb } = require("../server/db.js");
const { createApp } = require("../server/app.js");
const { createNetClient } = require("../server/netclient.js");
const { createNetcheckServer } = require("../netcheck/server.js");
const { createSafeNet } = require("../netcheck/safenet.js");
const { createChecks } = require("../netcheck/checks.js");

const TOKEN = "e".repeat(40), PW = "Clave-Segura-2026";
let app, nc, site, base, browser, db, sitePort, alerts = [], consoleErrors = [];
const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));

async function page(vp) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1280, height: 860 } });
  const p = await ctx.newPage();
  p.on("dialog", (d) => { alerts.push(d.message()); d.dismiss(); });
  p.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  p.on("pageerror", (e) => consoleErrors.push("pageerror: " + e.message));
  return p;
}
async function register(p, email, name) {
  await p.goto(base + "/"); await p.click("button[role=tab]:has-text('Crear cuenta')");
  await p.fill("#displayName", name); await p.fill("#email", email); await p.fill("#password", PW);
  await p.click("form button[type=submit]"); await p.waitForSelector("#url");
}
async function analyze(p, url, active) {
  await p.goto(base + "/#/analizar"); await p.waitForSelector("#url"); await p.fill("#url", url);
  if (active) await p.check("#active");
  await p.click("form.analyzer button[type=submit]");
  if (active) { await p.waitForSelector(".modal"); await p.click(".modal button:has-text('Sí, analizar')"); }
  await p.waitForSelector(".verdict", { timeout: 20000 });
}

t.test("arranque: sitio de prueba, netcheck y aplicación", async () => {
  site = http.createServer((req, res) => {
    if (req.url === "/salto") { res.writeHead(302, { Location: "/login" }); return res.end(); }
    if (req.url === "/meta") { res.writeHead(302, { Location: "http://169.254.169.254/latest/" }); return res.end(); }
    res.writeHead(200, { "Content-Type": "text/html" }); res.end("<script>alert('ejecutado')</script><form><input type=password></form>");
  });
  sitePort = await listen(site);
  const safe = createSafeNet({ allowLoopbackForTests: true, resolver: async (h) => (h.endsWith(".test") ? ["127.0.0.1"] : []), ports: new Set([sitePort]) });
  const checks = createChecks(safe, { dns: { resolve4: async () => ["127.0.0.1"], resolve6: async () => [], resolveNs: async () => [], resolveMx: async () => [] }, rdapBootstrap: { services: [] } });
  nc = createNetcheckServer({ token: TOKEN, safe, checks, intelOptions: { env: {} } });
  const ncPort = await listen(nc);
  const client = createNetClient({ url: "http://127.0.0.1:" + ncPort, token: TOKEN }); await client.refresh();
  db = openDb(":memory:");
  app = createApp(db, { secureCookies: false, netcheck: client, registerLimit: 1000 });
  base = "http://127.0.0.1:" + (await listen(app));
  browser = await chromium.launch();
});
t.test("registro, panel y estado de comprobaciones", async () => {
  const p = await page(); await register(p, "ana@ej.com", "Ana");
  await p.waitForSelector("text=Estado de las comprobaciones");
  assert.ok(await p.isVisible("text=Análisis activo (red aislada)"));
  await p.context().close();
});
t.test("análisis pasivo de phishing: nivel crítico, secciones y detalles técnicos", async () => {
  const p = await page(); await p.goto(base + "/"); await p.fill("#email", "ana@ej.com"); await p.fill("#password", PW); await p.click("form button[type=submit]"); await p.waitForSelector("#url");
  await analyze(p, "http://pаypal.com.verify-login.xyz/login");
  assert.match(await p.textContent(".verdict h2"), /crítico/i);
  assert.equal(await p.locator("details.section").count(), 7);
  await p.click("details.section[open] .ind details summary >> nth=0");
  assert.ok(await p.isVisible(".tech"));
  assert.match(await p.textContent(".checks"), /No verificado/);
  // Nunca hay enlaces clicables hacia el sitio analizado
  const hrefs = await p.$$eval("a", (as) => as.map((a) => a.getAttribute("href")));
  assert.ok(hrefs.every((h) => h.startsWith("#") || h.startsWith("/")), hrefs.join(","));
  await p.context().close();
});
t.test("copiar informe al portapapeles", async () => {
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] }); const p = await ctx.newPage();
  await p.goto(base + "/"); await p.fill("#email", "ana@ej.com"); await p.fill("#password", PW); await p.click("form button[type=submit]"); await p.waitForSelector("#url");
  await analyze(p, "https://bbva-seguro.top/acceso");
  await p.click("button:has-text('Copiar informe')"); await p.waitForSelector(".toast");
  const txt = await p.evaluate(() => navigator.clipboard.readText());
  assert.match(txt, /INFORME DE SEGURIDAD — LinkGuard/); assert.match(txt, /Detección de phishing/);
  await ctx.close();
});
t.test("análisis activo: requiere confirmación, sigue redirecciones y no ejecuta el código del sitio", async () => {
  const p = await page(); await p.goto(base + "/"); await p.fill("#email", "ana@ej.com"); await p.fill("#password", PW); await p.click("form button[type=submit]"); await p.waitForSelector("#url");
  await p.goto(base + "/#/analizar"); await p.fill("#url", "http://sitio.test:" + sitePort + "/salto"); await p.check("#active");
  await p.click("form.analyzer button[type=submit]"); await p.waitForSelector(".modal");
  assert.match(await p.textContent(".modal"), /No hay fuentes externas configuradas/);
  await p.click(".modal button:has-text('Solo análisis pasivo')");
  assert.equal(await p.locator(".verdict").count(), 0, "cancelar no ejecuta nada");
  await p.click("form.analyzer button[type=submit]"); await p.click(".modal button:has-text('Sí, analizar')");
  await p.waitForSelector(".verdict", { timeout: 20000 });
  assert.match(await p.textContent("main"), /Análisis activo/);
  assert.match(await p.textContent("main"), /La página pide una contraseña/);
  assert.equal(alerts.length, 0, "el <script> del sitio analizado no se ejecutó");
  await p.context().close();
});
t.test("redirección a metadatos de la nube se bloquea y se informa", async () => {
  const p = await page(); await p.goto(base + "/"); await p.fill("#email", "ana@ej.com"); await p.fill("#password", PW); await p.click("form button[type=submit]"); await p.waitForSelector("#url");
  await analyze(p, "http://sitio.test:" + sitePort + "/meta", true);
  assert.match(await p.textContent("main"), /Redirige a un destino bloqueado/);
  await p.context().close();
});
t.test("XSS: URL y nombre hostiles se muestran como texto", async () => {
  const p = await page(); await register(p, "xss@ej.com", "Eva");
  await p.evaluate(() => fetch("/api/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ displayName: "Eva <b>x" }) }));
  const r = await p.evaluate(() => fetch("/api/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ displayName: "<img src=x onerror=alert(1)>" }) }).then((r) => r.status));
  assert.equal(r, 400, "el nombre con < > se rechaza en el servidor");
  await analyze(p, "https://x.example/\"><img/src=x/onerror=alert(1)><script>alert(2)</script>?q=<svg/onload=alert(3)>");
  assert.equal(await p.locator("main img, main script").count(), 0);
  await p.goto(base + "/#/historial"); await p.waitForSelector("table");
  assert.equal(await p.locator("main img, main script, main svg[onload]").count(), 0);
  assert.equal(alerts.length, 0);
  await p.context().close();
});
t.test("historial: filtros, ver detalle, borrar uno y borrar todo", async () => {
  const p = await page(); await register(p, "hist@ej.com", "Hugo");
  for (const u of ["https://github.com", "http://pаypal.com/login", "https://es.wikipedia.org"]) await analyze(p, u);
  await p.goto(base + "/#/historial"); await p.waitForSelector("table");
  assert.equal(await p.locator("tbody tr").count(), 3);
  await p.selectOption("#hl", "critico"); await p.click("form.filters button[type=submit]"); await p.waitForFunction(() => document.querySelectorAll("tbody tr").length === 1);
  await p.fill("#hq", "wiki"); await p.selectOption("#hl", ""); await p.click("form.filters button[type=submit]"); await p.waitForFunction(() => document.querySelectorAll("tbody tr").length === 1);
  await p.click("tbody tr"); await p.waitForSelector(".verdict"); assert.match(await p.textContent(".verdict"), /wikipedia/);
  await p.click("button:has-text('Borrar')"); await p.click(".modal button:has-text('Borrar')"); await p.waitForSelector("form.filters");
  await p.fill("#hq", ""); await p.click("form.filters button[type=submit]"); await p.waitForFunction(() => document.querySelectorAll("tbody tr").length === 2);
  await p.click("button:has-text('Borrar todo el historial')"); await p.click(".modal button:has-text('Borrar todo')");
  await p.waitForSelector("text=Tu historial está vacío.");
  await p.context().close();
});
t.test("configuración: desactivar historial y cambiar contraseña", async () => {
  const p = await page(); await register(p, "cfg@ej.com", "Carla");
  await p.goto(base + "/#/configuracion"); await p.waitForSelector("#saveHistory");
  await p.uncheck("#saveHistory"); await p.click("button:has-text('Guardar preferencias')"); await p.waitForSelector("text=Preferencias guardadas.");
  await analyze(p, "https://ejemplo.com"); assert.match(await p.textContent("main"), /no se guardó/);
  await p.goto(base + "/#/configuracion"); await p.fill("#cur", PW); await p.fill("#nw", "Otra-Clave-Segura-1"); await p.click("button:has-text('Cambiar contraseña')");
  await p.waitForSelector("text=Contraseña cambiada.");
  await p.context().close();
});
t.test("administración: acceso restringido, cifras agregadas y gestión de roles", async () => {
  const u = await page(); await register(u, "normal@ej.com", "Nora");
  await u.goto(base + "/#/admin"); await u.waitForFunction(() => location.hash === "#/panel");
  assert.equal(await u.locator("a[href='#/admin']").count(), 0);
  await u.context().close();
  await app.services.cliCreateAdmin("admin@ej.com", PW, "Admin");
  const p = await page(); await p.goto(base + "/"); await p.fill("#email", "admin@ej.com"); await p.fill("#password", PW); await p.click("form button[type=submit]"); await p.waitForSelector("#url");
  await p.click("a[href='#/admin']"); await p.waitForSelector("text=Cuentas");
  const txt = await p.textContent("main");
  assert.ok(!txt.includes("ana@ej.com") && !txt.includes("paypal") && !txt.includes("wikipedia"), "sin correos completos ni URL");
  await p.fill("#aq", "normal@ej.com"); await p.click("button:has-text('Buscar')"); await p.waitForFunction(() => document.querySelectorAll("tbody tr").length >= 1);
  await p.selectOption("select[aria-label='Rol de Nora']", "admin"); await p.click(".modal button:has-text('Confirmar')"); await p.waitForSelector(".toast");
  assert.equal(db.prepare("SELECT role FROM users WHERE email='normal@ej.com'").get().role, "admin");
  await p.context().close();
});
t.test("móvil: sin desbordamiento horizontal y menú funcional", async () => {
  const p = await page({ width: 375, height: 760 }); await register(p, "movil@ej.com", "Mo");
  for (const h of ["#/panel", "#/analizar", "#/historial", "#/estadisticas", "#/configuracion", "#/ayuda"]) {
    await p.goto(base + "/" + h); await p.waitForTimeout(150);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, h);
  }
  await analyze(p, "http://pаypal.com/login");
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, "resultado");
  await p.click("button[aria-label='Abrir menú']"); await p.click("aside a[href='#/historial']"); await p.waitForSelector("table");
  await p.context().close();
});
t.test("sesión expirada o cerrada vuelve al acceso", async () => {
  const p = await page(); await register(p, "salir@ej.com", "Sal");
  await p.click("button:has-text('Cerrar sesión')"); await p.waitForSelector("button[role=tab]");
  await p.goto(base + "/#/historial"); await p.waitForSelector("button[role=tab]");
  await p.context().close();
});
t.test("app instalable: manifiesto, iconos y service worker", async () => {
  const p = await page();
  const m = await (await p.request.get(base + "/manifest.webmanifest")).json();
  assert.equal(m.display, "standalone"); assert.ok(m.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable")); assert.equal(m.share_target.action, "/compartir");
  for (const i of m.icons) assert.equal((await p.request.get(base + i.src)).status(), 200, i.src);
  await p.goto(base + "/"); await p.waitForSelector("form");
  const sw = await p.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; }); assert.equal(sw, true);
  await p.context().close();
});
t.test("compartir desde otra app: el enlace llega listo para analizar (sin analizar solo)", async () => {
  const p = await page(); await register(p, "share@ej.com", "Shara");
  await p.goto(base + "/compartir?title=Oferta&text=" + encodeURIComponent("Mira esto https://bbva-seguro.top/acceso urgente"));
  await p.waitForSelector("#url");
  assert.equal(await p.inputValue("#url"), "https://bbva-seguro.top/acceso");
  assert.match(p.url(), /#\/analizar$/);
  assert.equal(await p.locator(".verdict").count(), 0);
  await p.context().close();
});
t.test("sin errores en consola y sin diálogos", () => {
  const relevant = consoleErrors.filter((e) => !/status of 4\d\d/.test(e));
  assert.deepEqual(relevant, []); assert.deepEqual(alerts, []);
});
t.test("cierre", async () => { await browser.close(); for (const s of [app, nc, site]) { s.close(); s.closeAllConnections(); } });

module.exports = t;
if (require.main === module) t.run().then(() => process.exit(process.exitCode || 0));
