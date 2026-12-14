"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const t = require("./harness")("Motor de análisis (pasivo, puntuación, informe)");
const { parseUrl, UrlError } = require("../engine/url.js");
const { classifyIp } = require("../engine/ip.js");
const { evaluate, textReport, score, levelOf, activeIndicators, intelIndicators } = require("../engine/evaluate.js");
const { skeleton, editDistance } = require("../engine/passive.js");
const ids = (r) => r.sections.flatMap((s) => s.indicators.map((i) => i.id));
const ev = (u, o) => evaluate(u, o);

// ---- Normalización y validación ----
t.test("normaliza esquema, mayúsculas y host", () => {
  const p = parseUrl("  HTTPS://WWW.Example.COM/Path?q=1#x ");
  assert.equal(p.href, "https://www.example.com/Path?q=1#x");
  assert.equal(p.registrable, "example.com");
  const q = parseUrl("example.com/login");
  assert.equal(q.scheme, "http"); assert.equal(q.schemeAdded, true);
});
t.test("acepta host:puerto sin esquema", () => { assert.equal(parseUrl("localhost:8080").host, "localhost"); });
for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "java\tscript:alert(1)", "data:text/html,<script>alert(1)</script>", "file:///etc/passwd", "ftp://x.com", "vbscript:msgbox", "blob:https://x.com/1", "ws://x.com"]) {
  t.test("rechaza esquema peligroso: " + JSON.stringify(bad), () => assert.throws(() => parseUrl(bad), (e) => e instanceof UrlError));
}
t.test("rechaza vacío, nulos, tipos no texto y longitud excesiva", () => {
  for (const v of ["", "   ", "http://a\u0000b.com", null, 42, {}, "http://" + "a".repeat(2050) + ".com"]) assert.throws(() => parseUrl(v), UrlError);
});
t.test("caracteres invisibles se eliminan y se señalan", () => {
  const r = ev("https://pay​pal.com");
  assert.ok(ids(r).includes("caracteres_invisibles"));
});
t.test("tabuladores/saltos ocultos se señalan", () => { assert.ok(ids(ev("https://exa\nmple.com")).includes("espacios_ocultos")); });

// ---- IP ----
t.test("clasifica rangos IPv4 privados/reservados", () => {
  for (const ip of ["10.1.2.3", "127.0.0.1", "169.254.169.254", "172.16.0.1", "192.168.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1"]) assert.equal(classifyIp(ip).public, false, ip);
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1"]) assert.equal(classifyIp(ip).public, true, ip);
});
t.test("clasifica IPv6 especiales e IPv4 incrustadas", () => {
  for (const ip of ["::1", "::", "fe80::1", "fc00::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254", "64:ff9b::a9fe:a9fe", "2002:a9fe:a9fe::1", "2001:db8::1", "ff02::1"]) assert.equal(classifyIp(ip).public, false, ip);
  assert.equal(classifyIp("2606:4700:4700::1111").public, true);
});
t.test("detecta IP disfrazada (decimal, hex, octal) apuntando a red interna", () => {
  for (const u of ["http://3232235777/", "http://0x7f.1/", "http://0177.0.0.1/", "http://2852039166/"]) {
    const r = ev(u); const I = ids(r);
    assert.ok(I.includes("ip_disfrazada"), u); assert.ok(I.includes("destino_interno"), u);
  }
});
t.test("IPv6 mapeada a loopback se marca como interna", () => { assert.ok(ids(ev("http://[::ffff:127.0.0.1]/")).includes("destino_interno")); });

// ---- Phishing ----
const phish = [
  ["http://pаypal.com/login", "imitacion_caracteres"],         // cirílico
  ["http://xn--pypal-4ve.com", "imitacion_caracteres"],
  ["https://paypa1.com", "imitacion_caracteres"],
  ["https://bbva-mx-seguridad.com/acceso", "marca_en_dominio"],
  ["https://www.paypal.com.verify-account.info/", "marca_en_subdominio"],
  ["https://paypal.com@evil.example/", "usuario_en_url"],
  ["https://mercadolibre-ofertas.shop", "marca_en_dominio"],
  ["https://banorte.secure-login.top/", "marca_en_subdominio"],
  ["https://netflx.com/billing", "error_tipografico"],
  ["https://santnader.com.mx", "error_tipografico"],
  ["https://evil.example/redirect?url=https://paypal.com.evil.xyz", "redireccion_parametro"],
  ["https://evil.example/app.exe", "archivo_ejecutable"],
  ["https://bit.ly/3xYz", "acortador"],
];
for (const [u, id] of phish) t.test("detecta " + id + " en " + u, () => assert.ok(ids(ev(u)).includes(id), ids(ev(u)).join(",")));
t.test("phishing claro alcanza nivel alto o crítico", () => {
  for (const u of ["http://pаypal.com/login", "https://paypal.com@evil.example/", "https://www.paypal.com.verify-account.info/login"]) {
    const r = ev(u); assert.ok(r.score >= 61, u + " → " + r.score);
  }
});
t.test("caso grave combinado (cirílico + http + cebo) es crítico", () => assert.equal(ev("http://pаypal.com.verify-login.xyz/login").level, "critico"));

