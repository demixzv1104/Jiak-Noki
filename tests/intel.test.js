"use strict";
/* Pruebas de los conectores de inteligencia de amenazas contra SERVIDORES SIMULADOS LOCALES (dobles de prueba).
   Validan el formato de las peticiones, el manejo de claves y la interpretación de respuestas documentadas.
   NO prueban las APIs reales: eso requiere claves reales y se verifica tras el despliegue (ver docs/CLAVES-API.md). */
const assert = require("node:assert/strict");
const http = require("http");
const t = require("./harness")("Fuentes externas (con servidores simulados locales)");
const { createSafeNet } = require("../netcheck/safenet.js");
const { createIntel } = require("../netcheck/intel.js");
const { evaluate } = require("../engine/evaluate.js");

let srv, port, safe, seen = [];
const MAL = "http://malo.example/login";
const KEYS = { GSB_API_KEY: "gsb-clave-secreta-123", VT_API_KEY: "vt-clave-secreta-456", URLHAUS_AUTH_KEY: "uh-clave-secreta-789", PHISHTANK_USERNAME: "linkguard-pruebas", PHISHTANK_APP_KEY: "pt-clave-000" };
const read = (req) => new Promise((r) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => r(d)); });
const J = (res, st, o) => { res.writeHead(st, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
const ep = () => { const b = "http://api.test:" + port; return { safebrowsing: b + "/gsb", virustotal: b + "/vt/", urlhausUrl: b + "/uh/url/", urlhausHost: b + "/uh/host/", phishtank: b + "/pt/" }; };
const mk = (env, extra) => createIntel(safe, { env, endpoints: ep(), ...(extra || {}) });

t.test("arranque del servidor simulado", async () => {
  srv = http.createServer(async (req, res) => {
    const body = await read(req); seen.push({ url: req.url, method: req.method, headers: req.headers, body });
    if (req.url.startsWith("/gsb")) {
      const j = JSON.parse(body); const u = j.threatInfo.threatEntries[0].url;
      return J(res, 200, u === MAL ? { matches: [{ threatType: "SOCIAL_ENGINEERING", platformType: "ANY_PLATFORM", threat: { url: u } }] } : {});
    }
    if (req.url.startsWith("/vt/")) {
      const id = req.url.slice(4), u = Buffer.from(id, "base64url").toString();
      if (u === MAL) return J(res, 200, { data: { attributes: { last_analysis_stats: { malicious: 7, suspicious: 1, harmless: 60, undetected: 20 }, last_analysis_date: 1765000000 } } });
      return J(res, 404, { error: { code: "NotFoundError" } });
    }
    if (req.url.startsWith("/uh/url/")) { const u = new URLSearchParams(body).get("url"); return J(res, 200, u === MAL ? { query_status: "ok", url_status: "online", threat: "malware_download", tags: ["exe"] } : { query_status: "no_results" }); }
    if (req.url.startsWith("/uh/host/")) return J(res, 200, { query_status: "no_results" });
    if (req.url.startsWith("/pt/")) { const u = new URLSearchParams(body).get("url"); return J(res, 200, { results: u === MAL ? { in_database: true, verified: true, valid: true, phish_detail_page: "https://phishtank.org/phish_detail.php?phish_id=1" } : { in_database: false } }); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); port = srv.address().port;
  safe = createSafeNet({ allowLoopbackForTests: true, resolver: async () => ["127.0.0.1"], ports: new Set([port]) });
});
t.test("sin claves: todas «no_configurado» y no se hace ninguna petición", async () => {
  seen = []; const r = await mk({}).lookup(MAL);
  for (const k of ["safebrowsing", "virustotal", "urlhaus", "phishtank"]) assert.equal(r[k].status, "no_configurado");
  assert.equal(seen.length, 0);
});
t.test("con claves: interpreta coincidencias de las cuatro fuentes", async () => {
  seen = []; const r = await mk(KEYS).lookup(MAL);
  assert.equal(r.safebrowsing.matches[0].threatType, "SOCIAL_ENGINEERING");
  assert.equal(r.virustotal.found, true); assert.equal(r.virustotal.stats.malicious, 7);
  assert.equal(r.urlhaus.urlListed, true); assert.equal(r.urlhaus.urlStatus, "online");
  assert.equal(r.phishtank.inDatabase, true); assert.equal(r.phishtank.verified, true);
  const rep = evaluate(MAL, { intel: r }); assert.ok(rep.score >= 90); assert.equal(rep.level, "critico"); assert.equal(rep.sources.length, 4);
});
t.test("URL limpia: sin coincidencias; VirusTotal sin datos = no encontrado", async () => {
  const r = await mk(KEYS).lookup("https://limpio.example/");
  assert.deepEqual(r.safebrowsing.matches, []); assert.equal(r.virustotal.found, false); assert.equal(r.urlhaus.urlListed, false); assert.equal(r.phishtank.inDatabase, false);
  const ids = evaluate("https://limpio.example/", { intel: r }).sections.flatMap((s) => s.indicators.map((i) => i.id));
  assert.ok(ids.includes("sb_limpio") && ids.includes("vt_sin_datos") && ids.includes("urlhaus_limpio") && ids.includes("phishtank_limpio"));
});
t.test("formato de peticiones: cabeceras de clave, VirusTotal solo GET, User-Agent de PhishTank", async () => {
  seen = []; await mk(KEYS, { cacheTtlMs: 1 }).lookup("https://formato.example/");
  const vt = seen.find((s) => s.url.startsWith("/vt/")); assert.equal(vt.method, "GET"); assert.equal(vt.headers["x-apikey"], KEYS.VT_API_KEY);
  assert.ok(!seen.some((s) => s.url.startsWith("/vt") && s.method === "POST"), "nunca envía URL a VirusTotal");
  const uh = seen.find((s) => s.url.startsWith("/uh/url/")); assert.equal(uh.headers["auth-key"], KEYS.URLHAUS_AUTH_KEY);
  const pt = seen.find((s) => s.url.startsWith("/pt/")); assert.equal(pt.headers["user-agent"], "phishtank/linkguard-pruebas"); assert.equal(new URLSearchParams(pt.body).get("app_key"), KEYS.PHISHTANK_APP_KEY);
  const g = seen.find((s) => s.url.startsWith("/gsb")); assert.ok(g.url.includes("key=" + KEYS.GSB_API_KEY)); assert.equal(JSON.parse(g.body).client.clientId, "linkguard");
});
t.test("caché: la segunda consulta no llama a la API", async () => {
  const intel = mk(KEYS); await intel.lookup("https://cache.example/"); seen = [];
  const r = await intel.lookup("https://cache.example/"); assert.equal(seen.length, 0); assert.equal(r.virustotal.cached, true);
});
t.test("límite por fuente: VirusTotal 4 por minuto", async () => {
  const intel = mk({ VT_API_KEY: "k-123456" }); const res = [];
  for (let i = 0; i < 6; i++) res.push(await intel.one("virustotal", "https://rl" + i + ".example/"));
  assert.equal(res.filter((r) => r.status === "ok").length, 4); assert.match(res[5].error, /límite/);
});
t.test("los errores nunca exponen la clave", async () => {
  const boom = { request: async () => { throw new Error("fallo al llamar con gsb-clave-secreta-123 y vt-clave-secreta-456"); } };
  const r = await createIntel(boom, { env: KEYS }).lookup("https://x.example/");
  const s = JSON.stringify(r); assert.ok(!s.includes("clave-secreta"), s); assert.equal(r.safebrowsing.status, "error");
});
t.test("respuesta HTTP de error o JSON inválido → error, no un resultado inventado", async () => {
  const bad = http.createServer((q, res) => { if (q.url.startsWith("/gsb")) { res.writeHead(403); return res.end("{}"); } res.writeHead(200, { "Content-Type": "application/json" }); res.end("<html>no json"); });
  await new Promise((r) => bad.listen(0, "127.0.0.1", r)); const p2 = bad.address().port, b = "http://api.test:" + p2;
  const s2 = createSafeNet({ allowLoopbackForTests: true, resolver: async () => ["127.0.0.1"], ports: new Set([p2]) });
  const r = await createIntel(s2, { env: KEYS, endpoints: { safebrowsing: b + "/gsb", virustotal: b + "/vt/", urlhausUrl: b + "/uh/url/", urlhausHost: b + "/uh/host/", phishtank: b + "/pt/" } }).lookup("https://x.example/");
  for (const k of ["safebrowsing", "virustotal", "urlhaus", "phishtank"]) assert.equal(r[k].status, "error", k);
  const rep = evaluate("https://x.example/", { intel: r }); assert.ok(rep.checks.filter((c) => c.mode === "externo").every((c) => c.status === "no_verificado"));
  bad.close();
});
t.test("cierre", async () => { srv.close(); });

module.exports = t;
if (require.main === module) t.run();
