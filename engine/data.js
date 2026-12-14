"use strict";
/* Datos de referencia del motor pasivo. Listas CURADAS y ampliables; ver docs/DECISIONES.md (D-04 a D-08).
   Ninguna de estas listas se usa para «aprobar» un enlace: solo para detectar señales. */

// Marcas frecuentemente suplantadas y sus dominios OFICIALES (registrables). keywords: cómo aparece la marca en un dominio.
const BRANDS = [
  { name: "PayPal", keywords: ["paypal"], domains: ["paypal.com", "paypal.me", "paypal-community.com", "paypalobjects.com"] },
  { name: "Microsoft", keywords: ["microsoft", "outlook", "office365", "hotmail", "onedrive", "sharepoint"], domains: ["microsoft.com", "live.com", "outlook.com", "office.com", "office365.com", "microsoftonline.com", "sharepoint.com", "onedrive.com", "hotmail.com", "xbox.com", "bing.com", "azure.com", "msn.com"] },
  { name: "Google", keywords: ["google", "gmail"], domains: ["google.com", "google.com.mx", "gmail.com", "youtube.com", "googleapis.com", "gstatic.com", "withgoogle.com"] },
  { name: "Apple", keywords: ["apple", "icloud", "itunes"], domains: ["apple.com", "icloud.com", "itunes.com", "apple.com.mx"] },
  { name: "Amazon", keywords: ["amazon"], domains: ["amazon.com", "amazon.com.mx", "amazon.es", "amazon.co.uk", "amazonaws.com", "primevideo.com"] },
  { name: "Netflix", keywords: ["netflix"], domains: ["netflix.com"] },
  { name: "Facebook", keywords: ["facebook"], domains: ["facebook.com", "fb.com", "meta.com", "messenger.com", "fbcdn.net"] },
  { name: "Instagram", keywords: ["instagram"], domains: ["instagram.com"] },
  { name: "WhatsApp", keywords: ["whatsapp"], domains: ["whatsapp.com", "whatsapp.net", "wa.me"] },
  { name: "Mercado Libre", keywords: ["mercadolibre", "mercadopago"], domains: ["mercadolibre.com.mx", "mercadolibre.com", "mercadopago.com.mx", "mercadopago.com", "mercadolivre.com.br"] },
  { name: "BBVA", keywords: ["bbva"], domains: ["bbva.mx", "bbva.com", "bbva.es"] },
  { name: "Banorte", keywords: ["banorte"], domains: ["banorte.com"] },
  { name: "Santander", keywords: ["santander"], domains: ["santander.com.mx", "santander.com", "santander.es"] },
  { name: "Banamex", keywords: ["banamex", "citibanamex"], domains: ["banamex.com", "citibanamex.com"] },
  { name: "HSBC", keywords: ["hsbc"], domains: ["hsbc.com.mx", "hsbc.com"] },
  { name: "Banco Azteca", keywords: ["bancoazteca"], domains: ["bancoazteca.com.mx"] },
  { name: "Scotiabank", keywords: ["scotiabank"], domains: ["scotiabank.com.mx", "scotiabank.com"] },
  { name: "Inbursa", keywords: ["inbursa"], domains: ["inbursa.com"] },
  { name: "BanCoppel", keywords: ["bancoppel"], domains: ["bancoppel.com"] },
  { name: "SAT", keywords: ["sat"], domains: ["sat.gob.mx"] },
  { name: "IMSS", keywords: ["imss"], domains: ["imss.gob.mx"] },
  { name: "Infonavit", keywords: ["infonavit"], domains: ["infonavit.org.mx"] },
  { name: "CFE", keywords: ["cfe"], domains: ["cfe.mx", "cfe.gob.mx"] },
  { name: "Telcel", keywords: ["telcel"], domains: ["telcel.com"] },
  { name: "Coppel", keywords: ["coppel"], domains: ["coppel.com"] },
  { name: "Liverpool", keywords: ["liverpool"], domains: ["liverpool.com.mx"] },
  { name: "Walmart", keywords: ["walmart"], domains: ["walmart.com.mx", "walmart.com"] },
  { name: "DHL", keywords: ["dhl"], domains: ["dhl.com", "dhl.com.mx", "dhl.de"] },
  { name: "FedEx", keywords: ["fedex"], domains: ["fedex.com"] },
  { name: "Correos de México", keywords: ["correosdemexico"], domains: ["correosdemexico.gob.mx"] },
  { name: "Spotify", keywords: ["spotify"], domains: ["spotify.com"] },
  { name: "LinkedIn", keywords: ["linkedin"], domains: ["linkedin.com", "lnkd.in"] },
  { name: "X (Twitter)", keywords: ["twitter"], domains: ["twitter.com", "x.com", "t.co"] },
  { name: "TikTok", keywords: ["tiktok"], domains: ["tiktok.com"] },
  { name: "Binance", keywords: ["binance"], domains: ["binance.com"] },
  { name: "Coinbase", keywords: ["coinbase"], domains: ["coinbase.com"] },
  { name: "Steam", keywords: ["steampowered", "steamcommunity"], domains: ["steampowered.com", "steamcommunity.com"] },
  { name: "Roblox", keywords: ["roblox"], domains: ["roblox.com"] },
  { name: "Uber", keywords: ["uber"], domains: ["uber.com"] },
  { name: "Disney+", keywords: ["disneyplus"], domains: ["disneyplus.com"] }
];