// ---- Falsos positivos ----
for (const u of ["https://www.paypal.com/signin", "https://www.bbva.mx", "https://accounts.google.com/", "https://www.sat.gob.mx/aplicacion/login", "https://www.mercadolibre.com.mx/", "https://www.banorte.com", "https://github.com/login", "https://es.wikipedia.org/wiki/Hermosillo", "https://www.unison.mx", "https://login.microsoftonline.com/"]) {
  t.test("sin falso positivo: " + u, () => { const r = ev(u); assert.ok(r.score <= 20, u + " → " + r.score + " " + ids(r).join(",")); });
}
t.test("dominio oficial no recibe puntos por palabras de cebo", () => assert.ok(!ids(ev("https://www.paypal.com/signin/verify-account")).includes("palabras_cebo")));

// ---- Puntuación ----
t.test("límites de nivel exactos", () => {
  const m = { 0: "bajo", 20: "bajo", 21: "moderado", 40: "moderado", 41: "elevado", 60: "elevado", 61: "alto", 80: "alto", 81: "critico", 100: "critico" };
  for (const [s, l] of Object.entries(m)) assert.equal(levelOf(Number(s)).id, l, s);
});
t.test("HTTPS nunca resta puntos", () => {
  const a = ev("https://paypal-verificar.xyz/login"), b = ev("http://paypal-verificar.xyz/login");
  assert.ok(a.score >= b.score - 10 && a.score <= b.score); // solo difiere el +10 de sin_https
  assert.ok(ev("https://x.example").sections.flatMap((s) => s.indicators).every((i) => i.points >= 0));
});
t.test("tope 100 y pisos por inteligencia", () => {
  assert.equal(score([{ points: 80, confidence: 1 }, { points: 80, confidence: 1 }], []), 100);
  assert.equal(score([], [90]), 90);
});
t.test("determinista (misma entrada → mismo resultado)", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  assert.deepEqual(ev("https://bbva-seguro.top/x", { now }), ev("https://bbva-seguro.top/x", { now }));
});
t.test("comprobaciones no ejecutadas = «no_verificado», nunca «seguro»", () => {
  const r = ev("https://example.com");
  for (const c of r.checks.filter((c) => c.mode !== "pasivo")) { assert.equal(c.status, "no_verificado"); assert.ok(c.reason); }
  assert.equal(r.coverage.done, 4); assert.equal(r.coverage.total, 13);
  assert.deepEqual(r.sources, []);
});
t.test("fuente no configurada se informa como tal", () => {
  const r = ev("https://example.com", { intel: { safebrowsing: { status: "no_configurado" }, virustotal: { status: "ok", found: false }, urlhaus: { status: "error", error: "timeout" }, phishtank: { status: "ok", inDatabase: false } } });
  const c = Object.fromEntries(r.checks.map((x) => [x.id, x]));
  assert.match(c.safebrowsing.reason, /no configurada/); assert.equal(c.virustotal.status, "realizado"); assert.match(c.urlhaus.reason, /timeout/);
  assert.deepEqual(r.sources.sort(), ["PhishTank", "VirusTotal"]);
});
t.test("coincidencias de amenazas fijan pisos altos", () => {
  const sb = ev("https://example.com", { intel: { safebrowsing: { status: "ok", matches: [{ threatType: "SOCIAL_ENGINEERING" }] } } });
  assert.ok(sb.score >= 90 && sb.level === "critico");
  const vt = ev("https://example.com", { intel: { virustotal: { status: "ok", found: true, stats: { malicious: 5, harmless: 60 } } } });
  assert.ok(vt.score >= 85);
  const pt = ev("https://example.com", { intel: { phishtank: { status: "ok", inDatabase: true, verified: true, valid: true } } });
  assert.ok(pt.score >= 90);
});
t.test("indicadores activos: DNS interno, dominio nuevo, cert vencido, redirección bloqueada", () => {
  const p = parseUrl("https://nuevo.example");
  const { I } = activeIndicators({ dns: { status: "ok", resolved: [{ ip: "10.0.0.5", public: false, reason: "privada" }] }, rdap: { status: "ok", ageDays: 3, registered: "2026-12-10" },
    tls: { status: "ok", authorized: false, authorizationError: "CERT_HAS_EXPIRED", validTo: "2020-01-01" }, redirects: { status: "ok", hops: [{ status: 302, url: "https://nuevo.example" }], final: null, blocked: { url: "http://169.254.169.254/", reason: "enlace local" } }, content: { status: "ok", passwordForm: true } }, p);
  const got = I.map((i) => i.id);
  for (const id of ["dns_interno", "dominio_nuevo", "certificado_vencido", "redireccion_bloqueada", "pide_contrasena"]) assert.ok(got.includes(id), id);
});
t.test("redirección a otro sitio sospechoso se evalúa", () => {
  const r = ev("https://bit.ly/x", { active: { dns: { status: "ok", resolved: [{ ip: "1.2.3.4", public: true }], a: ["1.2.3.4"] }, rdap: { status: "skipped" }, tls: { status: "skipped" }, content: { status: "skipped" },
    redirects: { status: "ok", hops: [{ status: 301, url: "https://bit.ly/x" }], final: "http://pаypal.com/login", count: 1 } } });
  assert.ok(ids(r).includes("destino_distinto")); assert.ok(ids(r).includes("destino_final_sospechoso")); assert.ok(r.score >= 41);
});
t.test("el informe de texto contiene secciones, puntuación y advertencia", () => {
  const txt = textReport(ev("https://paypa1.com/login"));
  for (const s of ["Puntuación:", "Información del dominio", "Certificado y conexión HTTPS", "Detección de phishing", "Reputación del dominio", "Redirecciones", "Coincidencias con bases de datos de amenazas", "No verificado", "no garantiza"]) assert.ok(txt.includes(s), s);
});
t.test("utilidades: esqueleto y distancia", () => {
  assert.equal(skeleton("pаypal"), "paypal"); assert.equal(editDistance("netflix", "netflx", 3), 1); assert.equal(editDistance("santander", "santnader", 3), 1);
});

