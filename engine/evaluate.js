"use strict";
/* Evaluación: combina indicadores pasivos, activos y externos en un informe con puntuación 0–100.
   Funciones puras (sin red): los resultados activos/externos llegan ya obtenidos. Ver docs/DECISIONES.md (D-09 a D-12). */
const { parseUrl } = require("./url.js");
const { passiveIndicators } = require("./passive.js");
const { BRANDS } = require("./data.js");

const SECTIONS = [
  ["dominio", "Información del dominio"], ["https", "Certificado y conexión HTTPS"], ["phishing", "Detección de phishing"], ["estructura", "Estructura de la URL"],
  ["reputacion", "Reputación del dominio"], ["redirecciones", "Redirecciones"], ["amenazas", "Coincidencias con bases de datos de amenazas"]];
const CHECKS = [
  { id: "validacion", section: "estructura", mode: "pasivo", label: "Validación y normalización de la URL" },
  { id: "esquema", section: "https", mode: "pasivo", label: "Esquema de conexión (HTTP/HTTPS)" },
  { id: "suplantacion", section: "phishing", mode: "pasivo", label: "Suplantación de marcas, homoglifos y Unicode" },
  { id: "estructura", section: "estructura", mode: "pasivo", label: "IP, puertos, parámetros de redirección y archivos" },
  { id: "dns", section: "dominio", mode: "activo", label: "Resolución DNS" },
  { id: "antiguedad", section: "reputacion", mode: "activo", label: "Antigüedad del dominio (RDAP)" },
  { id: "certificado", section: "https", mode: "activo", label: "Certificado TLS" },
  { id: "redirecciones", section: "redirecciones", mode: "activo", label: "Cadena de redirecciones" },
  { id: "contenido", section: "phishing", mode: "activo", label: "Formulario de contraseña y redirección en la página (sin ejecutar código)" },
  { id: "safebrowsing", section: "amenazas", mode: "externo", label: "Google Safe Browsing" },
  { id: "virustotal", section: "reputacion", mode: "externo", label: "VirusTotal" },
  { id: "urlhaus", section: "amenazas", mode: "externo", label: "URLhaus (abuse.ch)" },
  { id: "phishtank", section: "amenazas", mode: "externo", label: "PhishTank" }];
const LEVELS = [[20, "bajo", "Riesgo bajo"], [40, "moderado", "Riesgo moderado"], [60, "elevado", "Riesgo elevado"], [80, "alto", "Riesgo alto"], [100, "critico", "Riesgo crítico"]];
const levelOf = (score) => { const l = LEVELS.find(([max]) => score <= max); return { id: l[1], label: l[2] }; };

const ind = (id, section, status, points, confidence, title, explanation, technical, evidence, extra) =>
  ({ id, section, status, points, confidence, title, explanation, technical, evidence: evidence == null ? null : String(evidence), ...(extra || {}) });

