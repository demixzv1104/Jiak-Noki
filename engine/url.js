"use strict";
/* Validación y normalización de URLs. Nunca contacta el enlace. Ver docs/DECISIONES.md (D-02, D-03). */
const nodeUrl = require("url");
const net = require("net");
const { MULTI_SUFFIXES, HOSTING_SUFFIXES } = require("./data.js");
const { classifyIp } = require("./ip.js");

const MAX_LEN = 2048;
class UrlError extends Error { constructor(code, message) { super(message); this.code = code; } }

const INVISIBLE_RE = /[​-‏‪-‮⁠-⁤⁦-⁩﻿­᠎]/g;   // ancho cero, bidi (RTL), guion suave…
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const ALLOWED = new Set(["http:", "https:"]);

// Separa «usuario@» sin depender del parser: el texto entre «//» y el primer «/ ? #».
const rawAuthority = (s) => { const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(s); return m ? m[1] : ""; };

function registrableOf(host) {
  if (!host || net.isIP(host.replace(/^\[|\]$/g, ""))) return { registrable: host, suffix: null, hosting: null };
  const labels = host.split(".");
  for (let i = 0; i < labels.length - 1; i++) {        // sufijo más largo primero
    const suf = labels.slice(i).join(".");
    if (HOSTING_SUFFIXES.has(suf) && i > 0) return { registrable: labels.slice(i - 1).join("."), suffix: suf, hosting: suf };
    if (MULTI_SUFFIXES.has(suf)) return { registrable: i > 0 ? labels.slice(i - 1).join(".") : host, suffix: suf, hosting: null };
  }
  return { registrable: labels.slice(-2).join("."), suffix: labels[labels.length - 1], hosting: null };
}

// Decodifica porcentaje en bucle para medir cuántas capas de codificación hay (síntoma de ofuscación).
function encodingDepth(s) {
  let depth = 0, cur = s;
  for (let i = 0; i < 4; i++) {
    if (!/%[0-9a-f]{2}/i.test(cur)) break;
    let next; try { next = decodeURIComponent(cur); } catch (_) { break; }
    if (next === cur) break;
    depth++; cur = next;
  }
  return depth;
}

function parseUrl(input) {
  if (typeof input !== "string") throw new UrlError("tipo", "La URL debe ser texto");
  if (input.length > MAX_LEN) throw new UrlError("longitud", "La URL supera " + MAX_LEN + " caracteres");
  if (input.includes("\u0000")) throw new UrlError("nulo", "La URL contiene un byte nulo");
  const signals = [];
  let s = input.trim();
  if (!s) throw new UrlError("vacia", "Escribe una URL");
  const invisible = s.match(INVISIBLE_RE);
  if (invisible) { signals.push({ id: "caracteres_invisibles", chars: [...new Set(invisible.map((c) => "U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")))] }); s = s.replace(INVISIBLE_RE, ""); }
  if (/[\t\r\n]/.test(s)) { signals.push({ id: "espacios_ocultos" }); s = s.replace(/[\t\r\n]/g, ""); }
  if (CONTROL_RE.test(s)) throw new UrlError("control", "La URL contiene caracteres de control");
  if (/\s/.test(s)) throw new UrlError("espacios", "La URL contiene espacios");

  // Esquema: «localhost:8080» o «sitio.com:443/x» no son esquemas.
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  let schemeAdded = false;
  if (m && !/^[^/:]+:\d+(?:[/?#]|$)/.test(s)) {
    const scheme = m[1].toLowerCase() + ":";
    if (!ALLOWED.has(scheme)) throw new UrlError("esquema", "Solo se analizan enlaces http y https (se recibió «" + m[1].toLowerCase() + ":»)");
    if (!/^[a-z]+:\/\//i.test(s)) throw new UrlError("formato", "La URL no tiene el formato esquema://sitio");
  } else { s = "http://" + s.replace(/^\/+/, ""); schemeAdded = true; }

  let u; try { u = new URL(s); } catch (_) { throw new UrlError("invalida", "No es una URL válida"); }
  if (!ALLOWED.has(u.protocol)) throw new UrlError("esquema", "Solo se analizan enlaces http y https");
  if (!u.hostname) throw new UrlError("sin_host", "La URL no tiene un sitio (dominio o IP)");

  const authority = rawAuthority(s), atPos = authority.lastIndexOf("@");
  const rawHost = (atPos >= 0 ? authority.slice(atPos + 1) : authority).replace(/:\d*$/, "").toLowerCase();
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  const bare = host.replace(/^\[|\]$/g, "");
  const ipVersion = net.isIP(bare);
  const ip = ipVersion ? { version: ipVersion, address: bare, ...classifyIp(bare), disguised: ipVersion === 4 && rawHost !== bare && !rawHost.startsWith("[") } : null;
  const unicodeHost = ipVersion ? host : nodeUrl.domainToUnicode(host) || host;
  const reg = registrableOf(host);
  const labels = ipVersion ? [] : host.split(".");
  const regLabels = reg.registrable && !ipVersion ? reg.registrable.split(".").length : 0;
  const params = [];
  for (const [k, v] of u.searchParams) params.push([k, v]);

  return {
    input, href: u.href, scheme: u.protocol.replace(":", ""), schemeAdded, host, unicodeHost, punycode: /(^|\.)xn--/.test(host),
    port: u.port ? Number(u.port) : null, username: u.username ? decodeSafe(u.username) : "", hasPassword: !!u.password,
    path: u.pathname, query: u.search, fragment: u.hash, params, ip, labels,
    registrable: reg.registrable, unicodeRegistrable: ipVersion ? reg.registrable : nodeUrl.domainToUnicode(reg.registrable) || reg.registrable,
    suffix: reg.suffix, hosting: reg.hosting, subdomains: labels.slice(0, Math.max(0, labels.length - regLabels)),
    encodingDepth: encodingDepth(u.pathname + u.search), length: u.href.length, signals
  };
}
const decodeSafe = (x) => { try { return decodeURIComponent(x); } catch (_) { return x; } };
// URL sin parámetros ni fragmento (para guardar en el historial sin datos sensibles).
const stripQuery = (href) => { try { const u = new URL(href); u.search = ""; u.hash = ""; u.username = ""; u.password = ""; return u.href; } catch (_) { return href; } };
module.exports = { parseUrl, stripQuery, registrableOf, UrlError, MAX_LEN };
