"use strict";
const crypto = require("crypto");

class HttpError extends Error { constructor(status, message, code, extra) { super(message); this.status = status; this.code = code || "error"; this.extra = extra; } }
const bad = (m) => new HttpError(400, m, "validation");

/* Contraseñas: scrypt con sal propia y comparación en tiempo constante. */
const SCRYPT = { N: 16384, r: 8, p: 1, len: 64 };
const scrypt = (pw, salt, o) => new Promise((res, rej) => crypto.scrypt(pw, salt, o.len, { N: o.N, r: o.r, p: o.p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16), key = await scrypt(pw, salt, SCRYPT);
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("hex"), key.toString("hex")].join("$");
}
async function verifyPassword(pw, stored) {
  const [alg, N, r, p, saltHex, keyHex] = String(stored).split("$");
  if (alg !== "scrypt" || !keyHex) return false;
  const key = Buffer.from(keyHex, "hex"), got = await scrypt(pw, Buffer.from(saltHex, "hex"), { N: +N, r: +r, p: +p, len: key.length });
  return key.length === got.length && crypto.timingSafeEqual(key, got);
}
let DUMMY; // iguala el tiempo de respuesta cuando el correo no existe (evita enumerar cuentas)
const dummyHash = async () => (DUMMY = DUMMY || (await hashPassword("linkguard-dummy-password")));

/* Tokens de sesión: aleatorios (256 bits); en la base solo se guarda su SHA-256. */
const newToken = () => crypto.randomBytes(32).toString("base64url");
const hashToken = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");

/* Validación estricta: rechaza campos desconocidos y tipos inesperados. */
function strict(obj, spec) {
  if (obj === undefined || obj === null) obj = {};
  if (typeof obj !== "object" || Array.isArray(obj)) throw bad("Cuerpo inválido");
  for (const k of Object.keys(obj)) if (!Object.prototype.hasOwnProperty.call(spec, k)) throw bad("Campo no permitido: " + k);
  const out = {};
  for (const [k, fn] of Object.entries(spec)) if (obj[k] !== undefined) out[k] = fn(obj[k]);
  return out;
}
const COMMON = new Set(["1234567890", "contraseña1", "contrasena1", "password123", "qwertyuiop", "1234567890a", "administrador", "linkguard123", "0987654321", "1111111111"]);
const V = {
  email(v) { if (typeof v !== "string") throw bad("Correo inválido"); v = v.trim().toLowerCase();
    if (v.length > 254 || !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(v)) throw bad("Correo inválido"); return v; },
  password(v) {
    if (typeof v !== "string" || v.length < 10 || v.length > 128) throw bad("La contraseña debe tener entre 10 y 128 caracteres");
    if (COMMON.has(v.toLowerCase()) || /^(.)\1+$/.test(v)) throw bad("Esa contraseña es demasiado común; elige otra");
    return v;
  },
  loginPassword(v) { if (typeof v !== "string" || v.length < 1 || v.length > 128) throw bad("Credenciales inválidas"); return v; },
  displayName(v) { if (typeof v !== "string") throw bad("Nombre inválido"); v = v.trim().replace(/\s+/g, " ");
    if (v.length < 2 || v.length > 40 || !/^[\p{L}\p{N}_ .'-]+$/u.test(v)) throw bad("El nombre debe tener 2 a 40 letras, números, espacios o _ . ' -"); return v; },
  bool(v) { if (typeof v !== "boolean") throw bad("Se esperaba verdadero o falso"); return v; },
  url(v) { if (typeof v !== "string" || !v.trim()) throw bad("Escribe una URL"); if (v.length > 4096) throw bad("La URL es demasiado larga"); return v; },
  int(min, max) { return (v) => { if (!Number.isInteger(v) || v < min || v > max) throw bad("Número fuera de rango"); return v; }; },
  oneOf(list, msg) { return (v) => { if (!list.includes(v)) throw bad(msg || "Valor no permitido"); return v; }; },
  id(v) { if (typeof v !== "string" || !/^[A-Za-z0-9_-]{8,40}$/.test(v)) throw bad("Identificador inválido"); return v; }
};

/* Limitador en memoria por clave (una instancia de servidor; ver docs/SEGURIDAD.md). */
class RateLimiter {
  constructor(now) { this.m = new Map(); this.now = now || Date.now; }
  hit(key, max, windowMs) { const t = this.now(); let e = this.m.get(key);
    if (!e || e.reset <= t) e = { n: 0, reset: t + windowMs }; e.n++; this.m.set(key, e);
    if (this.m.size > 50000) for (const [k, x] of this.m) if (x.reset <= t) this.m.delete(k);
    return e.n <= max; }
  blocked(key, max) { const e = this.m.get(key); return !!e && e.reset > this.now() && e.n >= max; }
  retryAfter(key) { const e = this.m.get(key); return e ? Math.max(1, Math.ceil((e.reset - this.now()) / 1000)) : 1; }
  clear(key) { this.m.delete(key); }
}
// Oculta el correo para vistas de administración: an***@g***.com
function maskEmail(e) {
  const [u, d] = String(e).split("@"); if (!d) return "***";
  const dp = d.split("."), tld = dp.pop();
  return u.slice(0, Math.min(2, u.length)) + "***@" + dp.join(".").slice(0, 1) + "***." + tld;
}
module.exports = { HttpError, bad, hashPassword, verifyPassword, dummyHash, newToken, hashToken, strict, V, RateLimiter, maskEmail };
