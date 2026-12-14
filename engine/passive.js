"use strict";
/* Motor de análisis PASIVO: examina la URL como texto. No usa red, DNS ni disco (lo verifican las pruebas). */
const { parseUrl } = require("./url.js");
const D = require("./data.js");

// Indicador: lo que se encontró, explicado para principiantes y con detalle técnico.
const ind = (id, section, status, points, confidence, title, explanation, technical, evidence) =>
  ({ id, section, status, points, confidence, title, explanation, technical, evidence: evidence == null ? null : String(evidence) });

function skeleton(s) {
  let out = "";
  for (const ch of String(s).normalize("NFKC").toLowerCase()) out += D.CONFUSABLES[ch] || ch;
  return out.replace(/rn/g, "m").replace(/vv/g, "w");
}
// Distancia de Damerau-Levenshtein (con transposición), acotada a cadenas cortas.
function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 3 || a.length > 64 || b.length > 64) return 99;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1;
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
const tokensOf = (s) => String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const SCRIPTS = ["Latin", "Cyrillic", "Greek", "Armenian", "Hebrew", "Arabic", "Han", "Hiragana", "Katakana", "Hangul", "Thai", "Georgian", "Cherokee"];
function scriptsOf(label) {
  const found = new Set();
  for (const ch of label) for (const sc of SCRIPTS) if (new RegExp("\\p{Script=" + sc + "}", "u").test(ch)) found.add(sc);
  return [...found];
}

// --- Detección de suplantación de marcas -------------------------------------------------------
function brandIndicators(p) {
  const out = [], host = p.host;
  if (p.ip) return out;
  const official = D.BRANDS.find((b) => b.domains.some((d) => host === d || host.endsWith("." + d)));
  if (official) {
    out.push(ind("dominio_oficial", "phishing", "seguro", 0, 1, "Dominio oficial de " + official.name,
      "El sitio pertenece a un dominio registrado como oficial de " + official.name + ". Esto descarta que el dominio imite a la marca, pero no garantiza que la página sea segura (por ejemplo, si redirige a otro sitio).",
      "Host «" + host + "» coincide con un dominio oficial de la lista curada de marcas.", host));
    return out;
  }
  const suffix = p.suffix && p.registrable && p.registrable.length > p.suffix.length ? p.suffix : null;
  const regLabel = suffix ? p.unicodeRegistrable.slice(0, -(suffix.length + 1)) : p.unicodeRegistrable.split(".")[0];
  const rawTokens = tokensOf(regLabel), skLabel = skeleton(regLabel), skTokens = tokensOf(skLabel);
  const subSk = p.subdomains.map((l) => tokensOf(skeleton(require("url").domainToUnicode(l) || l))).flat();
  const pathTokens = tokensOf(decodeSafe(p.path + " " + p.query));
  for (const b of D.BRANDS) {
    let best = null;
    for (const k of b.keywords) {
      const long = k.length >= 6;
      let cand = null;
      if (skTokens.includes(k) && !rawTokens.includes(k))
        cand = ind("imitacion_caracteres", "phishing", "peligroso", 65, 0.95, "Imita a " + b.name + " con caracteres parecidos",
          "El nombre del sitio está escrito para parecerse a «" + k + "» usando letras o números que se ven iguales (por ejemplo, «1» por «l» o letras de otro alfabeto). Es una técnica típica de phishing.",
          "La «silueta» del dominio (normalización de caracteres confundibles, Unicode TR39) coincide con la marca «" + k + "», pero el texto real no. Dominio registrable: " + p.registrable + ".", regLabel);
      else if (rawTokens.includes(k))
        cand = ind("marca_en_dominio", "phishing", "peligroso", 50, 0.85, "Usa el nombre de " + b.name + " sin ser su dominio oficial",
          "El dominio contiene la marca «" + b.name + "», pero no es uno de sus dominios oficiales. Los sitios falsos suelen combinar la marca con palabras como «seguridad» o «verificar».",
          "Token «" + k + "» en el dominio registrable «" + p.registrable + "». Dominios oficiales: " + b.domains.join(", ") + ".", p.registrable);
      else if (long && skLabel.includes(k))
        cand = ind("marca_contenida", "phishing", "sospechoso", 30, 0.7, "Contiene el nombre de " + b.name,
          "El nombre del sitio incluye «" + k + "» pegado a otras palabras. Puede ser una imitación o una coincidencia; revisa con cuidado.",
          "Subcadena «" + k + "» dentro de «" + regLabel + "» (no separada como palabra).", regLabel);
      else if (long) {
        const near = rawTokens.find((t) => t.length >= 4 && (() => { const d = editDistance(t, k); return d === 1 || (d === 2 && k.length >= 9); })());
        if (near) cand = ind("error_tipografico", "phishing", "peligroso", 55, 0.8, "Parece una versión mal escrita de " + b.name,
          "«" + near + "» se parece mucho a «" + k + "» (una o dos letras de diferencia). Los atacantes registran estos nombres para engañar a quien no lee con atención.",
          "Distancia de edición (Damerau-Levenshtein) entre «" + near + "» y «" + k + "»: " + editDistance(near, k) + ".", near);
      }
      const subFull = p.subdomains.join(".");
      const fullDomain = b.domains.some((d) => subFull === d || subFull.endsWith("." + d) || subFull.includes(d + "."));
      if (!cand && subSk.includes(k))
        cand = ind("marca_en_subdominio", "phishing", "peligroso", fullDomain ? 70 : 50, fullDomain ? 0.95 : 0.85, "Pone el nombre de " + b.name + " al inicio para engañar",
          "La dirección empieza con «" + k + "», pero el sitio real es «" + p.registrable + "». Lo importante es lo que está justo antes del final (.com, .mx…), no el principio.",
          "Marca en subdominio(s): " + p.subdomains.join(".") + ". Dominio registrable real: " + p.registrable + ".", p.host);
      if (!cand && k.length >= 4 && pathTokens.includes(k))
        cand = ind("marca_en_ruta", "phishing", "sospechoso", 15, 0.6, "Menciona a " + b.name + " en la ruta",
          "La marca aparece después del nombre del sitio, en la ruta o los parámetros. Eso no la convierte en un sitio de " + b.name + ".",
          "Token «" + k + "» en ruta/consulta; el dominio registrable es " + p.registrable + ".", p.path);
      if (cand && (!best || cand.points > best.points)) best = cand;
    }
    if (best) out.push({ ...best, brand: b.name });
  }
  return out;
}
const decodeSafe = (x) => { try { return decodeURIComponent(x); } catch (_) { return x; } };