// --- Resultados del análisis activo → indicadores ------------------------------------------------
function activeIndicators(a, p) {
  const I = [], st = {};
  const unv = (id, why) => { st[id] = { status: "no_verificado", reason: why }; };
  if (!a) { ["dns", "antiguedad", "certificado", "redirecciones", "contenido"].forEach((id) => unv(id, "Requiere análisis activo (no solicitado)")); return { I, st }; }
  if (a.error) { ["dns", "antiguedad", "certificado", "redirecciones", "contenido"].forEach((id) => unv(id, a.error)); return { I, st }; }
  // DNS
  const dns = a.dns || {};
  if (dns.status === "ok") {
    st.dns = { status: "realizado" };
    const priv = (dns.resolved || []).filter((r) => !r.public);
    if (priv.length) I.push(ind("dns_interno", "dominio", "peligroso", 40, 0.95, "El dominio apunta a una red interna",
      "El nombre del sitio lleva a direcciones privadas o reservadas. Es un patrón de ataque contra redes internas (SSRF / DNS rebinding).",
      "Resoluciones no públicas: " + priv.map((r) => r.ip + " (" + r.reason + ")").join(", ") + ".", priv.map((r) => r.ip).join(", ")));
    else I.push(ind("dns_ok", "dominio", "seguro", 0, 1, "El dominio existe y apunta a direcciones públicas",
      "El nombre del sitio está registrado y funciona. Eso no indica si es confiable.",
      "A: " + (dns.a || []).join(", ") + (dns.aaaa && dns.aaaa.length ? " · AAAA: " + dns.aaaa.join(", ") : "") + (dns.ns && dns.ns.length ? " · NS: " + dns.ns.join(", ") : "") + (dns.mx && dns.mx.length ? " · MX: " + dns.mx.join(", ") : ""), (dns.a || []).join(", ")));
  } else if (dns.status === "nxdomain") {
    st.dns = { status: "realizado" };
    I.push(ind("dns_inexistente", "dominio", "sospechoso", 20, 0.8, "El dominio no existe o ya no funciona",
      "Nadie responde por ese nombre. Puede ser un enlace caducado o un dominio de un ataque que ya fue dado de baja.", "NXDOMAIN / sin registros A ni AAAA.", p.host));
  } else if (dns.status === "skipped") st.dns = { status: "no_verificado", reason: dns.reason || "No aplica" };
  else unv("dns", "Error de DNS: " + (dns.error || "desconocido"));
  // Antigüedad (RDAP)
  const r = a.rdap || {};
  if (r.status === "ok" && typeof r.ageDays === "number") {
    st.antiguedad = { status: "realizado" };
    if (r.ageDays < 30) I.push(ind("dominio_nuevo", "reputacion", "peligroso", 30, 0.8, "Dominio registrado hace muy poco (" + r.ageDays + " días)",
      "La mayoría de los sitios de phishing usan dominios recién creados que desaparecen en pocos días.", "Registro RDAP: " + r.registered + (r.registrar ? " · Registrador: " + r.registrar : "") + ".", r.registered));
    else if (r.ageDays < 180) I.push(ind("dominio_reciente", "reputacion", "sospechoso", 15, 0.7, "Dominio relativamente nuevo (" + r.ageDays + " días)",
      "El dominio tiene menos de seis meses. No es grave por sí solo, pero suma a otras señales.", "Registro RDAP: " + r.registered + ".", r.registered));
    else I.push(ind("dominio_antiguo", "reputacion", "seguro", 0, 1, "Dominio con " + Math.floor(r.ageDays / 365) + " año(s) o más de antigüedad",
      "El dominio existe desde hace tiempo. Esto reduce la probabilidad de un sitio desechable, aunque un dominio antiguo también puede ser comprometido.", "Registro RDAP: " + r.registered + (r.registrar ? " · Registrador: " + r.registrar : "") + ".", r.registered));
  } else unv("antiguedad", r.status === "skipped" ? r.reason || "No aplica" : r.status === "not_found" ? "El registro no publica la fecha de creación" : "No disponible: " + (r.error || r.status || "sin datos"));
  // Certificado
  const t = a.tls || {};
  if (t.status === "ok") {
    st.certificado = { status: "realizado" };
    const e = String(t.authorizationError || "");
    if (t.authorized) I.push(ind("certificado_valido", "https", "seguro", 0, 1, "Certificado válido",
      "El certificado de seguridad es válido para este sitio. Solo confirma que la conexión está cifrada, no que el sitio sea honesto.",
      "Emisor: " + (t.issuer || "?") + " · Válido hasta " + t.validTo + " (" + t.daysLeft + " días) · " + (t.protocol || ""), t.issuer));
    else if (/EXPIRED/i.test(e)) I.push(ind("certificado_vencido", "https", "peligroso", 25, 0.9, "Certificado vencido", "El certificado de seguridad ya caducó. Un sitio legítimo bien mantenido no tiene este problema.", e + " · Venció: " + t.validTo + ".", t.validTo));
    else if (/ALTNAME|HOSTNAME|IP: /i.test(e)) I.push(ind("certificado_otro_sitio", "https", "peligroso", 30, 0.9, "El certificado es de otro sitio", "El certificado no corresponde a este nombre. Puede ser una suplantación o un error grave de configuración.", e + " · Nombres del certificado: " + (t.san || []).join(", "), (t.san || []).join(", ")));
    else if (t.selfSigned || /SELF_SIGNED/i.test(e)) I.push(ind("certificado_autofirmado", "https", "peligroso", 25, 0.85, "Certificado autofirmado", "El certificado no lo emitió una autoridad reconocida: cualquiera puede crearlo.", e || "Emisor = sujeto.", t.issuer));
    else I.push(ind("certificado_invalido", "https", "sospechoso", 20, 0.8, "El certificado no es de confianza", "El navegador mostraría una advertencia de seguridad para este sitio.", e, t.issuer));
  } else if (t.status === "no_https") { st.certificado = { status: "no_verificado", reason: "El enlace no usa HTTPS" }; }
  else unv("certificado", t.status === "skipped" ? t.reason || "No aplica" : "No se pudo obtener: " + (t.error || t.status || "sin datos"));
  // Redirecciones
  const rd = a.redirects || {};
  if (rd.status === "ok") {
    st.redirecciones = { status: "realizado" };
    const hops = rd.hops || [];
    if (rd.blocked) I.push(ind("redireccion_bloqueada", "redirecciones", "peligroso", 45, 0.9, "Redirige a un destino bloqueado",
      "El enlace intenta mandarte a una red interna o a un tipo de dirección no permitido. LinkGuard detuvo el seguimiento.", "Destino bloqueado: " + rd.blocked.url + " (" + rd.blocked.reason + ").", rd.blocked.url));
    if (rd.truncated) I.push(ind("redirecciones_excesivas", "redirecciones", "sospechoso", 20, 0.8, "Demasiadas redirecciones", "El enlace salta de un sitio a otro demasiadas veces, algo típico para evadir detectores.", "Se alcanzó el máximo de " + hops.length + " saltos.", null));
    else if (rd.count >= 3) I.push(ind("muchas_redirecciones", "redirecciones", "sospechoso", 10, 0.6, rd.count + " redirecciones", "El enlace pasa por varios sitios antes de llegar a su destino.", hops.map((h) => h.status + " " + h.url).join(" → "), null));
    let finalP = null; try { finalP = rd.final ? parseUrl(rd.final) : null; } catch (_) {}
    if (finalP && finalP.registrable !== p.registrable) {
      I.push(ind("destino_distinto", "redirecciones", "sospechoso", 15, 0.7, "Te lleva a otro sitio: " + finalP.registrable,
        "El enlace no se queda en «" + p.registrable + "»: termina en «" + finalP.registrable + "». Revisa si ese destino es el que esperabas.", "Cadena: " + hops.map((h) => h.status + " " + h.url).join(" → ") + " → " + rd.final, rd.final));
      const nested = passiveIndicators(finalP, 1).filter((x) => x.points > 0).sort((x, y) => y.points - x.points);
      if (nested.length) I.push(ind("destino_final_sospechoso", "redirecciones", nested[0].status, Math.round(nested[0].points * 0.9), nested[0].confidence,
        "El destino final es sospechoso: " + nested[0].title.charAt(0).toLowerCase() + nested[0].title.slice(1), nested[0].explanation,
        "Indicadores del destino final (" + finalP.host + "): " + nested.map((x) => x.id).join(", ") + ".", finalP.host));
    }
    if (finalP && p.scheme === "https" && finalP.scheme === "http") I.push(ind("degradacion_http", "https", "sospechoso", 15, 0.8, "Pasa de conexión cifrada a no cifrada", "El enlace empieza con HTTPS pero termina en una página sin cifrar.", "Destino final: " + rd.final, rd.final));
    if (!rd.blocked && !rd.truncated && !hops.length) I.push(ind("sin_redirecciones", "redirecciones", "seguro", 0, 1, "Sin redirecciones", "El enlace lleva directamente al sitio indicado.", "Respuesta directa: HTTP " + (rd.finalStatus || "?"), null));
  } else unv("redirecciones", rd.status === "skipped" ? rd.reason || "No aplica" : "No se pudo seguir: " + (rd.error || rd.status || "sin datos"));
  // Contenido (sin ejecutar código)
  const c = a.content || {};
  if (c.status === "ok") {
    st.contenido = { status: "realizado" };
    const host = (rd.final ? (() => { try { return parseUrl(rd.final).host; } catch (_) { return p.host; } })() : p.host);
    const official = BRANDS.some((b) => b.domains.some((d) => host === d || host.endsWith("." + d)));
    if (c.passwordForm && !official) I.push(ind("pide_contrasena", "phishing", "sospechoso", 20, 0.7, "La página pide una contraseña",
      "La página tiene un campo de contraseña. Si llegaste por un mensaje o correo, no escribas tus datos: entra al sitio oficial escribiendo su dirección tú mismo.", "Se encontró <input type=\"password\"> en los primeros " + (c.bytes || "?") + " bytes del HTML (sin ejecutar código).", null));
    if (c.metaRefresh) I.push(ind("redireccion_html", "redirecciones", "sospechoso", 10, 0.6, "La página redirige automáticamente", "La página tiene una instrucción para llevarte a otra dirección después de cargar.", "<meta http-equiv=\"refresh\"> → " + c.metaRefresh, c.metaRefresh));
  } else unv("contenido", c.status === "skipped" ? c.reason || "No aplica" : "No se pudo revisar: " + (c.error || c.status || "sin datos"));
  return { I, st };
}

