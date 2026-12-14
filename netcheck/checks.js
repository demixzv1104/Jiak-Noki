"use strict";
/* Comprobaciones activas. Todas salen por safenet (anti-SSRF). Ninguna ejecuta código de las páginas:
   el HTML se lee como texto (máx. 128 KB) solo para detectar formularios de contraseña y meta refresh. */
const dns = require("dns"), tls = require("tls"), net = require("net");
const { parseUrl } = require("../engine/url.js");
const { NetBlocked, withTimeout } = require("./safenet.js");

const IANA_RDAP = "https://data.iana.org/rdap/dns.json";

function createChecks(safe, opts = {}) {
  const now = opts.now || (() => new Date());
  const dnsApi = opts.dns || dns.promises;
  const tlsPort = opts.tlsPort || null;   // solo pruebas: puerto TLS alternativo
  let bootstrap = opts.rdapBootstrap || null, bootAt = opts.rdapBootstrap ? Infinity : 0;   // un bootstrap inyectado (pruebas) no caduca

  async function checkDns(p) {
    if (p.ip) return { status: "skipped", reason: "La URL usa una dirección IP" };
    const host = p.host, q = (fn) => withTimeout(fn(), 4000, "dns_timeout").catch((e) => ({ err: e.code || e.message }));
    const [a, aaaa, ns, mx] = await Promise.all([q(() => dnsApi.resolve4(host)), q(() => dnsApi.resolve6(host)), q(() => dnsApi.resolveNs(p.registrable || host)), q(() => dnsApi.resolveMx(p.registrable || host))]);
    const A = Array.isArray(a) ? a : [], AAAA = Array.isArray(aaaa) ? aaaa : [];
    if (!A.length && !AAAA.length) {
      const codes = [a.err, aaaa.err];
      if (codes.every((c) => c === "ENOTFOUND" || c === "ENODATA")) return { status: "nxdomain" };
      return { status: "error", error: codes.filter(Boolean).join(", ") || "sin respuesta" };
    }
    const resolved = [...A, ...AAAA].map((ip) => ({ ip, ...safe.ipVerdict(ip) }));
    return { status: "ok", a: A, aaaa: AAAA, ns: Array.isArray(ns) ? ns.slice(0, 6) : [], mx: Array.isArray(mx) ? mx.slice(0, 4).map((m) => m.exchange) : [], resolved };
  }

  async function rdapBase(tld) {
    if (!bootstrap || (bootAt !== Infinity && now().getTime() - bootAt > 864e5)) {
      const r = await safe.request(IANA_RDAP, { accept: "application/json", maxBytes: 512 * 1024, timeoutMs: 8000 });
      if (r.status !== 200) throw new Error("bootstrap IANA HTTP " + r.status);
      bootstrap = JSON.parse(r.body); bootAt = now().getTime();
    }
    for (const [tlds, urls] of bootstrap.services || []) if (tlds.includes(tld)) return urls.find((u) => u.startsWith("https://")) || urls[0];
    return null;
  }
  async function checkRdap(p) {
    if (p.ip) return { status: "skipped", reason: "La URL usa una dirección IP" };
    const domain = p.registrable, tld = domain.split(".").pop();
    try {
      const base = await rdapBase(tld);
      if (!base) return { status: "skipped", reason: "El dominio ." + tld + " no publica servicio RDAP" };
      const r = await safe.follow(base.replace(/\/?$/, "/") + "domain/" + encodeURIComponent(domain), { accept: "application/rdap+json, application/json", maxBytes: 256 * 1024, maxHops: 3, timeoutMs: 8000 });
      if (r.blocked) return { status: "error", error: "redirección RDAP bloqueada" };
      if (!r.response) return { status: "error", error: "sin respuesta" };
      if (r.response.status === 404) return { status: "not_found" };
      if (r.response.status !== 200) return { status: "error", error: "HTTP " + r.response.status };
      const j = JSON.parse(r.response.body);
      const ev = (j.events || []).find((e) => e.eventAction === "registration");
      if (!ev || !ev.eventDate) return { status: "not_found" };
      const reg = new Date(ev.eventDate); if (isNaN(reg)) return { status: "not_found" };
      const ent = (j.entities || []).find((e) => (e.roles || []).includes("registrar"));
      const registrar = ent && ent.vcardArray && (ent.vcardArray[1] || []).find((x) => x[0] === "fn");
      return { status: "ok", registered: reg.toISOString().slice(0, 10), ageDays: Math.floor((now() - reg) / 864e5), registrar: registrar ? String(registrar[3]).slice(0, 100) : null };
    } catch (e) { return { status: "error", error: e.code || e.message }; }
  }

  async function checkTls(p) {
    if (p.scheme !== "https") return { status: "no_https" };
    let pinned;
    try { safe.checkUrl(new URL(p.href)); pinned = await safe.resolveSafe(p.host); }
    catch (e) { return e instanceof NetBlocked ? { status: "skipped", reason: e.reason } : { status: "error", error: e.code || e.message }; }
    const port = tlsPort || Number(p.port || 443), servername = p.ip ? undefined : p.host;
    return new Promise((resolve) => {
      let done = false; const fin = (v) => { if (!done) { done = true; clearTimeout(t); sock.destroy(); resolve(v); } };
      const sock = tls.connect({ host: pinned.ip, port, servername, rejectUnauthorized: false, ca: opts.ca, ALPNProtocols: ["http/1.1"] }, () => {
        const c = sock.getPeerCertificate(false) || {};
        let authorized = sock.authorized, authErr = sock.authorizationError ? String(sock.authorizationError) : null;
        if (authorized && servername) { const idErr = tls.checkServerIdentity(servername, c); if (idErr) { authorized = false; authErr = idErr.code || "ERR_TLS_CERT_ALTNAME_INVALID"; } }
        const validTo = c.valid_to ? new Date(c.valid_to) : null;
        const name = (o) => o ? [o.CN, o.O].filter(Boolean).map(String).join(" · ") : null;
        fin({ status: "ok", authorized, authorizationError: authErr, issuer: name(c.issuer), subject: name(c.subject),
          selfSigned: !!(c.issuer && c.subject && JSON.stringify(c.issuer) === JSON.stringify(c.subject)),
          validFrom: c.valid_from ? new Date(c.valid_from).toISOString().slice(0, 10) : null, validTo: validTo ? validTo.toISOString().slice(0, 10) : null,
          daysLeft: validTo ? Math.floor((validTo - now()) / 864e5) : null, san: String(c.subjectaltname || "").split(", ").filter(Boolean).slice(0, 20).map((x) => x.replace(/^DNS:/, "")),
          protocol: sock.getProtocol() });
      });
      sock.on("error", (e) => fin({ status: "error", error: e.code || e.message }));
      const t = setTimeout(() => fin({ status: "error", error: "timeout" }), 6000);
    });
  }

  async function checkHttp(p) {
    try {
      const r = await safe.follow(p.href, { method: "GET", maxBytes: 128 * 1024, onlyTypes: ["text/html", "application/xhtml"], rejectUnauthorized: false, maxHops: 5, timeoutMs: 8000 });
      const redirects = { status: "ok", hops: r.hops, count: r.hops.length, final: r.hops.length ? r.final : null, finalStatus: r.response ? r.response.status : null, blocked: r.blocked || null, truncated: !!r.truncated };
      let content = { status: "skipped", reason: "No se obtuvo una página HTML" };
      if (r.response && r.response.body) {
        const body = r.response.body;
        const passwordForm = /<input\b[^>]{0,500}\btype\s*=\s*["']?password\b/i.test(body);
        const mr = /<meta\b[^>]{0,300}http-equiv\s*=\s*["']?refresh["']?[^>]{0,300}content\s*=\s*["'][^"']{0,20}url\s*=\s*([^"'>\s]{1,500})/i.exec(body);
        let metaRefresh = null;
        if (mr) { try { metaRefresh = new URL(mr[1].replace(/^['"]|['"]$/g, ""), r.final).href.slice(0, 500); } catch (_) { metaRefresh = mr[1].slice(0, 200); } }
        content = { status: "ok", passwordForm, metaRefresh, bytes: r.response.bytes, truncated: r.response.truncated };
      } else if (r.blocked) content = { status: "skipped", reason: "Destino bloqueado por seguridad" };
      return { redirects, content };
    } catch (e) {
      if (e instanceof NetBlocked) return { redirects: { status: "ok", hops: [], count: 0, final: null, blocked: { url: p.href, reason: e.reason } }, content: { status: "skipped", reason: "Destino bloqueado por seguridad" } };
      return { redirects: { status: "error", error: e.code || e.message }, content: { status: "error", error: e.code || e.message } };
    }
  }

  async function run(urlStr) {
    const p = parseUrl(urlStr);
    if (p.ip && !safe.ipVerdict(p.ip.address).public) {
      const why = "Destino interno bloqueado por seguridad (" + p.ip.reason + ")";
      return { dns: { status: "skipped", reason: why }, rdap: { status: "skipped", reason: why }, tls: { status: "skipped", reason: why },
        redirects: { status: "ok", hops: [], count: 0, final: null, blocked: { url: p.href, reason: why } }, content: { status: "skipped", reason: why } };
    }
    const [d, rd, t, hc] = await Promise.all([checkDns(p), checkRdap(p), checkTls(p), checkHttp(p)]);
    return { dns: d, rdap: rd, tls: t, ...hc };
  }
  return { run, checkDns, checkRdap, checkTls, checkHttp };
}
module.exports = { createChecks, IANA_RDAP };
