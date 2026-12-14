"use strict";
/* Clasificación de direcciones IP. Compartido por el motor pasivo y el servicio de red (anti-SSRF).
   Una IP es «pública» solo si NO pertenece a ningún rango especial (privado, local, reservado, documentación…). */
const net = require("net");

const V4_BLOCKS = [
  ["0.0.0.0", 8, "red «esta red» (0.0.0.0/8)"], ["10.0.0.0", 8, "red privada (10.0.0.0/8)"], ["100.64.0.0", 10, "red compartida CGNAT (100.64.0.0/10)"],
  ["127.0.0.0", 8, "loopback (127.0.0.0/8)"], ["169.254.0.0", 16, "link-local / metadatos de la nube (169.254.0.0/16)"], ["172.16.0.0", 12, "red privada (172.16.0.0/12)"],
  ["192.0.0.0", 24, "asignación especial IETF (192.0.0.0/24)"], ["192.0.2.0", 24, "documentación (192.0.2.0/24)"], ["192.88.99.0", 24, "relay 6to4 (192.88.99.0/24)"],
  ["192.168.0.0", 16, "red privada (192.168.0.0/16)"], ["198.18.0.0", 15, "pruebas de rendimiento (198.18.0.0/15)"], ["198.51.100.0", 24, "documentación (198.51.100.0/24)"],
  ["203.0.113.0", 24, "documentación (203.0.113.0/24)"], ["224.0.0.0", 4, "multidifusión (224.0.0.0/4)"], ["240.0.0.0", 4, "reservada (240.0.0.0/4)"]
];
const v4ToInt = (ip) => ip.split(".").reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
const inV4 = (ip, base, bits) => bits === 0 || (v4ToInt(ip) >>> (32 - bits)) === (v4ToInt(base) >>> (32 - bits));

// Expande una IPv6 a 8 grupos de 16 bits (admite IPv4 incrustada al final).
function v6Groups(ip) {
  let s = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const m = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (m) { const n = v4ToInt(m[2]); s = m[1] + ((n >>> 16) & 0xffff).toString(16) + ":" + (n & 0xffff).toString(16); }
  const [head, tail] = s.split("::");
  const h = head ? head.split(":") : [], t = tail !== undefined ? (tail ? tail.split(":") : []) : null;
  const groups = t === null ? h : h.concat(Array(8 - h.length - t.length).fill("0"), t);
  if (groups.length !== 8) return null;
  return groups.map((g) => parseInt(g || "0", 16));
}
function classifyV6(ip) {
  const g = v6Groups(ip);
  if (!g) return { public: false, reason: "IPv6 no válida" };
  const all0 = g.every((x) => x === 0);
  if (all0) return { public: false, reason: "dirección no especificada (::)" };
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return { public: false, reason: "loopback IPv6 (::1)" };
  // IPv4 mapeada (::ffff:a.b.c.d) o compatible (::a.b.c.d): se clasifica la IPv4 incrustada.
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    const v4 = [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join(".");
    const c = classifyV4(v4); return { public: c.public, reason: c.public ? null : "IPv4 incrustada en IPv6: " + c.reason, embeddedV4: v4 };
  }
  if (g[0] === 0x64 && g[1] === 0xff9b) return { public: false, reason: "traducción NAT64 (64:ff9b::/96)" };
  if ((g[0] & 0xfe00) === 0xfc00) return { public: false, reason: "red privada IPv6 (fc00::/7)" };
  if ((g[0] & 0xffc0) === 0xfe80) return { public: false, reason: "link-local IPv6 (fe80::/10)" };
  if ((g[0] & 0xff00) === 0xff00) return { public: false, reason: "multidifusión IPv6 (ff00::/8)" };
  if (g[0] === 0x2001 && g[1] === 0x0db8) return { public: false, reason: "documentación IPv6 (2001:db8::/32)" };
  if (g[0] === 0x2002) return { public: false, reason: "6to4 (2002::/16): puede encapsular IPv4 privadas" };
  if (g[0] === 0x2001 && g[1] === 0) return { public: false, reason: "Teredo (2001::/32): puede encapsular IPv4 privadas" };
  if ((g[0] & 0xe000) !== 0x2000) return { public: false, reason: "fuera del espacio unicast global (2000::/3)" };
  return { public: true, reason: null };
}
function classifyV4(ip) {
  for (const [base, bits, label] of V4_BLOCKS) if (inV4(ip, base, bits)) return { public: false, reason: label };
  if (ip === "255.255.255.255") return { public: false, reason: "difusión (255.255.255.255)" };
  return { public: true, reason: null };
}
function classifyIp(ip) {
  const v = net.isIP(String(ip).replace(/^\[|\]$/g, ""));
  if (v === 4) return { version: 4, ...classifyV4(ip) };
  if (v === 6) return { version: 6, ...classifyV6(ip) };
  return { version: 0, public: false, reason: "no es una dirección IP" };
}
module.exports = { classifyIp, classifyV4, classifyV6 };