// --- Fuentes externas → indicadores ------------------------------------------------------------
function intelIndicators(x) {
  const I = [], st = {}, floors = [];
  const set = (id, r) => {
    if (!r || r.status === "no_solicitado") return (st[id] = { status: "no_verificado", reason: "Requiere análisis activo (no solicitado)" });
    if (r.status === "no_configurado") return (st[id] = { status: "no_verificado", reason: "Fuente no configurada en este servidor" });
    if (r.status !== "ok") return (st[id] = { status: "no_verificado", reason: "No disponible: " + (r.error || r.status) });
    st[id] = { status: "realizado", cached: !!r.cached };
  };
  ["safebrowsing", "virustotal", "urlhaus", "phishtank"].forEach((id) => set(id, x && x[id]));
  const sb = x && x.safebrowsing;
  if (sb && sb.status === "ok") {
    if (sb.matches && sb.matches.length) { floors.push(90); I.push(ind("sb_coincidencia", "amenazas", "peligroso", 0, 1, "Google Safe Browsing lo marca como peligroso", "Google tiene este enlace registrado como amenaza. No lo abras.", "Tipos: " + [...new Set(sb.matches.map((m) => m.threatType))].join(", ") + ".", null, { source: "Google Safe Browsing" })); }
    else I.push(ind("sb_limpio", "amenazas", "seguro", 0, 1, "Sin coincidencias en Google Safe Browsing", "Google no tiene este enlace en su lista de amenazas. Los sitios nuevos pueden no estar aún.", "threatMatches:find sin coincidencias.", null, { source: "Google Safe Browsing" }));
  }
  const vt = x && x.virustotal;
  if (vt && vt.status === "ok") {
    if (!vt.found) I.push(ind("vt_sin_datos", "reputacion", "no_verificado", 0, 0, "VirusTotal no tiene análisis de este enlace", "Nadie lo ha enviado antes a VirusTotal. LinkGuard no lo envía para no hacerlo público.", "GET /api/v3/urls/{id} → 404.", null, { source: "VirusTotal" }));
    else {
      const s = vt.stats || {}, mal = s.malicious || 0, sus = s.suspicious || 0, tot = (s.malicious || 0) + (s.suspicious || 0) + (s.harmless || 0) + (s.undetected || 0);
      const tech = "Motores: maliciosos " + mal + ", sospechosos " + sus + ", inofensivos " + (s.harmless || 0) + ", sin detección " + (s.undetected || 0) + " (total " + tot + ")" + (vt.lastAnalysis ? " · Último análisis: " + vt.lastAnalysis : "") + ".";
      if (mal >= 3) { floors.push(85); I.push(ind("vt_malicioso", "reputacion", "peligroso", 0, 1, mal + " motores de VirusTotal lo marcan como malicioso", "Varios antivirus coinciden en que este enlace es peligroso.", tech, null, { source: "VirusTotal" })); }
      else if (mal >= 1) I.push(ind("vt_alguna_deteccion", "reputacion", "sospechoso", 30, 0.7, mal + " motor(es) de VirusTotal lo marcan como malicioso", "Pocos motores lo detectan: puede ser un falso positivo o una amenaza nueva.", tech, null, { source: "VirusTotal" }));
      else if (sus >= 1) I.push(ind("vt_sospechoso", "reputacion", "sospechoso", 10, 0.6, "VirusTotal lo considera sospechoso", "Algunos motores tienen dudas sobre este enlace.", tech, null, { source: "VirusTotal" }));
      else I.push(ind("vt_limpio", "reputacion", "seguro", 0, 1, "Ningún motor de VirusTotal lo detecta", "Los antivirus consultados no encontraron problemas en su último análisis.", tech, null, { source: "VirusTotal" }));
    }
  }
  const uh = x && x.urlhaus;
  if (uh && uh.status === "ok") {
    if (uh.urlListed && uh.urlStatus === "online") { floors.push(90); I.push(ind("urlhaus_activo", "amenazas", "peligroso", 0, 1, "URLhaus: distribuye malware actualmente", "Este enlace está registrado como fuente activa de software malicioso.", "url_status=online · amenaza: " + (uh.threat || "?") + (uh.tags && uh.tags.length ? " · etiquetas: " + uh.tags.join(", ") : ""), null, { source: "URLhaus" })); }
    else if (uh.urlListed) I.push(ind("urlhaus_historico", "amenazas", "sospechoso", 35, 0.8, "URLhaus: distribuyó malware en el pasado", "El enlace estuvo registrado como fuente de malware; ahora aparece inactivo.", "url_status=" + uh.urlStatus + " · amenaza: " + (uh.threat || "?"), null, { source: "URLhaus" }));
    if (!uh.urlListed && uh.hostOnline > 0) { floors.push(75); I.push(ind("urlhaus_host", "amenazas", "peligroso", 0, 1, "URLhaus: este sitio aloja malware activo", "Otras direcciones de este mismo sitio distribuyen malware en este momento.", uh.hostOnline + " URL(s) activas en el host.", null, { source: "URLhaus" })); }
    if (!uh.urlListed && !uh.hostOnline) I.push(ind("urlhaus_limpio", "amenazas", "seguro", 0, 1, "Sin registros en URLhaus", "La base de malware de abuse.ch no tiene este enlace ni sitio activo.", "query_status=no_results.", null, { source: "URLhaus" }));
  }
  const pt = x && x.phishtank;
  if (pt && pt.status === "ok") {
    if (pt.inDatabase && pt.verified && pt.valid) { floors.push(90); I.push(ind("phishtank_confirmado", "amenazas", "peligroso", 0, 1, "PhishTank: phishing confirmado", "La comunidad de PhishTank verificó que este enlace es phishing.", "in_database=true, verified=true, valid=true" + (pt.detailPage ? " · " + pt.detailPage : ""), null, { source: "PhishTank" })); }
    else if (pt.inDatabase) I.push(ind("phishtank_reportado", "amenazas", "sospechoso", 30, 0.7, "PhishTank: reportado como phishing (sin confirmar)", "Alguien lo reportó, pero aún no se verifica.", "in_database=true, verified=" + pt.verified, null, { source: "PhishTank" }));
    else I.push(ind("phishtank_limpio", "amenazas", "seguro", 0, 1, "Sin registros en PhishTank", "No aparece en la base comunitaria de phishing.", "in_database=false.", null, { source: "PhishTank" }));
  }
  return { I, st, floors };
}

