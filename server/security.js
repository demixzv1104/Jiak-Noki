"use strict";
const crypto = require("crypto");

class HttpError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code || "error"; } }
const bad = (m) => new HttpError(400, m, "validation");

/* ---------- Contraseñas: scrypt con sal propia, comparación en tiempo constante ---------- */
const SCRYPT = { N: 16384, r: 8, p: 1, len: 64 };
const scrypt = (pw, salt, o) => new Promise((res, rej) => crypto.scrypt(pw, salt, o.len, { N: o.N, r: o.r, p: o.p }, (e, k) => (e ? rej(e) : res(k))));
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16), key = await scrypt(pw, salt, SCRYPT);
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("hex"), key.toString("hex")].join("$");
}
async function verifyPassword(pw, stored) {
  const [alg, N, r, p, saltHex, keyHex] = String(stored).split("$");
  if (alg !== "scrypt") return false;
  const key = Buffer.from(keyHex, "hex"), got = await scrypt(pw, Buffer.from(saltHex, "hex"), { N: +N, r: +r, p: +p, len: key.length });
  return key.length === got.length && crypto.timingSafeEqual(key, got);
}
let DUMMY; // iguala el tiempo de respuesta cuando el correo no existe
const dummyHash = async () => (DUMMY = DUMMY || (await hashPassword("jiak-noki-dummy-password")));

/* ---------- Tokens de sesión: aleatorios, solo se guarda su hash ---------- */
const newToken = () => crypto.randomBytes(32).toString("base64url");
const hashToken = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");

/* ---------- Validación de entradas (estricta: rechaza campos desconocidos) ---------- */
const AVATARS = ["venado", "sol", "cerro", "cactus", "luna", "rio"];   // conjunto cerrado y neutro
const MODALITY_RE = /^[a-z]{3,20}$/;
function strict(obj, spec) {
  if (obj === undefined || obj === null) obj = {};
  if (typeof obj !== "object" || Array.isArray(obj)) throw bad("Cuerpo inválido");
  for (const k of Object.keys(obj)) if (!(k in spec)) throw bad("Campo no permitido: " + k);
  const out = {};
  for (const [k, fn] of Object.entries(spec)) { if (obj[k] !== undefined) out[k] = fn(obj[k]); }
  return out;
}
const V = {
  email(v) { if (typeof v !== "string") throw bad("Correo inválido"); v = v.trim().toLowerCase();
    if (v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) throw bad("Correo inválido"); return v; },
  password(v) { if (typeof v !== "string" || v.length < 10 || v.length > 128) throw bad("La contraseña debe tener entre 10 y 128 caracteres"); return v; },
  loginPassword(v) { if (typeof v !== "string" || v.length < 1 || v.length > 128) throw bad("Credenciales inválidas"); return v; },
  displayName(v) { if (typeof v !== "string") throw bad("Nombre inválido"); v = v.trim().replace(/\s+/g, " ");
    if (v.length < 3 || v.length > 20 || !/^[\p{L}\p{N}_ .-]+$/u.test(v)) throw bad("El nombre debe tener 3 a 20 letras, números o _ . -"); return v; },
  avatar(v) { if (!AVATARS.includes(v)) throw bad("Avatar no permitido"); return v; },
  modality(v) { if (typeof v !== "string" || !MODALITY_RE.test(v)) throw bad("Modalidad inválida"); return v; },
  answerText(v) { if (typeof v !== "string" || v.length > 80) throw bad("Respuesta inválida (máximo 80 caracteres)"); return v; },
  int(min, max) { return (v) => { if (!Number.isInteger(v) || v < min || v > max) throw bad("Número entero fuera de rango"); return v; }; }
};

/* ---------- Limitador de intentos (en memoria; en producción usar almacén compartido) ---------- */
class RateLimiter {
  constructor(now) { this.m = new Map(); this.now = now || Date.now; }
  hit(key, max, windowMs) { const t = this.now(); let e = this.m.get(key);
    if (!e || e.reset <= t) e = { n: 0, reset: t + windowMs }; e.n++; this.m.set(key, e); return e.n <= max; }
  blocked(key, max) { const e = this.m.get(key); return !!e && e.reset > this.now() && e.n >= max; }
  clear(key) { this.m.delete(key); }
}
module.exports = { HttpError, bad, hashPassword, verifyPassword, dummyHash, newToken, hashToken, strict, V, AVATARS, RateLimiter };