// --- Análisis pasivo completo ----------------------------------------------------------------
function passiveIndicators(p, depth) {
  const I = [];
  // Conexión
  if (p.scheme === "https") I.push(ind("https", "https", "seguro", 0, 1, "Usa conexión cifrada (HTTPS)",
    "La conexión estaría cifrada. Ojo: hoy la mayoría de los sitios de phishing también usan HTTPS, así que esto NO significa que el sitio sea confiable.", "Esquema https. No resta puntos de riesgo.", "https"));
  else I.push(ind("sin_https", "https", "sospechoso", 10, 1, "No usa conexión cifrada (HTTP)",
    "Lo que escribas en esta página podría viajar sin cifrar. Nunca ingreses contraseñas ni datos bancarios en sitios sin HTTPS.",
    "Esquema http" + (p.schemeAdded ? " (no se indicó esquema; se asumió http)" : "") + ".", "http"));
  // Señales de ofuscación
  for (const s of p.signals) {
    if (s.id === "caracteres_invisibles") I.push(ind("caracteres_invisibles", "phishing", "peligroso", 40, 0.9, "Contiene caracteres invisibles",
      "La dirección tiene caracteres que no se ven en pantalla. Se usan para disfrazar enlaces o invertir el orden del texto.", "Caracteres eliminados: " + s.chars.join(", ") + ".", s.chars.join(" ")));
    if (s.id === "espacios_ocultos") I.push(ind("espacios_ocultos", "estructura", "sospechoso", 15, 0.8, "Contiene saltos de línea o tabuladores ocultos",
      "La dirección tenía saltos de línea o tabuladores que el navegador ignora. Puede ser un intento de ocultar parte del enlace.", "Caracteres \\t, \\r o \\n eliminados antes de analizar.", null));
  }
  if (p.username || p.hasPassword) {
    const fake = p.username;
    const brandLike = fake && D.BRANDS.some((b) => b.keywords.some((k) => fake.toLowerCase().includes(k)) || b.domains.some((d) => fake.toLowerCase().includes(d)));
    I.push(ind("usuario_en_url", "phishing", "peligroso", brandLike ? 70 : 40, 0.9, "Usa el truco «texto@sitio»",
      "Todo lo que está antes de «@» se ignora: el navegador va al sitio que está DESPUÉS. «" + (fake || "…") + "@" + p.host + "» te lleva a «" + p.host + "», no a «" + fake + "».",
      "La URL incluye credenciales (userinfo)" + (p.hasPassword ? " con contraseña" : "") + ". Destino real: " + p.host + ".", fake + "@" + p.host));
  }
  // IP y destinos internos
  if (p.ip) {
    I.push(ind("ip_como_dominio", "dominio", "sospechoso", 25, 0.9, "Usa una dirección IP en lugar de un nombre",
      "Los sitios legítimos casi siempre usan un nombre (como banco.com). Un número en su lugar es común en ataques porque no revela quién está detrás.", "Host IPv" + p.ip.version + ": " + p.ip.address + ".", p.ip.address));
    if (p.ip.disguised) I.push(ind("ip_disfrazada", "dominio", "peligroso", 30, 0.95, "La dirección IP está disfrazada",
      "La IP está escrita en un formato raro (por ejemplo, como un solo número o en hexadecimal) para que no se reconozca.", "Forma original distinta de la normalizada (" + p.ip.address + ").", p.ip.address));
    if (!p.ip.public) I.push(ind("destino_interno", "dominio", "peligroso", 35, 0.95, "Apunta a una red interna o especial",
      "La dirección lleva a una red privada o reservada, no a un sitio público de internet. No tiene sentido en un enlace que recibes de alguien.", "Rango: " + p.ip.reason + ".", p.ip.address));
  } else if (/^(localhost|.*\.(local|localhost|internal|lan|home|corp|intranet))$/.test(p.host)) {
    I.push(ind("destino_interno", "dominio", "peligroso", 35, 0.9, "Apunta a un nombre de red local", "Este nombre solo existe dentro de redes locales; no es un sitio público.", "Host de uso local: " + p.host + ".", p.host));
  }
  // Nombres internacionales y alfabetos mezclados
  if (!p.ip) {
    const uniLabels = p.unicodeHost.split(".");
    const mixed = uniLabels.find((l) => scriptsOf(l).length > 1);
    if (mixed) I.push(ind("mezcla_alfabetos", "phishing", "peligroso", 45, 0.9, "Mezcla letras de distintos alfabetos",
      "Una parte del nombre combina, por ejemplo, letras latinas con cirílicas que se ven iguales. Es la técnica clásica para imitar dominios conocidos.", "Etiqueta «" + mixed + "» con scripts: " + scriptsOf(mixed).join(", ") + ".", mixed));
    if (p.punycode) I.push(ind("punycode", "phishing", mixed ? "peligroso" : "sospechoso", mixed ? 0 : 10, 0.6, "Nombre con caracteres internacionales",
      "El nombre usa caracteres fuera del alfabeto básico. Es legítimo en muchos idiomas, pero también se usa para imitar marcas.", "Host en punycode: " + p.host + " → " + p.unicodeHost + ".", p.unicodeHost));
  }
  I.push(...brandIndicators(p));
  // Estructura
  if (p.port && p.port !== 80 && p.port !== 443) I.push(ind("puerto_inusual", "estructura", "sospechoso", 10, 0.7, "Usa un puerto poco común",
    "Los sitios normales no indican un número de puerto. Uno inusual puede indicar un servidor improvisado.", "Puerto " + p.port + ".", String(p.port)));
  if (p.subdomains.length >= 4) I.push(ind("muchos_subdominios", "estructura", "sospechoso", 10, 0.6, "Tiene demasiados niveles de subdominio",
    "Una dirección muy larga con muchos puntos puede esconder el sitio real al final.", p.subdomains.length + " niveles de subdominio.", p.host));
  if (!p.ip && p.host.length > 60) I.push(ind("host_largo", "estructura", "sospechoso", 5, 0.5, "Nombre de sitio muy largo", "Los nombres excesivamente largos dificultan ver el sitio real.", p.host.length + " caracteres.", p.host));
  const regLabel0 = (p.unicodeRegistrable || p.registrable || "").split(".")[0];
  if ((regLabel0.match(/-/g) || []).length >= 3) I.push(ind("muchos_guiones", "estructura", "sospechoso", 10, 0.6, "El dominio tiene muchos guiones",
    "Nombres como «banco-seguro-verificar-cuenta» son típicos de sitios fraudulentos.", "Etiqueta registrable «" + regLabel0 + "».", regLabel0));
  if (D.SHORTENERS.has(p.registrable) || D.SHORTENERS.has(p.host)) I.push(ind("acortador", "redirecciones", "sospechoso", 15, 0.8, "Es un enlace acortado: el destino real está oculto",
    "Los acortadores esconden a dónde lleva el enlace. Para saberlo hay que seguir la redirección con el análisis activo.", "Servicio acortador: " + p.registrable + ".", p.registrable));
  if (p.hosting) I.push(ind("hospedaje_compartido", "dominio", "sospechoso", 5, 0.5, "Alojado en una plataforma de hospedaje gratuito o compartido",
    "Cualquiera puede crear un sitio en estas plataformas en minutos. No es malo en sí, pero se usa mucho para páginas falsas temporales.", "Sufijo de hospedaje: " + p.hosting + ". Sitio: " + p.registrable + ".", p.hosting));
  // Redirección abierta: un parámetro contiene otra URL.
  for (const [k, v] of p.params) {
    if (!D.REDIRECT_PARAMS.includes(k.toLowerCase())) continue;
    const val = decodeSafe(v).trim();
    if (!/^(https?:)?\/\//i.test(val)) continue;
    let inner = null; try { inner = depth < 1 ? parseUrl(val.startsWith("//") ? "http:" + val : val) : null; } catch (_) {}
    if (inner && inner.registrable === p.registrable) continue;
    I.push(ind("redireccion_parametro", "redirecciones", "sospechoso", 20, 0.75, "Contiene otro enlace que podría redirigirte",
      "El parámetro «" + k + "» lleva otra dirección. Algunos sitios legítimos lo usan, pero los atacantes lo aprovechan para mandarte a un sitio falso desde un dominio confiable.",
      "Parámetro " + k + "=" + val.slice(0, 200), val.slice(0, 200)));
    if (inner) {
      const nested = passiveIndicators(inner, depth + 1).filter((x) => x.points > 0).sort((a, b) => b.points - a.points);
      if (nested.length) I.push(ind("destino_incrustado", "redirecciones", nested[0].status, Math.round(nested[0].points * 0.8), nested[0].confidence * 0.9,
        "El enlace incrustado también es sospechoso: " + nested[0].title.charAt(0).toLowerCase() + nested[0].title.slice(1),
        "La dirección escondida en el parámetro «" + k + "» presenta sus propias señales de riesgo.", "Indicadores del destino incrustado (" + inner.host + "): " + nested.map((x) => x.id).join(", ") + ".", inner.host));
    }
  }
  if (p.encodingDepth >= 2) I.push(ind("codificacion_multiple", "estructura", "sospechoso", 15, 0.7, "Usa codificación repetida para ocultar texto",
    "Parte de la dirección está codificada varias veces (%25…), una forma de esconder su contenido real.", p.encodingDepth + " capas de codificación porcentual.", null));
  if (p.length > 500) I.push(ind("url_muy_larga", "estructura", "sospechoso", 10, 0.5, "Dirección extremadamente larga", "Las direcciones enormes suelen esconder información o rastreo.", p.length + " caracteres.", null));
  else if (p.length > 200) I.push(ind("url_larga", "estructura", "sospechoso", 5, 0.4, "Dirección muy larga", "Una dirección larga dificulta ver a dónde lleva realmente.", p.length + " caracteres.", null));
  // Palabras de cebo
  const words = new Set(tokensOf(decodeSafe(p.unicodeHost + " " + p.path + " " + p.query)).map((t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "")));
  const lures = D.LURE_WORDS.filter((w) => words.has(w));
  const official = I.some((x) => x.id === "dominio_oficial");
  if (lures.length && !official) I.push(ind("palabras_cebo", "phishing", "sospechoso", lures.length >= 4 ? 15 : lures.length >= 2 ? 10 : 5, 0.5, "Usa palabras típicas de engaños",
    "Contiene palabras como «" + lures.slice(0, 3).join("», «") + "», frecuentes en mensajes que buscan que actúes con prisa. Por sí solas no prueban nada.", "Palabras detectadas: " + lures.join(", ") + ".", lures.join(", ")));
  // Archivos
  const ext = (/\.([a-z0-9]{1,5})$/i.exec(p.path) || [])[1];
  if (ext && D.EXEC_EXT.includes(ext.toLowerCase())) I.push(ind("archivo_ejecutable", "estructura", "peligroso", 25, 0.8, "Descarga un archivo ejecutable (." + ext.toLowerCase() + ")",
    "El enlace parece descargar un programa. Abrir programas de origen desconocido puede infectar tu equipo.", "Extensión en la ruta: ." + ext.toLowerCase() + ".", p.path));
  else if (ext && D.ARCHIVE_EXT.includes(ext.toLowerCase())) I.push(ind("archivo_comprimido", "estructura", "sospechoso", 10, 0.6, "Descarga un archivo comprimido (." + ext.toLowerCase() + ")",
    "Los archivos comprimidos pueden contener programas maliciosos. Ábrelos solo si esperabas recibirlos.", "Extensión en la ruta: ." + ext.toLowerCase() + ".", p.path));
  return I;
}

module.exports = { passiveIndicators, skeleton, editDistance, scriptsOf };