// --- Puntuación ------------------------------------------------------------------------------
// Suma de puntos × certeza, con tope 100. Las coincidencias en listas de amenazas fijan un mínimo (piso).
function score(indicators, floors) {
  const raw = indicators.reduce((acc, i) => acc + (i.points || 0) * (i.confidence == null ? 1 : i.confidence), 0);
  const base = Math.min(100, Math.round(raw));
  return Math.max(base, ...(floors || []), 0);
}

const SUMMARY = {
  bajo: "No encontramos señales de riesgo importantes en las comprobaciones realizadas. Aun así, ningún análisis garantiza que un enlace sea seguro.",
  moderado: "Encontramos algunas señales que conviene revisar. No es necesariamente peligroso, pero ten cuidado, sobre todo si te piden datos.",
  elevado: "Encontramos varias señales de riesgo. Te recomendamos no ingresar datos personales ni contraseñas en este sitio.",
  alto: "Este enlace tiene características típicas de sitios fraudulentos o maliciosos. Evita abrirlo.",
  critico: "Este enlace es muy probablemente peligroso. No lo abras ni compartas tus datos."
};
const ADVICE = {
  bajo: ["Si el enlace te pide datos, confirma que llegaste por un medio oficial.", "Revisa que el nombre del sitio sea exactamente el que esperas."],
  moderado: ["No ingreses contraseñas ni datos bancarios si llegaste por un mensaje o correo.", "Si dice ser de una empresa, entra escribiendo tú mismo su dirección oficial."],
  elevado: ["No ingreses contraseñas, códigos ni datos bancarios.", "Si dice ser de tu banco o de una empresa, comunícate por su canal oficial.", "Ejecuta el análisis activo si aún no lo hiciste, para obtener más evidencia."],
  alto: ["No abras el enlace.", "Si ya ingresaste datos, cambia tu contraseña de inmediato y avisa a tu banco o al servicio afectado.", "Reporta el mensaje como fraude."],
  critico: ["No abras el enlace ni lo compartas.", "Si ya ingresaste datos, cambia tus contraseñas y contacta a tu banco de inmediato.", "Reporta el mensaje como phishing."]
};

