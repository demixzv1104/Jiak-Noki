"use strict";
/* Conectores a fuentes de inteligencia de amenazas. Las claves llegan SOLO por variables de entorno del proceso netcheck
   (nunca al navegador, nunca a la aplicación principal, nunca al registro). Sin clave → «no_configurado» (no se inventa nada).
   VirusTotal: solo CONSULTA (GET /urls/{id}); LinkGuard nunca envía URL a analizar porque eso las haría públicas. */
const { RateLimiter } = require("../server/security.js");

const DEFAULTS = {
  safebrowsing: "https://safebrowsing.googleapis.com/v4/threatMatches:find",
  virustotal: "https://www.virustotal.com/api/v3/urls/",
  urlhausUrl: "https://urlhaus-api.abuse.ch/v1/url/",
  urlhausHost: "https://urlhaus-api.abuse.ch/v1/host/",
  phishtank: "https://checkurl.phishtank.com/checkurl/"
};
const LIMITS = { safebrowsing: [100, 60e3], virustotal: [4, 60e3], virustotalDay: [500, 864e5], urlhaus: [60, 60e3], phishtank: [30, 60e3] };

function createIntel(safe, opts = {}) {
  const env = opts.env || process.env, ep = { ...DEFAULTS, ...(opts.endpoints || {}) };
  const keys = {
    safebrowsing: env.GSB_API_KEY || "", virustotal: env.VT_API_KEY || "", urlhaus: env.URLHAUS_AUTH_KEY || "",
    phishtankUser: env.PHISHTANK_USERNAME || "", phishtankKey: env.PHISHTANK_APP_KEY || ""
  };
  const configured = { safebrowsing: !!keys.safebrowsing, virustotal: !!keys.virustotal, urlhaus: !!keys.urlhaus, phishtank: !!keys.phishtankUser };
  const limiter = new RateLimiter(opts.now ? () => opts.now().getTime() : Date.now);
  const cache = new Map(), TTL = opts.cacheTtlMs || 30 * 60e3;
  const cget = (k) => { const e = cache.get(k); if (e && e.exp > Date.now()) return e.v; cache.delete(k); return null; };
  const cset = (k, v) => { if (cache.size > 5000) cache.delete(cache.keys().next().value); cache.set(k, { v, exp: Date.now() + TTL }); };
  const json = (r) => { try { return JSON.parse(r.body); } catch (_) { throw Object.assign(new Error("respuesta no válida"), { code: "bad_response" }); } };
  const form = (o) => new URLSearchParams(o).toString();
  const post = (url, body, headers, ct) => safe.request(url, { method: "POST", body, accept: "application/json", maxBytes: 512 * 1024, timeoutMs: 8000,
    headers: { "Content-Type": ct || "application/json", "Content-Length": String(Buffer.byteLength(body)), ...headers } });
  const scrub = (msg) => { let m = String(msg || "error"); for (const k of Object.values(keys)) if (k && k.length > 3) m = m.split(k).join("[clave]"); return m.slice(0, 200); };

  const providers = {
    async safebrowsing(url) {
      const r = await post(ep.safebrowsing + "?key=" + encodeURIComponent(keys.safebrowsing), JSON.stringify({
        client: { clientId: "linkguard", clientVersion: "1.0.0" },
        threatInfo: { threatTypes: ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"], platformTypes: ["ANY_PLATFORM"], threatEntryTypes: ["URL"], threatEntries: [{ url }] } }));
      if (r.status !== 200) throw Object.assign(new Error("HTTP " + r.status), { code: "http_" + r.status });
      const j = json(r);
      return { status: "ok", matches: (j.matches || []).map((m) => ({ threatType: String(m.threatType), platformType: String(m.platformType || "") })) };
    },
    async virustotal(url) {
      if (!limiter.hit("vtd", ...LIMITS.virustotalDay)) throw Object.assign(new Error("cuota diaria de VirusTotal agotada"), { code: "quota" });
      const id = Buffer.from(url).toString("base64url");
      const r = await safe.request(ep.virustotal + id, { method: "GET", accept: "application/json", maxBytes: 1024 * 1024, timeoutMs: 8000, headers: { "x-apikey": keys.virustotal } });
      if (r.status === 404) return { status: "ok", found: false };
      if (r.status === 429) throw Object.assign(new Error("límite de VirusTotal alcanzado"), { code: "quota" });
      if (r.status !== 200) throw Object.assign(new Error("HTTP " + r.status), { code: "http_" + r.status });
      const a = (json(r).data || {}).attributes || {}, s = a.last_analysis_stats || {};
      return { status: "ok", found: true, stats: { malicious: +s.malicious || 0, suspicious: +s.suspicious || 0, harmless: +s.harmless || 0, undetected: +s.undetected || 0 },
        lastAnalysis: a.last_analysis_date ? new Date(a.last_analysis_date * 1000).toISOString().slice(0, 10) : null };
    },
    async urlhaus(url) {
      const h = { "Auth-Key": keys.urlhaus }, ct = "application/x-www-form-urlencoded";
      const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
      const [ru, rh] = await Promise.all([post(ep.urlhausUrl, form({ url }), h, ct), post(ep.urlhausHost, form({ host }), h, ct)]);
      if (ru.status !== 200 || rh.status !== 200) throw Object.assign(new Error("HTTP " + (ru.status !== 200 ? ru.status : rh.status)), { code: "http_" + (ru.status !== 200 ? ru.status : rh.status) });
      const ju = json(ru), jh = json(rh);
      const okStatus = (q) => q === "ok" || q === "no_results";
      if (!okStatus(ju.query_status) || !okStatus(jh.query_status)) throw Object.assign(new Error("URLhaus: " + (okStatus(ju.query_status) ? jh.query_status : ju.query_status)), { code: "api_error" });
      const listed = ju.query_status === "ok";
      return { status: "ok", urlListed: listed, urlStatus: listed ? String(ju.url_status || "") : null, threat: listed ? String(ju.threat || "") : null, tags: listed ? (ju.tags || []).map(String).slice(0, 10) : [],
        hostOnline: jh.query_status === "ok" ? (jh.urls || []).filter((u) => u.url_status === "online").length : 0 };
    },
    async phishtank(url) {
      const body = form({ url, format: "json", ...(keys.phishtankKey ? { app_key: keys.phishtankKey } : {}) });
      const r = await post(ep.phishtank, body, { "User-Agent": "phishtank/" + keys.phishtankUser }, "application/x-www-form-urlencoded");
      if (r.status === 509 || r.status === 429) throw Object.assign(new Error("límite de PhishTank alcanzado"), { code: "quota" });
      if (r.status !== 200) throw Object.assign(new Error("HTTP " + r.status), { code: "http_" + r.status });
      const res = (json(r).results) || {};
      return { status: "ok", inDatabase: !!res.in_database, verified: res.verified === true || res.verified === "true", valid: res.valid === true || res.valid === "true",
        detailPage: typeof res.phish_detail_page === "string" && /^https:\/\/(www\.)?phishtank\.(org|com)\//.test(res.phish_detail_page) ? res.phish_detail_page : null };
    }
  };

  async function one(name, url) {
    if (!configured[name]) return { status: "no_configurado" };
    const ck = name + "|" + url, c = cget(ck);
    if (c) return { ...c, cached: true };
    if (!limiter.hit(name, ...LIMITS[name])) return { status: "error", error: "límite de consultas de la fuente alcanzado; intenta más tarde" };
    try { const v = await providers[name](url); cset(ck, v); return v; }
    catch (e) { return { status: "error", error: scrub(e.reason || e.message) }; }
  }
  async function lookup(url) {
    const names = Object.keys(providers);
    const vals = await Promise.all(names.map((n) => one(n, url)));
    return Object.fromEntries(names.map((n, i) => [n, vals[i]]));
  }
  return { lookup, configured, one };
}
module.exports = { createIntel, DEFAULTS };