// ---- Seguridad del motor ----
t.test("el motor no importa red, DNS, procesos ni sistema de archivos (estático)", () => {
  const dir = path.join(__dirname, "..", "engine");
  for (const f of fs.readdirSync(dir)) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    assert.ok(!/require\(["'](node:)?(dns|http|https|http2|tls|child_process|fs|dgram|worker_threads|vm)["']\)/.test(src), f);
    // «net» solo se permite para sus funciones puras isIP/isIPv4/isIPv6
    const netUses = /require\(["'](node:)?net["']\)/.test(src) ? src.match(/(?<![\w."'])net\.\w+/g) || [] : [];
    assert.ok(netUses.every((u) => /^net\.isIP(v4|v6)?$/.test(u)), f + ": " + netUses.join(","));
    assert.ok(!/\b(eval|Function)\s*\(/.test(src), f + " usa eval/Function");
  }
});
t.test("el motor no abre conexiones en tiempo de ejecución", () => {
  const net = require("node:net"), dns = require("node:dns");
  const orig = [net.connect, net.createConnection, dns.lookup, dns.resolve]; let calls = 0;
  net.connect = net.createConnection = dns.lookup = dns.resolve = () => { calls++; throw new Error("red prohibida"); };
  try { for (const u of ["https://paypal.com", "http://evil.example/redirect?u=http://10.0.0.1", "https://bit.ly/x"]) ev(u); }
  finally { [net.connect, net.createConnection, dns.lookup, dns.resolve] = orig; }
  assert.equal(calls, 0);
});
t.test("sin ReDoS: entradas hostiles de 2048 caracteres < 50 ms cada una", () => {
  const hostile = ["http://" + "a-".repeat(1000) + ".com", "http://" + "a.".repeat(1000) + "com", "https://x.com/" + "%25".repeat(680), "https://x.com/?" + "a=&".repeat(680),
    "http://" + "xn--".repeat(400) + ".com", "https://x.com/" + "paypal".repeat(330), "https://" + "1.".repeat(300) + "1/", "https://x.com/" + "ааааа".repeat(400)];
  for (const h of hostile) {
    const s = h.slice(0, 2048), t0 = process.hrtime.bigint();
    try { ev(s); } catch (e) { assert.ok(e instanceof UrlError, e.message); }
    const ms = Number(process.hrtime.bigint() - t0) / 1e6; assert.ok(ms < 50, s.slice(0, 30) + " tardó " + ms + " ms");
  }
});
t.test("fuzz: 10 000 entradas aleatorias nunca lanzan errores inesperados", () => {
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const alphabet = "abcxyz019.-_:/?#[]@!$&'()*+,;=%~ аеоіρ​‮\t\nhttps://wwwpaypal";
  for (let i = 0; i < 10000; i++) {
    const len = Math.floor(rnd() * 80); let s = rnd() < 0.6 ? "https://" : "";
    for (let j = 0; j < len; j++) s += alphabet[Math.floor(rnd() * alphabet.length)];
    try { const r = ev(s); assert.ok(r.score >= 0 && r.score <= 100); } catch (e) { if (!(e instanceof UrlError)) throw new Error("Entrada " + JSON.stringify(s) + ": " + e.stack); }
  }
});
t.test("los textos del informe conservan los datos hostiles como texto (la UI los escapa)", () => {
  const r = ev("https://x.com/<script>alert(1)</script>");
  assert.ok(JSON.stringify(r).includes("%3Cscript%3E")); // el WHATWG URL ya codifica < > en la ruta
});

module.exports = t;
if (require.main === module) t.run();