// Sufijos públicos de varios niveles (subconjunto de la Public Suffix List). Sin esta lista, «banco.com.mx» parecería el dominio «com.mx».
// Incluye plataformas de hospedaje donde cada cliente tiene su propio subdominio (sufijos «privados» de la PSL).
const MULTI_SUFFIXES = new Set(["com.mx", "org.mx", "gob.mx", "edu.mx", "net.mx", "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "com.br", "gov.br", "org.br", "net.br",
  "com.ar", "gob.ar", "org.ar", "com.co", "gov.co", "edu.co", "com.au", "net.au", "org.au", "gov.au", "co.jp", "ne.jp", "or.jp", "ac.jp", "com.cn", "net.cn", "co.in", "gov.in",
  "co.za", "com.es", "gob.es", "org.es", "com.pe", "gob.pe", "com.ve", "com.ec", "com.gt", "com.uy", "com.py", "com.bo", "com.do", "com.sv", "com.hn", "com.ni", "com.pa",
  "co.cr", "com.tr", "co.nz", "co.kr", "com.sg", "com.hk", "com.tw", "com.my", "co.id", "com.ph", "com.vn", "co.il", "com.pl", "co.at", "com.cl", "gob.cl"]);
const HOSTING_SUFFIXES = new Set(["github.io", "gitlab.io", "netlify.app", "vercel.app", "pages.dev", "workers.dev", "herokuapp.com", "firebaseapp.com", "web.app",
  "appspot.com", "blogspot.com", "wordpress.com", "wixsite.com", "weebly.com", "glitch.me", "onrender.com", "azurewebsites.net", "cloudfront.net", "s3.amazonaws.com",
  "blob.core.windows.net", "ngrok.io", "ngrok-free.app", "trycloudflare.com", "duckdns.org", "000webhostapp.com", "replit.app", "repl.co", "surge.sh", "fly.dev", "r2.dev",
  "myshopify.com", "square.site", "godaddysites.com", "webflow.io", "framer.app", "carrd.co", "sites.google.com"]);

// Acortadores: ocultan el destino real (que solo el análisis activo puede revelar).
const SHORTENERS = new Set(["bit.ly", "bitly.com", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "rebrand.ly", "cutt.ly", "shorturl.at", "rb.gy", "t.ly",
  "s.id", "v.gd", "tiny.cc", "x.gd", "qrco.de", "short.gy", "bl.ink", "tr.ee", "u.to", "clck.ru", "shorte.st", "adf.ly", "lnkd.in", "trib.al", "dlvr.it", "surl.li", "acortar.link"]);

// Palabras de cebo frecuentes en campañas de phishing (en español e inglés). Peso bajo: solo suman en combinación.
const LURE_WORDS = ["login", "signin", "logon", "verify", "verificar", "verificacion", "validar", "validacion", "account", "cuenta", "update", "actualizar",
  "actualizacion", "secure", "seguridad", "banking", "banca", "password", "contrasena", "wallet", "billetera", "confirm", "confirmar", "suspend", "suspendida",
  "bloqueada", "bloqueo", "unlock", "desbloquear", "recover", "recuperar", "reembolso", "refund", "premio", "ganador", "gift", "regalo", "payment", "factura",
  "invoice", "soporte", "support", "webscr", "aclaracion", "devolucion", "paquete", "entrega", "multa", "adeudo"];

// Parámetros que suelen llevar otra URL (redirección abierta).
const REDIRECT_PARAMS = ["url", "u", "redirect", "redirect_uri", "redirect_url", "redir", "next", "return", "returnurl", "return_url", "returnto", "goto", "go", "target",
  "dest", "destination", "continue", "out", "link", "to", "r", "forward", "callback", "q"];

// Extensiones de archivos ejecutables o comprimidos.
const EXEC_EXT = ["exe", "scr", "msi", "bat", "cmd", "vbs", "vbe", "jar", "apk", "ps1", "hta", "lnk", "iso", "img", "dmg", "pkg", "com", "pif", "wsf", "cpl", "xll", "msix", "appx"];
const ARCHIVE_EXT = ["zip", "rar", "7z", "gz", "tar", "cab", "ace"];

// Caracteres confundibles (subconjunto de Unicode TR39 «confusables.txt»): carácter → equivalente latino que imita.
const CONFUSABLES = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "һ": "h", "ӏ": "l", "ɡ": "g", "ԛ": "q", "ԝ": "w", "ь": "b", "к": "k",
  "м": "m", "т": "t", "н": "h", "в": "b", "г": "r", "п": "n", "ү": "y", "ѵ": "v", "ɩ": "i", "ı": "i",
  "ο": "o", "α": "a", "ν": "v", "ρ": "p", "τ": "t", "ι": "i", "κ": "k", "υ": "u", "χ": "x", "ε": "e", "β": "b", "η": "n", "μ": "u", "ω": "w",
  "Ꭺ": "a", "ᴀ": "a", "ʟ": "l", "ɑ": "a", "ɢ": "g", "ɴ": "n", "ʀ": "r", "ᴏ": "o", "ᴘ": "p", "ꜱ": "s", "ᴛ": "t", "ᴜ": "u", "ᴠ": "v", "ᴡ": "w", "ᴢ": "z",
  "0": "o", "1": "l", "3": "e", "5": "s", "4": "a", "7": "t", "8": "b", "|": "l", "!": "i", "$": "s", "@": "a"
};
module.exports = { BRANDS, MULTI_SUFFIXES, HOSTING_SUFFIXES, SHORTENERS, LURE_WORDS, REDIRECT_PARAMS, EXEC_EXT, ARCHIVE_EXT, CONFUSABLES };