// Informe completo. mode: «pasivo» o «activo». active/intel: resultados ya obtenidos (o null).
function evaluate(input, opts) {
  const o = opts || {};
  const p = parseUrl(input);
  const passive = passiveIndicators(p, 0);
  const act = activeIndicators(o.active || null, p);
  const intel = intelIndicators(o.intel || null);
  const indicators = passive.concat(act.I, intel.I);
  const s = score(indicators, intel.floors), lv = levelOf(s);
  const checkStatus = { validacion: { status: "realizado" }, esquema: { status: "realizado" }, suplantacion: { status: p.ip ? "no_verificado" : "realizado", reason: p.ip ? "No aplica a direcciones IP" : undefined },
    estructura: { status: "realizado" }, ...act.st, ...intel.st };
  const checks = CHECKS.map((c) => ({ ...c, ...(checkStatus[c.id] || { status: "no_verificado", reason: "No disponible" }) }));
  const done = checks.filter((c) => c.status === "realizado").length;
  const sections = SECTIONS.map(([id, title]) => {
    const items = indicators.filter((i) => i.section === id);
    const worst = items.some((i) => i.status === "peligroso") ? "peligroso" : items.some((i) => i.status === "sospechoso") ? "sospechoso" : items.some((i) => i.status === "seguro") ? "seguro" : "no_verificado";
    return { id, title, status: worst, indicators: items, checks: checks.filter((c) => c.section === id) };
  });
  const reasons = indicators.filter((i) => i.points > 0 || i.status === "peligroso").sort((a, b) => (b.points * b.confidence) - (a.points * a.confidence)).slice(0, 4).map((i) => i.title);
  return {
    version: 1, analyzedAt: (o.now || new Date()).toISOString(), mode: o.active || o.intel ? "activo" : "pasivo",
    url: { input: p.input, normalized: p.href, host: p.host, unicodeHost: p.unicodeHost, registrable: p.registrable, unicodeRegistrable: p.unicodeRegistrable, scheme: p.scheme, ip: p.ip ? p.ip.address : null },
    score: s, level: lv.id, levelLabel: lv.label, floors: intel.floors,
    coverage: { done, total: checks.length },
    summary: SUMMARY[lv.id], reasons, advice: ADVICE[lv.id],
    sections, checks,
    sources: checks.filter((c) => c.mode === "externo" && c.status === "realizado").map((c) => c.label),
    disclaimer: "LinkGuard estima el riesgo con la evidencia disponible. Un resultado bajo no garantiza que el enlace sea seguro, y las comprobaciones «No verificado» no se cuentan como seguras."
  };
}

// Informe en texto plano (para copiar). Incluye resumen para principiantes y detalle técnico.
function textReport(r) {
  const L = [], st = { seguro: "Seguro", sospechoso: "Sospechoso", peligroso: "Peligroso", no_verificado: "No verificado", realizado: "Realizada" };
  L.push("INFORME DE SEGURIDAD — LinkGuard", "URL analizada: " + r.url.normalized, "Sitio: " + r.url.unicodeHost + (r.url.unicodeHost !== r.url.host ? " (" + r.url.host + ")" : ""),
    "Fecha: " + r.analyzedAt + " · Modo: " + r.mode, "", "Puntuación: " + r.score + "/100 — " + r.levelLabel, "Comprobaciones realizadas: " + r.coverage.done + " de " + r.coverage.total, "", r.summary);
  if (r.reasons.length) L.push("", "Motivos principales:", ...r.reasons.map((x) => "  • " + x));
  L.push("", "Recomendaciones:", ...r.advice.map((x) => "  • " + x));
  for (const s of r.sections) {
    L.push("", "== " + s.title + " ==");
    for (const i of s.indicators) L.push("  [" + st[i.status] + "] " + i.title, "      " + i.technical);
    for (const c of s.checks.filter((c) => c.status !== "realizado")) L.push("  [No verificado] " + c.label + (c.reason ? " — " + c.reason : ""));
    if (!s.indicators.length && !s.checks.some((c) => c.status !== "realizado")) L.push("  Sin hallazgos.");
  }
  L.push("", "Fuentes consultadas: " + (r.sources.length ? r.sources.join(", ") : "ninguna fuente externa"), "", r.disclaimer);
  return L.join("\n");
}

module.exports = { evaluate, textReport, score, levelOf, activeIndicators, intelIndicators, CHECKS, SECTIONS, LEVELS };
