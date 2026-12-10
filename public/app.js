/* Jiak Noki — interfaz. Toda la lógica competitiva (rating, XP, validación de respuestas) vive en el servidor.
   Este archivo solo muestra datos y envía acciones del usuario a la API. */
"use strict";
(function () {
  /* ===================== Utilidades ===================== */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sg = (n) => (n > 0 ? "+" : "") + n;
  const pct = (x) => Math.round((x || 0) * 100) + "%";
  const fmtDate = (iso) => { try { return new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }); } catch (_) { return iso; } };
  const num = (n) => Number(n || 0).toLocaleString("es-MX");
  const store = {
    get(k, d) { try { const v = localStorage.getItem("jn_" + k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem("jn_" + k, JSON.stringify(v)); } catch (_) {} }
  };

  class ApiError extends Error { constructor(status, message, code) { super(message); this.status = status; this.code = code; } }
  async function api(method, path, body) {
    let res;
    try {
      res = await fetch(path, { method, credentials: "same-origin", headers: body !== undefined ? { "Content-Type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (_) { throw new ApiError(0, "No hay conexión con el servidor. Revisa tu red e inténtalo de nuevo.", "network"); }
    let data = null; try { data = await res.json(); } catch (_) {}
    if (!res.ok) {
      if (res.status === 401 && path !== "/api/auth/login") { S.me = null; if (!location.hash.startsWith("#/acceso")) go("#/acceso"); }
      throw new ApiError(res.status, (data && data.error && data.error.message) || "Ocurrió un error (" + res.status + ")", data && data.error && data.error.code);
    }
    return data;
  }

  /* ===================== Iconos y arte (trazo lineal propio) ===================== */
  const ICON = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
    games: '<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3"/><circle cx="16" cy="11.5" r="1"/><circle cx="18" cy="13.5" r="1"/>',
    trophy: '<path d="M8 4h8v6a4 4 0 01-8 0z"/><path d="M8 6H4v2a4 4 0 004 4M16 6h4v2a4 4 0 01-4 4M12 14v4M8 21h8"/>',
    book: '<path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1z"/><path d="M12 6v14"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.1"/>',
    bell: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 21h4"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 10h8"/>',
    ear: '<path d="M4 14v-2a8 8 0 0116 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
    puzzle: '<path d="M5 8h4a2 2 0 114 0h4v4a2 2 0 110 4v4H5z"/>',
    quote: '<path d="M4 6h16v10H8l-4 4z"/><path d="M8 10h2M13 10h3"/>',
    pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    chev: '<path d="M9 6l6 6-6 6"/>', back: '<path d="M15 6l-6 6 6 6"/>',
    play: '<path d="M7 5l12 7-12 7z"/>', repeat: '<path d="M4 12a8 8 0 0114-5l2 2M20 12a8 8 0 01-14 5l-2-2"/><path d="M20 4v5h-5M4 20v-5h5"/>',
    group: '<circle cx="9" cy="8" r="3.5"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20c.5-4 3-6 7-6s6.5 2 7 6M17 14c3 0 4.5 2 5 5"/>',
    flame: '<path d="M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-3 2-4 2-6 2 1 3 2 3-4z"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
    out: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>',
    cap: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5M22 9v6"/>',
    leaf: '<path d="M5 19c0-9 6-14 15-14 0 9-5 15-14 15"/><path d="M5 19l8-8"/>',
    speaker: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11"/>',
    check: '<path d="M5 12l5 5 9-10"/>', shield: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>'
  };
  const I = (name, s) => '<svg width="' + (s || 22) + '" height="' + (s || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON[name] || "") + "</svg>";
  // Emblema: diseño gráfico propio del proyecto (provisional). No es un símbolo tradicional.
  const Emblem = (s) => '<svg width="' + (s || 80) + '" height="' + (s || 80) + '" viewBox="0 0 100 100" fill="none" stroke="#F0A957" stroke-width="2.4" role="img" aria-label="Emblema provisional de Jiak Noki"><path d="M50 8L92 50 50 92 8 50z"/><path d="M50 20L80 50 50 80 20 50z" opacity=".55"/><path d="M44 62l6 14 6-14-6-6z" fill="#F5E8D5" stroke="none"/><path d="M44 58C38 48 34 40 28 28M36 46c-6 0-9-3-11-6M44 56C42 46 42 38 40 30M56 58c6-10 10-18 16-30M64 46c6 0 9-3 11-6M56 56c2-10 2-18 4-26"/></svg>';
  const Landscape = () => '<svg class="landscape" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><path d="M0 400V250l140-80 130 70 150-110 160 120 170-90 180 110 140-70 130 60v240z" fill="#CDB69A" opacity=".7"/><path d="M0 400V300l180-60 180 50 200-70 220 80 180-50 240 60v130z" fill="#B49A7C" opacity=".5"/><g fill="#6B4533" opacity=".55"><rect x="980" y="250" width="14" height="110" rx="7"/><rect x="960" y="285" width="10" height="40" rx="5"/><rect x="1004" y="275" width="10" height="45" rx="5"/><rect x="120" y="290" width="12" height="80" rx="6"/></g></svg>';
  // Silueta neutra (sin indumentaria ceremonial) y paisaje desértico.
  const HeroArt = () => '<svg class="hero-art" viewBox="0 0 400 300" preserveAspectRatio="xMaxYMax meet" aria-hidden="true"><circle cx="250" cy="150" r="70" fill="#F7E9D2" opacity=".9"/><path d="M0 300V230l90-40 80 35 90-55 140 60v70z" fill="#C9B08F" opacity=".7"/><path d="M150 300c0-60 10-90 50-100 0-30 10-60 40-60s40 30 38 55c40 8 60 40 62 105z" fill="#6B4533" opacity=".8"/><g fill="#6B4533" opacity=".75"><rect x="20" y="170" width="16" height="110" rx="8"/><rect x="0" y="205" width="12" height="40" rx="6"/><rect x="44" y="195" width="12" height="45" rx="6"/></g></svg>';
  // Avatares: conjunto cerrado de figuras geométricas neutras (no representan personas ni símbolos tradicionales).
  const AV = {
    venado: '<path d="M8 20l4 3 4-3-1-7H9z" fill="currentColor"/><path d="M9 13C7 9 6 6 3 3M7 9H4M15 13c2-4 3-7 6-10M17 9h3"/>',
    sol: '<circle cx="12" cy="12" r="4.5" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
    cerro: '<path d="M2 20l7-11 4 6 3-4 6 9z" fill="currentColor"/>',
    cactus: '<path d="M12 21V5a2 2 0 014 0v16M12 13H8a2 2 0 01-2-2V8M16 11h2a2 2 0 002-2V7" /><path d="M8 21h10"/>',
    luna: '<path d="M16 3a9 9 0 100 18 7 7 0 010-18z" fill="currentColor"/>',
    rio: '<path d="M3 8c3-3 6 3 9 0s6 3 9 0M3 13c3-3 6 3 9 0s6 3 9 0M3 18c3-3 6 3 9 0s6 3 9 0"/>',
    demo: '<circle cx="12" cy="9" r="3.5"/><path d="M5 20c1-4 4-5 7-5s6 1 7 5"/>'
  };
  const AVATAR_LABEL = { venado: "Venado", sol: "Sol", cerro: "Cerro", cactus: "Cactus", luna: "Luna", rio: "Río" };
  const Avatar = (key, size) => '<span class="avatar ' + (size || "") + (key === "demo" ? " demo" : "") + '" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (AV[key] || AV.demo) + "</svg></span>";
  // Pictogramas para asociar palabra–imagen (solo para significados en español con forma clara).
  const PIC = {
    agua: '<path d="M12 3c4 5 6 8 6 11a6 6 0 01-12 0c0-3 2-6 6-11z"/>', sol: AV.sol, luna: AV.luna, casa: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10M10 20v-5h4v5"/>',
    venado: AV.venado, cerro: AV.cerro, camino: '<path d="M8 21l2-18M16 21l-2-18M12 6v2M12 11v2M12 16v2"/>', fuego: '<path d="M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-3 2-4 2-6 2 1 3 2 3-4z"/>',
    "maíz": '<path d="M12 3c3 2 4 6 4 10s-2 8-4 8-4-4-4-8 1-8 4-10z"/><path d="M10 8h4M9.5 12h5M10 16h4"/>', "río": AV.rio,
    viento: '<path d="M3 9h12a3 3 0 10-3-3M3 15h16a3 3 0 11-3 3"/>', nube: '<path d="M7 18h10a4 4 0 000-8 6 6 0 00-11-1 4 4 0 001 9z"/>',
    familia: ICON.group, estrella: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    flor: '<circle cx="12" cy="9" r="2.5"/><path d="M12 6.5a2.5 2.5 0 015 0 2.5 2.5 0 01-2 4.5 2.5 2.5 0 01-3 3.5 2.5 2.5 0 01-3-3.5 2.5 2.5 0 01-2-4.5 2.5 2.5 0 015 0M12 13v8M12 18c-2 0-4-1-5-3"/>',
    piedra: '<path d="M4 17l3-7 5-3 6 2 2 8z"/>', noche: '<path d="M16 3a9 9 0 100 18 7 7 0 010-18z"/><path d="M19 4v2M18 5h2"/>'
  };
  const Pic = (meaning) => (PIC[meaning] ? '<span class="pic" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + PIC[meaning] + "</svg></span>" : "");

  /* ===================== Datos de modalidades (presentación) ===================== */
  const MODS = {
    vocabulario: { name: "Quiz de vocabulario", short: "Vocabulario", icon: "chat", cls: "t-vocabulario", desc: "Elige el significado correcto de cada palabra. Algunas opciones incluyen una imagen para asociar.",
      rules: ["Verás una palabra y cuatro posibles significados.", "Elige una opción: verás al instante si fue correcta.", "La ronda tiene 8 preguntas."] },
    auditivo: { name: "Duelo auditivo", short: "Comprensión auditiva", icon: "ear", cls: "t-auditivo", desc: "Escucha un clip y elige el significado. Puedes repetirlo y ver la transcripción.",
      rules: ["Pulsa «Escuchar» para reproducir el clip. Puedes repetirlo hasta 3 veces.", "Si no puedes escuchar, usa «Ver transcripción».", "Elige el significado correcto. La ronda tiene 6 clips."] },
    memorama: { name: "Memorama", short: "Memoria", icon: "puzzle", cls: "t-memorama", desc: "Voltea tarjetas y une cada palabra con su significado usando la menor cantidad de intentos.",
      rules: ["Hay 6 parejas (12 tarjetas): una palabra y su significado.", "Voltea dos tarjetas por intento. Si forman pareja, quedan descubiertas.", "Tienes hasta 18 intentos. Menos intentos, mejor resultado."] },
    expresiones: { name: "Reconocimiento de expresiones", short: "Expresiones", icon: "quote", cls: "t-expresiones", desc: "Identifica para qué se usa cada expresión: saludar, agradecer, despedirse y más.",
      rules: ["Verás una expresión y cuatro usos posibles.", "Elige el uso correcto.", "La dificultad aumenta según tu rating. La ronda tiene 6 expresiones."] },
    escritura: { name: "Escritura", short: "Escritura", icon: "pen", cls: "t-escritura", desc: "Escribe la respuesta correcta. Se revisan letras y acentos.",
      rules: ["Verás una palabra y escribirás su significado.", "Las mayúsculas y los espacios extra no cuentan; los acentos sí.", "Recibirás una pista sobre el error. La ronda tiene 6 palabras."] }
  };
  const MOD_IDS = Object.keys(MODS);
  const DEMO_TEXT = "El vocabulario proviene de fuentes documentadas (Diccionario UNISON 2016 y norma del INALI) y aún falta su validación por hablantes. Los clips del duelo auditivo son tonos de prueba: todavía no hay grabaciones autorizadas.";
  const STATUS = { verificado_documental: ["Documentado", "Respaldado por una fuente; falta validación de hablante"], validado_hablante: ["Validado por hablante", "Revisado y aprobado por un hablante o docente"],
    pendiente_hablante: ["Pendiente de validación", "Sin respaldo documental; pendiente de revisión por hablante"], en_revision: ["En revisión", "Hay diferencias entre fuentes; no se evalúa todavía"], no_aprobado: ["No aprobado", "Retirado por un revisor"] };
  const StatusBadge = (st) => '<span class="badge st-' + esc(st) + '" title="' + esc((STATUS[st] || [])[1] || "") + '">' + esc((STATUS[st] || [st])[0]) + "</span>";
  const SRC_SHORT = { "dicc-unison-2016": "Diccionario yaqui de bolsillo (UNISON, 2016)", "inali-norma": "Norma de escritura Jiak noki (INALI)", "sep-programa-yaqui": "Programa de Lengua Yaqui (SEP)" };
  // Agrupa las referencias por fuente: «Diccionario …: (J–E) p. 108; (E–J) p. 134».
  const SourceLine = (sources) => {
    if (!sources || !sources.length) return "";
    const by = new Map(); sources.forEach((x) => { if (!by.has(x.source)) by.set(x.source, []); by.get(x.source).push(String(x.ref).replace(/ \(aprox\., confirmar\)/, "")); });
    const approx = sources.some((x) => /aprox/.test(x.ref));
    return '<p class="src">Fuente: ' + Array.from(by).map(([k, refs]) => esc(SRC_SHORT[k] || k) + ": " + refs.map(esc).join("; ")).join(" · ") + (approx ? " (páginas aproximadas, por confirmar)" : "") + "</p>";
  };
  const LexNote = () => '<div class="demo-note lex" role="note">' + I("book", 18) + "<span><b>Contenido documentado.</b> Palabras tomadas de fuentes publicadas; aún falta la validación por hablantes y no hay audios de pronunciación.</span></div>";
  const AudioNote = () => '<div class="demo-note" role="note">' + I("info", 18) + "<span><b>Aún no hay grabaciones autorizadas.</b> Este juego usa tonos de prueba para mostrar cómo funcionará; no son pronunciaciones en Jiak noki.</span></div>";
  const RoundNote = (g) => (g.round ? (g.round.content === "lexico" ? LexNote() : g.mod === "auditivo" ? AudioNote() : DemoNote()) : g.mod === "auditivo" ? AudioNote() : LexNote());
  const ROMAN = ["I", "II", "III", "IV", "V"];
  // Tarjeta de vocabulario: palabra, variantes, significado, contexto, estado, audio (o aviso) y fuente.
  function WordCard(e, opts) {
    opts = opts || {};
    const prog = e.progress ? (e.progress.learned ? '<span class="badge ok">Aprendida</span>' : e.progress.correct + e.progress.wrong > 0 ? '<span class="badge">En práctica</span>' : "") : "";
    return '<article class="wcard' + (e.status === "en_revision" ? " rev" : "") + '"><div class="wtop">' + (e.image && PIC[e.image] ? Pic(e.image) : "") + '<div class="wmain"><p class="wword" lang="yaq">' + esc(e.word) + "</p>" +
      (e.variants && e.variants.length ? '<p class="small muted">También registrada: <span lang="yaq">' + e.variants.map(esc).join(", ") + "</span></p>" : "") +
      '<p class="wmean">' + esc(e.meaning) + "</p></div></div>" +
      '<div class="wmeta">' + StatusBadge(e.status) + (e.pos ? '<span class="badge">' + esc(e.pos) + "</span>" : "") + prog + "</div>" +
      (e.context ? '<p class="small">' + esc(e.context) + "</p>" : "") + (e.notes ? '<p class="small note-l">' + esc(e.notes) + "</p>" : "") +
      (opts.compact ? "" : (e.example ? '<p class="small"><b>Ejemplo:</b> <span lang="yaq">' + esc(e.example.text) + "</span> — " + esc(e.example.translation) + "</p>" : '<p class="small muted">Sin ejemplo validado todavía.</p>')) +
      (e.audio ? '<button class="btn small ghost" data-act="play-audio" data-src="' + esc(e.audio.url) + '">' + I("speaker", 18) + "Escuchar</button>" : '<p class="small muted inl">' + I("speaker", 14) + "<span>Pronunciación pendiente: aún no hay una grabación autorizada.</span></p>") +
      SourceLine(e.sources) + "</article>";
  }
  const DemoNote = (extra) => '<div class="demo-note" role="note">' + I("info", 18) + "<span><b>Contenido de demostración.</b> " + esc(extra || "Las palabras, expresiones y clips son marcadores; no son lengua yaqui verificada.") + "</span></div>";
  const band = (r) => (r < 1000 ? "Básica" : r < 1200 ? "Media" : "Alta");

  /* ===================== Estado global ===================== */
  const S = { me: null, game: {}, notifOpen: false };
  const settings = Object.assign({ theme: "system", text: "normal", motion: "system", volume: 0.5 }, store.get("settings", {}));
  function applySettings() {
    const r = document.documentElement;
    if (settings.theme === "system") r.removeAttribute("data-theme"); else r.setAttribute("data-theme", settings.theme);
    if (settings.text === "large") r.setAttribute("data-text", "large"); else r.removeAttribute("data-text");
    if (settings.motion === "reduce") r.setAttribute("data-motion", "reduce"); else r.removeAttribute("data-motion");
  }
  applySettings();
  const refreshMe = async () => { S.me = await api("GET", "/api/me"); return S.me; };
  const loadSession = async () => { S.me = (await api("GET", "/api/session")).me; return S.me; };

  /* ===================== Navegación ===================== */
  const NAV = [["inicio", "Inicio", "home"], ["aprender", "Aprender", "cap"], ["diccionario", "Diccionario", "book"], ["perfil", "Perfil", "user"], ["juegos", "Juegos", "games"], ["clasificacion", "Clasificación", "trophy"],
    ["conocimiento", "Conocimiento", "leaf"], ["ajustes", "Ajustes", "gear"], ["informacion", "Información", "info"]];
  const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
  const parseRoute = () => { const p = (location.hash || "#/inicio").replace(/^#\/?/, "").split("/").filter(Boolean); return { name: p[0] || "inicio", arg: p[1], arg2: p[2] }; };

  function shell(active) {
    if ($("#view") && $(".shell")) {
      $$(".nav a").forEach((a) => { if (a.dataset.k === active) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
      return;
    }
    $("#app").innerHTML = '<div class="shell"><aside class="sidebar"><a class="logo" href="#/inicio" aria-label="Jiak Noki, ir a inicio">' + Emblem(80) + "<b>Jiak <br>Noki</b></a>" +
      '<nav class="nav" aria-label="Secciones">' + NAV.concat(S.me && ["reviewer", "admin"].includes(S.me.account.role) ? [["revision", "Revisión", "shield"]] : []).map(([k, l, ic]) => '<a href="#/' + k + '" data-k="' + k + '"' + (k === active ? ' aria-current="page"' : "") + ">" + I(ic) + "<span>" + l + "</span></a>").join("") + "</nav>" +
      '<p class="side-foot">Prototipo académico · vocabulario documentado, pendiente de validación por hablantes</p></aside><main class="main">' + Landscape() + '<div class="view" id="view" tabindex="-1"></div></main></div>';
  }
  function setView(html, title) {
    const v = $("#view"); v.innerHTML = html; applyBars(v);
    document.title = (title ? title + " · " : "") + "Jiak Noki";
    const h = v.querySelector("h1"); if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
    window.scrollTo(0, 0);
  }
  // Las barras usan data-w (CSP sin estilos en línea): el ancho se aplica por JavaScript.
  function applyBars(root) { $$("[data-w]", root).forEach((el) => { el.style.width = Math.max(0, Math.min(100, Number(el.dataset.w))) + "%"; }); }
  const Bar = (v, max, cls, label) => '<div class="bar ' + (cls || "") + '" role="progressbar" aria-label="' + esc(label || "Progreso") + '" aria-valuemin="0" aria-valuemax="' + max + '" aria-valuenow="' + v + '"><i data-w="' + (max ? (v / max) * 100 : 0) + '"></i></div>';
  const Loading = (t) => '<div class="panel state" role="status">' + esc(t || "Cargando…") + "</div>";
  const ErrorBox = (e, retry) => '<div class="panel state error" role="alert"><p>' + esc(e.message || "Ocurrió un error.") + "</p>" + (retry ? '<button class="btn small" data-act="retry">Reintentar</button>' : "") + "</div>";

  async function route() {
    const r = parseRoute();
    if (!S.me) {
      try { await loadSession(); } catch (e) { $("#app").innerHTML = '<div class="auth">' + ErrorBox(e, true) + "</div>"; return; }
    }
    if (!S.me) return renderAuth(r.arg === "registro" ? "register" : "login");
    if (r.name === "acceso") return go("#/inicio");
    const views = { inicio: viewHome, aprender: viewLearn, diccionario: viewDictionary, revision: viewReview, perfil: viewProfile, juegos: r.arg ? viewGame : viewGames, clasificacion: viewBoard, conocimiento: viewKnowledge, ajustes: viewSettings, informacion: viewInfo };
    const fn = views[r.name];
    shell(fn ? r.name : "");
    S.notifOpen = false;
    if (!fn) return setView('<div class="panel pad"><h1>Página no encontrada</h1><p class="muted">La sección que buscas no existe.</p><a class="btn" href="#/inicio">Ir al inicio</a></div>', "No encontrado");
    try { await fn(r.arg, r.arg2); } catch (e) { if (e.status !== 401) setView(ErrorBox(e, true), "Error"); }
  }
  window.addEventListener("hashchange", route);

  /* ===================== Acceso (inicio de sesión y registro) ===================== */
  function renderAuth(mode, err, values) {
    values = values || {};
    const reg = mode === "register";
    document.title = (reg ? "Crear cuenta" : "Iniciar sesión") + " · Jiak Noki";
    const avatarPick = '<div class="field"><span id="av-l"><b>Avatar</b></span><div class="avatars" role="radiogroup" aria-labelledby="av-l">' + Object.keys(AVATAR_LABEL).map((k) =>
      '<button type="button" role="radio" aria-checked="' + ((values.avatarKey || "venado") === k) + '" data-av="' + k + '" aria-label="' + AVATAR_LABEL[k] + '">' + Avatar(k) + "</button>").join("") + "</div></div>";
    $("#app").innerHTML = '<div class="auth"><div class="panel"><div class="auth-brand"><span class="avatar lg">' + Emblem(60) + "</span><div><b>Jiak Noki</b><p class=\"muted\" style=\"margin:0\">Aprende, juega y conoce nuestra lengua</p></div></div>" +
      '<h1 style="font-size:1.6em;margin-bottom:16px">' + (reg ? "Crear cuenta" : "Iniciar sesión") + "</h1>" + (err ? '<div class="form-error" role="alert">' + esc(err) + "</div>" : "") +
      '<form id="auth-form" novalidate>' +
      (reg ? '<div class="field"><label for="f-name">Nombre visible</label><input id="f-name" name="displayName" autocomplete="nickname" required minlength="3" maxlength="20" value="' + esc(values.displayName || "") + '"><small>De 3 a 20 caracteres. Es lo que verán en la clasificación.</small></div>' : "") +
      '<div class="field"><label for="f-email">Correo electrónico</label><input id="f-email" name="email" type="email" autocomplete="email" required value="' + esc(values.email || "") + '"></div>' +
      '<div class="field"><label for="f-pw">Contraseña</label><input id="f-pw" name="password" type="password" autocomplete="' + (reg ? "new-password" : "current-password") + '" required ' + (reg ? 'minlength="10"' : "") + ">" + (reg ? "<small>Mínimo 10 caracteres.</small>" : "") + "</div>" +
      (reg ? avatarPick : "") +
      '<div class="actions"><button class="btn" type="submit">' + (reg ? "Crear cuenta" : "Entrar") + '</button><a class="link" href="#/acceso/' + (reg ? "" : "registro") + '">' + (reg ? "Ya tengo cuenta" : "Crear una cuenta") + "</a></div></form></div></div>";
    const f = $("#auth-form"); let avatarKey = values.avatarKey || "venado";
    $$("[data-av]").forEach((b) => b.addEventListener("click", () => { avatarKey = b.dataset.av; $$("[data-av]").forEach((x) => x.setAttribute("aria-checked", String(x === b))); }));
    (err ? f.querySelector("input") : f.querySelector("input")).focus();
    f.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f).entries());
      // Validación previa para dar aviso inmediato; el servidor vuelve a validar todo.
      const local = !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((d.email || "").trim()) ? "Escribe un correo electrónico válido."
        : reg && (d.password || "").length < 10 ? "La contraseña debe tener entre 10 y 128 caracteres."
        : !reg && !d.password ? "Escribe tu contraseña."
        : reg ? nameError(d.displayName) : null;
      if (local) return renderAuth(mode, local, { email: d.email, displayName: d.displayName, avatarKey });
      const btn = f.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = "Enviando…";
      try {
        S.me = await api("POST", reg ? "/api/auth/register" : "/api/auth/login", reg ? { email: d.email, password: d.password, displayName: d.displayName, avatarKey } : { email: d.email, password: d.password });
        go("#/inicio");
      } catch (e) { renderAuth(mode, e.message, { email: d.email, displayName: d.displayName, avatarKey }); }
    });
  }

  const nameError = (v) => { v = String(v || "").trim().replace(/\s+/g, " ");
    return v.length < 3 || v.length > 20 || !/^[\p{L}\p{N}_ .-]+$/u.test(v) ? "El nombre debe tener 3 a 20 letras, números o _ . -" : null; };
  /* ===================== Componentes compartidos ===================== */
  function UserBar(me) {
    const lastSeen = store.get("notif_seen", ""), latest = me.achievements.length ? me.achievements[me.achievements.length - 1].at : "";
    const unread = latest && latest > lastSeen;
    return '<div class="panel userbar">' + Avatar(me.profile.avatarKey) + '<div class="user-info"><b>' + esc(me.profile.displayName) + "</b><small>Nivel " + me.xp.level + "</small>" +
      Bar(me.xp.xpIntoLevel, me.xp.xpForNext, "", "Progreso hacia el nivel " + (me.xp.level + 1)) + "</div>" +
      '<div class="xp" title="Experiencia acumulada">' + I("star", 22) + num(me.xp.total) + " XP</div>" +
      '<button class="icon-btn" data-act="notif" aria-haspopup="true" aria-expanded="false" aria-controls="notif-pop" aria-label="Notificaciones' + (unread ? " (hay nuevas)" : "") + '">' + I("bell") + (unread ? '<span class="dot"></span>' : "") + "</button>" +
      '<div class="panel pop" id="notif-pop" hidden></div></div>';
  }
  function notifContent(me) {
    const items = me.achievements.slice().reverse().slice(0, 5).map((a) => "<li><span>Logro: " + esc(a.label) + "</span><b>" + fmtDate(a.at) + "</b></li>");
    if (me.streak.current >= 2) items.unshift("<li><span>Racha activa</span><b>" + me.streak.current + " días</b></li>");
    return "<h2>Notificaciones</h2>" + (items.length ? '<ul class="lines">' + items.join("") + "</ul>" : '<p class="muted small" style="margin:0">Aún no hay novedades. Completa una ronda para obtener tus primeros logros.</p>') +
      '<p class="muted small" style="margin:12px 0 0">' + esc(DEMO_TEXT) + "</p>";
  }
  function toggleNotif(btn) {
    const pop = $("#notif-pop"); if (!pop) return;
    const open = pop.hidden;
    pop.hidden = !open; btn.setAttribute("aria-expanded", String(open));
    if (open) { pop.innerHTML = notifContent(S.me); store.set("notif_seen", new Date().toISOString()); const d = btn.querySelector(".dot"); if (d) d.remove(); btn.setAttribute("aria-label", "Notificaciones"); }
  }
  const LeaderRow = (r) => '<li class="row' + (r.me ? " me" : "") + (r.demo ? " demo" : "") + '"><span class="rank' + (r.rank <= 3 ? " r" + r.rank : "") + '" aria-label="Posición ' + r.rank + '">' + r.rank + "</span>" +
    Avatar(r.avatarKey, "sm") + '<span class="name">' + esc(r.displayName) + (r.me ? ' <span class="badge">Tú</span>' : "") + (r.demo ? ' <span class="badge">Demo</span>' : "") + '</span><span class="score">' + num(r.rating) + "</span></li>";
  const GameTile = (id) => '<a class="game-tile ' + MODS[id].cls + '" href="#/juegos/' + id + '">' + I(MODS[id].icon, 32) + "<span>" + esc(MODS[id].name) + "</span></a>";
  const MOD_LABEL = (id) => (MODS[id] ? MODS[id].short : id);

  /* ===================== Inicio (HUD) ===================== */
  async function viewHome() {
    const me = S.me;
    setView('<div class="hud"><header class="greet"><h1>Jaisiuwa</h1><p>Hola, ¿qué tal? <span class="prov muted">(saludo provisional, pendiente de validación)</span></p></header>' + UserBar(me) +
      '<section class="panel hero" aria-labelledby="hero-t"><div class="hero-copy"><h2 id="hero-t">Aprende, juega y conoce nuestra lengua</h2><p>Jiak Noki, un idioma que nos une</p><a class="btn" href="#/aprender">Comenzar ' + I("chev", 20) + "</a></div>" + HeroArt() + "</section>" +
      '<div class="side"><section class="panel" aria-labelledby="fg-t"><div class="panel-head">' + I("games", 26) + '<h2 id="fg-t">Juegos destacados</h2><a class="link" href="#/juegos">Ver más ' + I("chev", 18) + '</a></div><div class="panel-body"><div class="games">' +
      ["vocabulario", "auditivo", "memorama"].map(GameTile).join("") + "</div></div></section>" +
      '<section class="panel" aria-labelledby="ac-t"><div class="panel-head">' + I("group", 26) + '<h2 id="ac-t">Actividad reciente</h2><a class="link" href="#/perfil">Ver más ' + I("chev", 18) + '</a></div><div class="panel-body" id="activity">' + Loading() + "</div></section></div>" +
      '<section class="panel board" aria-labelledby="lb-t"><div class="panel-head">' + I("trophy", 26) + '<h2 id="lb-t">Tabla de posiciones</h2><a class="link" href="#/clasificacion">Ver todo ' + I("chev", 18) + '</a></div><div class="panel-body" id="home-board">' + Loading() + "</div></section></div>", "Inicio");
    const [hist, lb] = await Promise.allSettled([api("GET", "/api/me/history?limit=4"), api("GET", "/api/leaderboard?modality=vocabulario")]);
    const act = $("#activity"), hb = $("#home-board");
    if (act) act.innerHTML = hist.status === "fulfilled" ? (hist.value.rounds.length ? '<ul class="lines activity">' + hist.value.rounds.map((h) => "<li><span>" + esc(MOD_LABEL(h.modality)) + " · " + h.correct + "/" + h.total + '</span><b class="' + (h.delta >= 0 ? "up" : "down") + '">' + sg(h.delta) + "</b></li>").join("") + "</ul>"
      : '<div class="empty"><div class="ph">' + I("games", 30) + '</div><div><b>Sin actividad todavía</b><span class="muted small">Juega tu primera ronda para verla aquí.</span></div></div>') : ErrorBox(hist.reason);
    if (hb) hb.innerHTML = lb.status === "fulfilled" ? '<p class="muted small">Vocabulario · temporada ' + esc(lb.value.season) + "</p>" + (lb.value.demoCount ? '<p class="muted small">Incluye ' + lb.value.demoCount + " filas de demostración porque aún hay pocos jugadores reales.</p>" : "") + '<ul class="rows">' + lb.value.entries.slice(0, 5).map(LeaderRow).join("") + "</ul>" : ErrorBox(lb.reason);
  }

  /* ===================== Juegos ===================== */
  async function viewGames() {
    const me = S.me, rt = (id) => (me.ratings.find((r) => r.modality === id) || null);
    setView('<div class="page-head"><div><h1>Juegos</h1><p class="muted">Cada modalidad tiene su propio rating. La XP es aparte y nunca disminuye.</p></div><span class="chip xp"><i></i>Nivel ' + me.xp.level + " · " + num(me.xp.total) + " XP</span></div>" + DemoNote() +
      '<div class="grid3">' + MOD_IDS.map((id) => { const m = MODS[id], r = rt(id);
        return '<article class="panel mode-card"><span class="ico ' + m.cls + '">' + I(m.icon, 30) + "</span><h2>" + esc(m.name) + "</h2><p class=\"muted\">" + esc(m.desc) + "</p>" +
          '<div class="actions"><span class="chip"><i></i>Rating ' + (r ? r.rating : "1000") + "</span>" + (r ? '<span class="chip">' + r.rounds + " rondas</span>" : '<span class="chip">Sin jugar</span>') + "</div>" +
          '<a class="btn" href="#/juegos/' + id + '">Jugar</a></article>'; }).join("") + "</div>", "Juegos");
  }

  /* ---------- Audio de prueba (tonos sintéticos, NO es pronunciación) ---------- */
  let audioCtx = null;
  function playTones(media) {
    if (/^audio:/.test(String(media))) return playAudio(String(media).slice(6));
    const freqs = String(media || "").replace(/^tones:/, "").split(",").map(Number).filter((f) => f > 0 && f < 4000);
    if (!freqs.length) return Promise.resolve(false);
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const t0 = audioCtx.currentTime + 0.05, vol = Math.max(0, Math.min(1, Number(settings.volume))) * 0.25;
      freqs.forEach((f, i) => { const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.type = "sine"; o.frequency.value = f;
        g.gain.setValueAtTime(0, t0 + i * 0.32); g.gain.linearRampToValueAtTime(vol, t0 + i * 0.32 + 0.03); g.gain.linearRampToValueAtTime(0, t0 + i * 0.32 + 0.28);
        o.connect(g).connect(audioCtx.destination); o.start(t0 + i * 0.32); o.stop(t0 + i * 0.32 + 0.3); });
      return new Promise((r) => setTimeout(() => r(true), freqs.length * 320 + 80));
    } catch (_) { return Promise.resolve(false); }
  }

  // Grabaciones auténticas (cuando existan): archivo de audio servido por la propia app.
  function playAudio(url) {
    if (!/^\/audio\/[A-Za-z0-9._-]+$/.test(url)) return Promise.resolve(false);
    try { const a = new Audio(url); a.volume = Math.max(0, Math.min(1, Number(settings.volume))); return a.play().then(() => new Promise((r) => { a.onended = () => r(true); })).catch(() => false); }
    catch (_) { return Promise.resolve(false); }
  }

  /* ---------- Vista de una modalidad: introducción → instrucciones → actividad → resultados ---------- */
  async function viewGame(mod, extra) {
    if (!MODS[mod]) return setView('<div class="panel pad"><h1>Modalidad no encontrada</h1><a class="btn" href="#/juegos">Ver juegos</a></div>', "Juegos");
    const review = extra === "repaso" || extra === "u5-repaso", lessonId = extra && extra !== "repaso" ? extra : null;
    const g = S.game = { mod, phase: "intro", round: null, idx: 0, fb: null, result: null, busy: false, plays: 0, showT: false, flip: null, lock: false, log: [], lessonId, review };
    setView(GameFrame(mod, Loading()), MODS[mod].name);
    const [stats, cur] = await Promise.all([api("GET", "/api/me/stats?modality=" + mod), api("GET", "/api/rounds/current?modality=" + mod)]);
    g.stats = stats; g.resume = cur.round && (cur.round.lessonId || null) === (lessonId || null) && !!cur.round.review === review ? cur.round : null;
    if (lessonId) { try { g.lesson = await api("GET", "/api/course/lessons/" + encodeURIComponent(lessonId)); } catch (e) { g.lesson = null; } }
    renderGame();
  }
  const GameFrame = (mod, body) => '<div class="game"><div class="game-top">' + (S.game && S.game.lessonId ? '<a class="link" href="#/aprender/' + esc(S.game.lessonId) + '">' + I("back", 18) + "Lección</a>"
    : S.game && S.game.review ? '<a class="link" href="#/aprender">' + I("back", 18) + "Aprender</a>" : '<a class="link" href="#/juegos">' + I("back", 18) + "Juegos</a>") +
    "<h1>" + esc(S.game && S.game.lesson ? "Evaluación: " + S.game.lesson.title : S.game && S.game.review ? "Repaso" : MODS[mod].name) + "</h1>" +
    '<span class="chip" title="Rating de esta modalidad"><i></i>Rating ' + (S.game && S.game.stats ? S.game.stats.rating : "…") + '</span><span class="chip xp" title="XP y nivel (independientes del rating)"><i></i>Nivel ' + S.me.xp.level + " · " + num(S.me.xp.total) + " XP</span></div>" + body + "</div>";

  function renderGame(focusSel) {
    const g = S.game, m = MODS[g.mod];
    let body = "";
    if (g.error) body = ErrorBox(g.error, false) + '<p></p><div class="actions"><button class="btn" data-act="g-intro">Volver</button></div>';
    else if (g.phase === "intro") {
      body = '<div class="panel">' + RoundNote(g) + "<h2>" + esc(g.lesson ? "Evalúa lo que aprendiste en «" + g.lesson.title + "»" : g.review ? "Repasa las palabras que fallaste o que toca practicar" : m.desc) + "</h2>" +
        (g.lesson ? '<p class="muted">La lección se completa al obtener al menos ' + pct(g.lesson.passThreshold) + " de aciertos. Usa la modalidad " + esc(m.name) + ".</p>" : g.review ? '<p class="muted">Las palabras que domines volverán con menos frecuencia, pero no desaparecen.</p>' : "") +
        '<p></p><div class="tiles">' +
        '<div class="tile"><small>Rating en esta modalidad</small><b>' + g.stats.rating + "</b></div>" + '<div class="tile"><small>Dificultad de partida</small><b>' + band(g.stats.rating) + "</b></div>" +
        '<div class="tile"><small>Rondas jugadas</small><b>' + g.stats.rounds + "</b></div></div><p></p>" +
        (g.resume ? '<div class="banner">Tienes una ronda sin terminar. Puedes continuarla o empezar otra (la anterior se descartará sin afectar tu rating ni tu XP).</div>' : "") +
        '<div class="actions">' + (g.resume ? '<button class="btn" data-act="g-resume">Continuar ronda</button><button class="btn ghost" data-act="g-start">Empezar de nuevo</button>' : '<button class="btn" data-act="g-start">Comenzar</button>') +
        '<button class="btn ghost" data-act="g-rules">Instrucciones</button></div></div>';
    } else if (g.phase === "rules") {
      body = '<div class="panel"><h2>Cómo se juega</h2><p></p><ol class="steps">' + m.rules.map((r) => "<li>" + esc(r) + "</li>").join("") +
        "<li>Tu <b>rating</b> de esta modalidad se actualiza una sola vez, al terminar la ronda, según tu rendimiento y la dificultad.</li>" +
        "<li>Tu <b>XP</b> se obtiene al completar actividades, sube tu nivel y nunca disminuye.</li><li>Si abandonas una ronda, no cambia tu rating ni tu XP.</li></ol>" +
        '<div class="actions"><button class="btn" data-act="g-start">Entendido, jugar</button><button class="btn ghost" data-act="g-intro">Volver</button></div></div>';
    } else if (g.phase === "play") body = g.round.type === "memory" ? PlayMemory(g) : g.round.type === "writing" ? PlayWriting(g) : PlayChoice(g);
    else if (g.phase === "results") body = Results(g);
    const v = $("#view"); v.innerHTML = GameFrame(g.mod, body); applyBars(v);
    const f = focusSel ? v.querySelector(focusSel) : null;
    if (f) f.focus(); else if (!focusSel) { const h = v.querySelector(".panel h2, .panel .q-word, h1"); if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); } }
  }

  function PlayChoice(g) {
    const r = g.round, c = r.challenges[g.idx], done = c.answered, audio = r.modality === "auditivo";
    const opts = c.options.map((o, i) => { let cls = ""; if (done) { if (o.id === c.correctOptionId) cls = " ok"; else if (o.id === c.chosen) cls = " bad"; }
      return '<button class="opt' + cls + '" data-opt="' + o.id + '"' + (done ? " disabled" : "") + '><span class="k" aria-hidden="true">' + (i + 1) + "</span>" + (r.modality === "vocabulario" ? Pic(o.image || o.text) : "") + "<span>" + esc(o.text) + "</span></button>"; }).join("");
    const prompt = audio
      ? '<p class="q-label">Escucha el clip y elige su significado</p><div class="audio-box"><button class="btn" data-act="a-play"' + (g.plays >= 3 ? " disabled" : "") + ">" + I(g.plays ? "repeat" : "play", 20) + (g.plays ? "Repetir" : "Escuchar") + '</button><span class="muted small">Reproducciones: ' + g.plays + ' de 3</span><button class="link" data-act="a-tr" aria-expanded="' + g.showT + '">' + (g.showT ? "Ocultar" : "Ver") + " transcripción</button>" +
        (g.showT ? '<div class="transcript">' + esc(c.transcript) + "</div>" + (r.content === "lexico" ? "" : '<span class="muted small">Clip de prueba con tonos sintéticos: no es una grabación ni una pronunciación en Jiak noki.</span>') : "") + "</div>"
      : '<p class="q-label">' + (r.modality === "expresiones" ? (r.content === "lexico" ? "¿Qué significa esta expresión?" : "¿Para qué se usa esta expresión?") : "¿Qué significa?") + '</p><p class="q-word"' + (r.content === "lexico" ? ' lang="yaq"' : "") + ">" + esc(c.prompt) + "</p>";
    const fb = done ? '<div class="fb ' + (c.isCorrect ? "ok" : "bad") + '" role="status">' + (c.isCorrect ? "Correcto." : "Incorrecto. La respuesta era «" + esc((c.options.find((o) => o.id === c.correctOptionId) || {}).text) + "».") + "</div>" : "";
    const info = done && c.info ? '<div class="explain">' + '<p><b lang="yaq">' + esc(c.info.word) + "</b>" + (c.info.variants.length ? ' <span class="muted small">(también: ' + c.info.variants.map(esc).join(", ") + ")</span>" : "") + " — " + esc(c.info.meaning) + "</p>" +
      (c.info.context ? '<p class="small">' + esc(c.info.context) + "</p>" : "") + '<div class="wmeta">' + StatusBadge(c.info.status) + "</div>" + SourceLine(c.info.sources) +
      '<a class="link" href="#/diccionario/palabra/' + esc(c.info.key) + '">' + I("book", 16) + "Ver ficha en el diccionario</a></div>" : "";
    return '<div class="panel">' + RoundNote(g) + Bar(answeredCount(r), r.total, "", "Progreso de la ronda") + '<div class="meta"><span>' + (audio ? "Clip " : "Pregunta ") + (g.idx + 1) + " de " + r.total + "</span><span>Dificultad " + esc(c.band) + "</span></div>" +
      prompt + '<div class="opts" role="group" aria-label="Opciones de respuesta">' + opts + "</div>" + fb + info + (g.err ? '<div class="form-error" role="alert">' + esc(g.err) + "</div>" : "") +
      (done ? '<p></p><div class="actions"><button class="btn" data-act="g-next">' + (allAnswered(r) ? "Ver resultados" : "Siguiente") + "</button></div>" : '<p class="muted small" style="margin:12px 0 0">Atajo: teclas 1 a 4.</p>') + "</div>";
  }
  function PlayWriting(g) {
    const r = g.round, c = r.challenges[g.idx], done = c.answered;
    const HINTS = { accents: "Revisa los acentos.", close: "Casi: revisa una o dos letras.", different: "La palabra no coincide.", empty: "No escribiste nada.",
      glottal: "Revisa el saltillo (').", long_vowel: "Revisa las vocales largas: se escriben dobles (aa, ee, ii, oo, uu)." };
    const lex = c.direction === "es-yaq";
    const fb = done ? '<div class="fb ' + (c.isCorrect ? "ok" : "bad") + '" role="status">' + (c.isCorrect ? "Correcto." : esc(HINTS[g.hint] || "Incorrecto.") + " Respuesta esperada: «" + esc(c.expected) + "»" + (c.accepted && c.accepted.length > 1 ? " (también se acepta: " + c.accepted.slice(1).map(esc).join(", ") + ")" : "")) +
      (!c.isCorrect && c.answerText != null ? "<small>Escribiste: «" + esc(c.answerText) + "»</small>" : "") + "</div>" : "";
    const info = done && c.info ? '<div class="explain"><div class="wmeta">' + StatusBadge(c.info.status) + "</div>" + (c.info.context ? '<p class="small">' + esc(c.info.context) + "</p>" : "") + SourceLine(c.info.sources) +
      '<a class="link" href="#/diccionario/palabra/' + esc(c.info.key) + '">' + I("book", 16) + "Ver ficha en el diccionario</a></div>" : "";
    return '<div class="panel">' + (lex ? LexNote() : DemoNote("Ejercicio de demostración: escribes en español el significado de una palabra demo.")) +
      Bar(answeredCount(r), r.total, "", "Progreso de la ronda") + '<div class="meta"><span>Palabra ' + (g.idx + 1) + " de " + r.total + "</span><span>Dificultad " + esc(c.band) + "</span></div>" +
      (lex ? '<p class="q-label">Escribe en Jiak noki</p><p class="q-word">' + esc(c.prompt) + "</p>" : '<p class="q-label">Escribe el significado de</p><p class="q-word">' + esc(c.prompt) + "</p>") +
      '<form id="w-form" autocomplete="off"><label class="sr" for="w-in">Tu respuesta</label><input id="w-in" class="write-input" maxlength="80" autocapitalize="off" spellcheck="false" ' + (done ? 'disabled value="' + esc(c.answerText || "") + '"' : "") + ">" +
      (done ? "" : '<p></p><div class="actions"><button class="btn" type="submit">Comprobar</button>' + (lex ? '<button class="btn ghost small" type="button" data-act="ins-glottal" aria-label="Insertar saltillo">Insertar saltillo &#39;</button>' : "") + "</div>") + "</form>" + fb + info + (g.err ? '<div class="form-error" role="alert">' + esc(g.err) + "</div>" : "") +
      (done ? '<p></p><div class="actions"><button class="btn" data-act="g-next">' + (allAnswered(r) ? "Ver resultados" : "Siguiente") + "</button></div>" : "") + "</div>";
  }
  function PlayMemory(g) {
    const r = g.round, f = g.flip || {};
    const cards = r.cards.map((c) => {
      const open = c.matched || f[c.position] !== undefined, miss = g.miss && g.miss.includes(c.position);
      const text = c.matched ? c.text : f[c.position];
      return '<button class="card' + (c.matched ? " matched" : open ? " open" : "") + (miss ? " miss" : "") + '" data-card="' + c.position + '"' + (c.matched || open || g.lock ? " disabled" : "") +
        ' aria-label="' + (open ? "Tarjeta: " + esc(text) : "Tarjeta " + (c.position + 1) + ", boca abajo") + '">' + (open ? esc(text) : '<svg class="back" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l9 9-9 9-9-9z"/></svg>') + "</button>";
    }).join("");
    const finished = r.matched === r.pairs || r.attempts >= r.maxAttempts;
    return '<div class="panel">' + RoundNote(g) + Bar(r.matched, r.pairs, "sage", "Parejas encontradas") +
      '<div class="meta"><span>Parejas: ' + r.matched + " de " + r.pairs + "</span><span>Intentos: " + r.attempts + " de " + r.maxAttempts + "</span></div>" +
      '<div class="cards" role="group" aria-label="Tablero de memorama">' + cards + "</div>" + '<p class="sr" role="status">' + esc(g.live || "") + "</p>" + (g.err ? '<div class="form-error" role="alert">' + esc(g.err) + "</div>" : "") +
      (finished ? '<p></p><div class="banner">' + (r.matched === r.pairs ? "¡Encontraste todas las parejas!" : "Se agotaron los intentos.") + '</div><div class="actions"><button class="btn" data-act="g-finish">Ver resultados</button></div>' : "") + "</div>";
  }
  const answeredCount = (r) => r.challenges.filter((c) => c.answered).length;
  const allAnswered = (r) => r.challenges.every((c) => c.answered);
  const firstOpen = (r) => { const i = r.challenges.findIndex((c) => !c.answered); return i < 0 ? r.challenges.length - 1 : i; };

  function Results(g) {
    const r = g.result, lv = r.xp.level, m = MODS[g.mod];
    const XPL = (t) => ({ round_complete: "Ronda completada", correct_answers: g.mod === "memorama" ? "Parejas encontradas" : "Respuestas correctas", perfect_round: "Ronda perfecta", streak_bonus: "Racha de días" }[t] ||
      (t.startsWith("achievement:") ? "Logro: " + ((S.me.achievementCatalog.find((a) => a.id === t.slice(12)) || {}).label || t.slice(12)) : t));
    const xpLines = r.xp.events.map((e) => "<li><span>" + esc(XPL(e.type)) + "</span><b>+" + e.amount + "</b></li>").join("") || '<li><span class="muted">Sin XP por actividad (límite diario alcanzado)</span><b>+0</b></li>';
    const scoreLine = g.mod === "memorama" ? r.score.correct + " de " + r.score.total + " parejas" : r.score.correct + " de " + r.score.total;
    const review = g.round && g.round.challenges ? g.round.challenges.filter((c) => c.answered && !c.isCorrect) : [];
    const reviewHtml = r.toReview ? (r.toReview.length ? '<div class="sep"><h3>Para repasar</h3><p class="small muted">Estas palabras volverán pronto en tus repasos.</p><ul class="lines review">' +
      r.toReview.map((w) => '<li><span><b lang="yaq">' + esc(w.word) + "</b> → " + esc(w.meaning) + '</span><a class="link" href="#/diccionario/palabra/' + esc(w.key) + '">Ver ficha</a></li>').join("") + "</ul></div>" : '<p class="muted" style="margin-top:16px">Sin errores en esta ronda.</p>')
      : g.mod === "memorama" ? "" : review.length ? '<div class="sep"><h3>Para repasar</h3><ul class="lines review">' + review.map((c) => "<li><b>" + esc(c.prompt || c.transcript) + "</b> → " +
      esc(c.expected || (c.options.find((o) => o.id === c.correctOptionId) || {}).text) + "</li>").join("") + "</ul></div>" : '<p class="muted" style="margin-top:16px">Respondiste todo bien en esta ronda.</p>';
    const lessonHtml = r.lesson ? '<div class="banner' + (r.lesson.passed ? "" : " warn") + '">' + (r.lesson.passed ? "¡Lección completada!" : "Aún no se completa la lección: necesitas al menos " + pct(r.lesson.threshold) + " de aciertos. Repasa las palabras e inténtalo de nuevo.") + "</div>" : "";
    return '<div class="panel">' + RoundNote(g) + lessonHtml + (r.duplicate ? '<div class="banner">Esta ronda ya estaba registrada: no se sumó nada de nuevo.</div>' : "") +
      "<h2>Resultados de la ronda</h2>" + '<div class="big-score">' + scoreLine + "</div>" + Bar(r.score.correct, r.score.total, "sage", "Resultado") +
      (g.mod === "memorama" ? '<p class="muted" style="margin-top:8px">Intentos usados: ' + r.board.attempts + " de " + r.board.maxAttempts + " · eficiencia " + pct(r.score.value) + "</p>" : "") +
      '<div class="sep r"><h3>Rating · ' + esc(m.short) + '</h3><ul class="lines"><li><span>Antes → después</span><b>' + r.rating.before + " → " + r.rating.after + ' <span class="' + (r.rating.delta >= 0 ? "up" : "down") + '">(' + sg(r.rating.delta) + ")</span></b></li>" +
      "<li><span>Rendimiento esperado / obtenido</span><b>" + pct(r.rating.expected) + " / " + pct(r.score.value) + "</b></li><li><span>Dificultad media de la ronda</span><b>" + Math.round(r.score.difficulty) + " (" + band(r.score.difficulty) + ")</b></li></ul></div>" +
      '<div class="sep"><h3>XP y nivel</h3>' + (lv.level > r.xp.levelBefore ? '<div class="banner">¡Subiste al nivel ' + lv.level + "!</div>" : "") +
      '<ul class="lines">' + xpLines + "<li><span><b>XP ganada</b></span><b>+" + r.xp.gained + '</b></li></ul><p class="small muted" style="margin:8px 0 6px">Nivel ' + lv.level + " · " + lv.xpIntoLevel + " / " + lv.xpForNext + " XP</p>" + Bar(lv.xpIntoLevel, lv.xpForNext, "", "Progreso de nivel") + "</div>" +
      '<p class="small muted" style="margin-top:16px">El rating y la XP son independientes: perder rating nunca resta XP.' + (r.streak.current >= 2 ? " Racha: " + r.streak.current + " días." : "") + "</p>" + reviewHtml +
      '<p></p><div class="actions">' + (g.lessonId ? '<a class="btn" href="#/aprender/' + esc(g.lessonId) + '">Volver a la lección</a><button class="btn ghost" data-act="g-start">Repetir evaluación</button>'
        : '<button class="btn" data-act="g-start">' + (g.review ? "Repasar otra vez" : "Jugar otra vez") + '</button><a class="btn ghost" href="#/clasificacion/' + g.mod + '">Ver clasificación</a><a class="btn ghost" href="#/aprender">Aprender</a>') + "</div></div>";
  }

  async function gameAction(act, el) {
    const g = S.game; if (g.busy) return;
    const run = async (fn) => { g.busy = true; g.err = null; try { await fn(); } catch (e) { if (e.status === 410 || e.status === 409 && /abandon|ya no admite/i.test(e.message)) { g.error = e; } else g.err = e.message; renderGame(); } finally { g.busy = false; } };
    if (act === "g-rules") { g.phase = "rules"; g.error = null; return renderGame(); }
    if (act === "g-intro") { g.phase = "intro"; g.error = null; g.stats = await api("GET", "/api/me/stats?modality=" + g.mod); g.resume = (await api("GET", "/api/rounds/current?modality=" + g.mod)).round; return renderGame(); }
    if (act === "g-start" || act === "g-resume") return run(async () => {
      const body = { modality: g.mod }; if (g.lessonId) body.lessonId = g.lessonId; if (g.review) body.review = true;
      g.round = act === "g-resume" && g.resume ? g.resume : await api("POST", "/api/rounds", body);
      g.phase = "play"; g.result = null; g.error = null; g.plays = 0; g.showT = false; g.flip = {}; g.miss = null; g.lock = false; g.live = "";
      if (g.round.type === "memory") { if (g.round.pending) g.flip[g.round.pending.position] = g.round.pending.text; }
      else g.idx = firstOpen(g.round);
      renderGame(g.round.type === "writing" ? "#w-in" : null);
    });
    if (act === "g-next") {
      if (allAnswered(g.round)) return finish();
      g.idx = firstOpen(g.round); g.plays = 0; g.showT = false; g.hint = null; return renderGame(g.round.type === "writing" ? "#w-in" : null);
    }
    if (act === "g-finish") return finish();
    if (act === "a-play") { const c = g.round.challenges[g.idx]; if (g.plays >= 3) return; g.plays++; el.disabled = true; await playTones(c.media); renderGame('[data-act="a-play"]'); return; }
    if (act === "a-tr") { g.showT = !g.showT; return renderGame('[data-act="a-tr"]'); }
    function finish() { return run(async () => { g.result = await api("POST", "/api/rounds/" + g.round.roundId + "/complete"); g.phase = "results"; await refreshMe(); g.stats = await api("GET", "/api/me/stats?modality=" + g.mod); renderGame(); }); }
  }
  async function answerChoice(optId) {
    const g = S.game, c = g.round.challenges[g.idx]; if (g.busy || c.answered) return;
    g.busy = true; g.err = null;
    try { const res = await api("POST", "/api/rounds/" + g.round.roundId + "/answer", { position: c.position, optionId: optId });
      Object.assign(c, { answered: true, isCorrect: res.isCorrect, chosen: optId, correctOptionId: res.correctOptionId, info: res.info || null }); }
    catch (e) { if (e.status === 410) g.error = e; else g.err = e.message; }
    finally { g.busy = false; }
    renderGame('[data-act="g-next"]');
  }
  async function answerWriting(text) {
    const g = S.game, c = g.round.challenges[g.idx]; if (g.busy || c.answered) return;
    g.busy = true; g.err = null;
    try { const res = await api("POST", "/api/rounds/" + g.round.roundId + "/answer", { position: c.position, text });
      Object.assign(c, { answered: true, isCorrect: res.isCorrect, expected: res.expected, accepted: res.accepted, answerText: text, info: res.info || null }); g.hint = res.hint; }
    catch (e) { if (e.status === 410) g.error = e; else g.err = e.message; }
    finally { g.busy = false; }
    renderGame(S.game.err ? "#w-in" : '[data-act="g-next"]');
  }
  async function flipCard(pos) {
    const g = S.game, r = g.round; if (g.busy || g.lock) return;
    g.busy = true; g.err = null;
    try {
      const res = await api("POST", "/api/rounds/" + r.roundId + "/answer", { position: pos });
      g.flip[pos] = res.text; r.attempts = res.attempts;
      if (res.first) { g.live = "Tarjeta: " + res.text; renderGame('[data-card]:not([disabled])'); }
      else {
        g.flip[res.previous.position] = res.previous.text;
        if (res.match) { [pos, res.previous.position].forEach((p) => { const c = r.cards[p]; c.matched = true; c.text = g.flip[p]; }); r.matched = res.matched; g.flip = {}; g.live = "Pareja encontrada: " + res.previous.text + " y " + res.text; renderGame('[data-card]:not([disabled]), [data-act="g-finish"]'); }
        else {
          g.miss = [pos, res.previous.position]; g.lock = true; g.live = "No forman pareja: " + res.previous.text + " y " + res.text; renderGame("#none");
          setTimeout(() => { g.flip = {}; g.miss = null; g.lock = false; renderGame(r.attempts >= r.maxAttempts ? '[data-act="g-finish"]' : '[data-card]:not([disabled])'); }, settings.motion === "reduce" ? 1600 : 1100);
        }
      }
    } catch (e) { if (e.status === 410) g.error = e; else g.err = e.message; renderGame(); }
    finally { g.busy = false; }
  }

  /* ===================== Clasificación ===================== */
  async function viewBoard(mod) {
    mod = MODS[mod] ? mod : (S.boardMod || "vocabulario"); S.boardMod = mod;
    const season = S.boardSeason && S.boardSeason.mod === mod ? S.boardSeason.id : "";
    setView('<div class="page-head"><div><h1>Clasificación</h1><p class="muted">Cada modalidad tiene su propia clasificación. El rating no se reinicia entre temporadas.</p></div></div>' +
      '<div class="seg" role="tablist" aria-label="Modalidad">' + MOD_IDS.map((id) => '<button role="tab" data-board="' + id + '" aria-selected="' + (id === mod) + '">' + esc(MODS[id].short) + "</button>").join("") + "</div><p></p>" +
      '<div id="board-body">' + Loading() + "</div>", "Clasificación");
    const [lb, stats, seasons] = await Promise.all([api("GET", "/api/leaderboard?modality=" + mod + (season ? "&season=" + encodeURIComponent(season) : "")), api("GET", "/api/me/stats?modality=" + mod), api("GET", "/api/seasons?modality=" + mod)]);
    const me = S.me, mine = lb.me;
    const seasonSel = '<div class="field" style="margin:0"><label for="season">Temporada</label><select id="season" data-act="season">' + seasons.seasons.map((s) => '<option value="' + esc(s.id) + '"' + (s.id === lb.season ? " selected" : "") + ">" + esc(s.id) + (s.id === seasons.current ? " (actual)" : s.closed ? " (cerrada)" : "") + "</option>").join("") + "</select></div>";
    const posCard = '<div class="panel pad"><h2 style="font-size:1.15em;margin-bottom:10px">Tu posición</h2>' + (mine ? '<div class="empty">' + Avatar(me.profile.avatarKey, "lg") + '<div><b style="font-size:1.6em">#' + mine.rank + "</b><span class=\"muted\">" + esc(me.profile.displayName) + " · rating " + num(mine.rating) + "</span></div></div>"
      : '<p class="muted" style="margin:0">Aún no apareces en esta temporada de ' + esc(MODS[mod].short) + '. Completa una ronda para entrar.</p><p></p><a class="btn small" href="#/juegos/' + mod + '">Jugar ' + esc(MODS[mod].short) + "</a>") + "</div>";
    const list = '<section class="panel"><div class="panel-head">' + I("trophy", 24) + "<h2>Temporada " + esc(lb.season) + "</h2></div><div class=\"panel-body\">" + seasonSel + "<p></p>" +
      (lb.demoCount ? '<div class="demo-note" role="note">' + I("info", 18) + "<span>Hay pocos jugadores reales (" + lb.realCount + "). Se muestran " + lb.demoCount + " filas de <b>demostración</b> marcadas como tales; no son usuarios reales.</span></div>" : "") +
      (lb.entries.length ? '<ul class="rows">' + lb.entries.map(LeaderRow).join("") + "</ul>" : '<p class="muted">Sin participantes en esta temporada.</p>') + "</div></section>";
    const statsHtml = '<section class="panel"><div class="panel-head">' + I("star", 24) + "<h2>Tus estadísticas · " + esc(MODS[mod].short) + '</h2></div><div class="panel-body">' +
      (stats.unplayed ? '<p class="muted">Todavía no juegas esta modalidad. Tu rating inicial es ' + stats.rating + ".</p>" :
      '<div class="tiles"><div class="tile"><small>Rating actual</small><b>' + stats.rating + '</b></div><div class="tile"><small>Máximo histórico</small><b>' + stats.peak + "</b></div>" +
      '<div class="tile"><small>Victorias</small><b class="up">' + stats.wins + '</b></div><div class="tile"><small>Derrotas</small><b class="down">' + stats.losses + "</b></div>" +
      '<div class="tile"><small>Rondas</small><b>' + stats.rounds + '</b></div><div class="tile"><small>Precisión</small><b>' + pct(stats.accuracy) + "</b></div></div>" +
      '<p class="muted small" style="margin:10px 0">Victoria: la ronda subió tu rating (rendiste más de lo esperado). Derrota: lo bajó.' + (stats.draws ? " Empates: " + stats.draws + "." : "") + "</p>" +
      "<h3 style=\"font-size:1em;margin:12px 0 4px\">Evolución del rating</h3>" + Chart(stats.evolution)) + "</div></section>";
    const perMod = '<section class="panel"><div class="panel-head">' + I("games", 24) + '<h2>Resultados por modalidad</h2></div><div class="panel-body scroll-x"><table><thead><tr><th scope="col">Modalidad</th><th scope="col">Rating</th><th scope="col">Máximo</th><th scope="col">Victorias</th><th scope="col">Derrotas</th><th scope="col">Rondas</th></tr></thead><tbody>' +
      MOD_IDS.map((id) => { const r = me.ratings.find((x) => x.modality === id); return "<tr><th scope=\"row\">" + esc(MODS[id].short) + "</th>" + (r ? "<td>" + r.rating + "</td><td>" + r.peak + "</td><td>" + r.wins + "</td><td>" + r.losses + "</td><td>" + r.rounds + "</td>" : '<td colspan="5" class="muted">Sin rondas</td>') + "</tr>"; }).join("") +
      "</tbody></table></div></section>";
    const xpPanel = '<section class="panel pad"><h2 style="font-size:1.15em;margin-bottom:6px">Experiencia (independiente del rating)</h2><p class="muted small">La XP y el nivel no influyen en la clasificación.</p><div class="tiles"><div class="tile"><small>Nivel</small><b>' + me.xp.level + '</b></div><div class="tile"><small>XP acumulada</small><b>' + num(me.xp.total) + "</b></div></div></section>";
    const hist = '<section class="panel"><div class="panel-head">' + I("book", 24) + '<h2>Historial de temporadas</h2></div><div class="panel-body"><ul class="lines">' + seasons.seasons.map((s) => "<li><span>" + esc(s.id) + (s.id === seasons.current ? " · actual" : s.closed ? " · cerrada" : "") + "</span><b>" +
      (s.mine ? (s.mine.rank ? "#" + s.mine.rank + " · " : "") + s.mine.finalRating + " · " + s.mine.rounds + " rondas" : '<span class="muted">Sin participación</span>') + "</b></li>").join("") + "</ul></div></section>";
    const body = $("#board-body"); if (!body) return;
    body.innerHTML = '<div class="grid2"><div class="stack">' + posCard + list + hist + '</div><div class="stack">' + statsHtml + xpPanel + perMod + "</div></div>"; applyBars(body);
  }
  function Chart(ev) {
    if (!ev || ev.length < 2) return '<p class="muted small">Juega al menos dos rondas para ver la evolución.</p>';
    const W = 520, H = 160, P = 28, vals = ev.map((e) => e.rating), lo = Math.min.apply(null, vals) - 10, hi = Math.max.apply(null, vals) + 10;
    const x = (i) => P + (i * (W - P * 2)) / (ev.length - 1), y = (v) => H - P + 6 - ((v - lo) / (hi - lo)) * (H - P * 1.6);
    const pts = ev.map((e, i) => x(i).toFixed(1) + "," + y(e.rating).toFixed(1)).join(" ");
    return '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Evolución del rating: de ' + vals[0] + " a " + vals[vals.length - 1] + " en " + vals.length + ' rondas">' +
      '<line class="g" x1="' + P + '" y1="' + y(hi - 10) + '" x2="' + (W - P) + '" y2="' + y(hi - 10) + '"/><line class="g" x1="' + P + '" y1="' + y(lo + 10) + '" x2="' + (W - P) + '" y2="' + y(lo + 10) + '"/>' +
      '<text x="0" y="' + (y(hi - 10) + 4) + '">' + (hi - 10) + '</text><text x="0" y="' + (y(lo + 10) + 4) + '">' + (lo + 10) + "</text>" +
      '<polyline class="l" points="' + pts + '"/>' + ev.map((e, i) => '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(e.rating).toFixed(1) + '" r="3"><title>' + e.rating + " (" + sg(e.delta) + ")</title></circle>").join("") + "</svg>";
  }

  /* ===================== Perfil ===================== */
  async function viewProfile(note) {
    const me = await refreshMe();
    const got = new Set(me.achievements.map((a) => a.id));
    setView('<div class="page-head"><div><h1>Perfil</h1><p class="muted">Tu cuenta, tu progreso y tu historial.</p></div></div>' +
      '<div class="grid2"><div class="stack"><section class="panel pad"><div class="empty">' + Avatar(me.profile.avatarKey, "lg") + '<div><h2 style="font-size:1.5em">' + esc(me.profile.displayName) + '</h2><span class="muted">Miembro desde ' + fmtDate(me.account.createdAt) + "</span></div></div><p></p>" +
      (typeof note === "string" && note ? '<div class="form-ok" role="status">' + esc(note) + "</div>" : "") + '<div id="pf-err"></div>' +
      '<form id="pf"><div class="field"><label for="pf-name">Nombre visible</label><input id="pf-name" name="displayName" maxlength="20" minlength="3" value="' + esc(me.profile.displayName) + '"></div>' +
      '<div class="field"><span id="pf-av"><b>Avatar</b></span><div class="avatars" role="radiogroup" aria-labelledby="pf-av">' + Object.keys(AVATAR_LABEL).map((k) => '<button type="button" role="radio" aria-checked="' + (me.profile.avatarKey === k) + '" data-av="' + k + '" aria-label="' + AVATAR_LABEL[k] + '">' + Avatar(k) + "</button>").join("") + "</div></div>" +
      '<button class="btn" type="submit">Guardar cambios</button></form></section>' +
      '<section class="panel pad"><h2 style="font-size:1.2em;margin-bottom:10px">Experiencia y nivel</h2><div class="tiles"><div class="tile"><small>Nivel</small><b>' + me.xp.level + '</b></div><div class="tile"><small>XP acumulada</small><b>' + num(me.xp.total) + "</b></div>" +
      '<div class="tile"><small>Racha actual</small><b>' + me.streak.current + ' d</b></div><div class="tile"><small>Mejor racha</small><b>' + me.streak.best + " d</b></div></div>" + '<p class="small muted" style="margin:12px 0 6px">' + me.xp.xpIntoLevel + " / " + me.xp.xpForNext + " XP para el nivel " + (me.xp.level + 1) + "</p>" + Bar(me.xp.xpIntoLevel, me.xp.xpForNext, "", "Progreso de nivel") + "</section>" +
      '<section class="panel pad"><h2 style="font-size:1.2em;margin-bottom:10px">Logros</h2><ul class="lines">' + me.achievementCatalog.map((a) => { const u = me.achievements.find((x) => x.id === a.id);
        return "<li><span>" + (u ? I("star", 18) : I("lock", 18)) + "</span><span style=\"flex:1\">" + esc(a.label) + ' <span class="muted small">(+' + a.xp + " XP)</span></span><b>" + (u ? fmtDate(u.at) : '<span class="muted">Pendiente</span>') + "</b></li>"; }).join("") + "</ul></section></div>" +
      '<div class="stack"><section class="panel pad" id="pf-learn"><h2 style="font-size:1.2em;margin-bottom:10px">Aprendizaje</h2>' + Loading() + "</section>" +
      '<section class="panel pad"><h2 style="font-size:1.2em;margin-bottom:10px">Rating por modalidad</h2><p class="muted small">Cada rating es independiente.</p><ul class="lines">' + MOD_IDS.map((id) => { const r = me.ratings.find((x) => x.modality === id);
        return "<li><span>" + esc(MODS[id].short) + "</span><b>" + (r ? r.rating + ' <span class="muted small">máx. ' + r.peak + "</span>" : '<span class="muted">Sin rondas</span>') + "</b></li>"; }).join("") + '</ul><p></p><a class="btn ghost small" href="#/clasificacion">Ver clasificación y estadísticas</a></section>' +
      '<section class="panel"><div class="panel-head"><h2>Historial de partidas</h2></div><div class="panel-body scroll-x" id="pf-hist">' + Loading() + "</div></section></div></div>", "Perfil");
    let av = me.profile.avatarKey;
    $$("#pf [data-av]").forEach((b) => b.addEventListener("click", () => { av = b.dataset.av; $$("#pf [data-av]").forEach((x) => x.setAttribute("aria-checked", String(x === b))); }));
    $("#pf").addEventListener("submit", async (ev) => {
      ev.preventDefault(); const name = $("#pf-name").value, body = {};
      if (name.trim() !== me.profile.displayName) body.displayName = name; if (av !== me.profile.avatarKey) body.avatarKey = av;
      const ne = body.displayName !== undefined ? nameError(body.displayName) : null;
      if (ne) { $("#pf-err").innerHTML = '<div class="form-error" role="alert">' + esc(ne) + "</div>"; $("#pf-name").focus(); return; }
      if (!Object.keys(body).length) { $("#pf-err").innerHTML = '<div class="form-ok" role="status">No hay cambios que guardar.</div>'; return; }
      try { await api("PATCH", "/api/me/profile", body); viewProfile("Cambios guardados."); } catch (e) { $("#pf-err").innerHTML = '<div class="form-error" role="alert">' + esc(e.message) + "</div>"; }
    });
    api("GET", "/api/learning").then((lr) => { const el = $("#pf-learn"); if (!el) return;
      el.innerHTML = '<h2 style="font-size:1.2em;margin-bottom:10px">Aprendizaje</h2><p class="muted small">Tu avance en el curso es independiente del rating.</p><div class="tiles"><div class="tile"><small>Avance del curso</small><b>' + pct(lr.course.percent) + '</b></div><div class="tile"><small>Lecciones</small><b>' + lr.course.lessonsCompleted + " / " + lr.course.lessonsAvailable +
        '</b></div><div class="tile"><small>Palabras aprendidas</small><b>' + lr.words.wordsLearned + '</b></div><div class="tile"><small>Para repasar</small><b>' + lr.words.dueForReview + "</b></div></div>" +
        '<h3 style="font-size:1.05em;margin:16px 0 8px">Diccionario</h3><div class="tiles"><div class="tile"><small>Disponibles</small><b>' + lr.dictionary.available + '</b></div><div class="tile"><small>Estudiadas</small><b>' + lr.dictionary.studied +
        '</b></div><div class="tile"><small>Aprendidas</small><b>' + lr.dictionary.learned + '</b></div><div class="tile"><small>Pendientes</small><b>' + lr.dictionary.pending + '</b></div><div class="tile"><small>Favoritas</small><b>' + lr.dictionary.favorites +
        '</b></div><div class="tile"><small>Necesitan repaso</small><b>' + lr.dictionary.needReview + '</b></div></div><p class="small muted" style="margin:8px 0 6px">Progreso: ' + pct(lr.dictionary.percent) + " de las palabras disponibles</p>" + Bar(lr.dictionary.learned, lr.dictionary.available, "sage", "Progreso del diccionario") +
        '<p class="small muted">«Aprendida» es tu progreso personal; no significa que la palabra esté validada lingüísticamente.</p><p></p><div class="actions"><a class="btn ghost small" href="#/aprender/progreso">Ver progreso detallado</a><a class="btn ghost small" href="#/diccionario/mis-palabras">Mis palabras</a></div>'; applyBars(el); })
      .catch((e) => { const el = $("#pf-learn"); if (el) el.innerHTML = ErrorBox(e); });
    try {
      const h = await api("GET", "/api/me/history?limit=20"), el = $("#pf-hist"); if (!el) return;
      el.innerHTML = h.rounds.length ? "<table><thead><tr><th scope=\"col\">Fecha</th><th scope=\"col\">Modalidad</th><th scope=\"col\">Resultado</th><th scope=\"col\">Rating</th></tr></thead><tbody>" +
        h.rounds.map((r) => "<tr><td>" + fmtDate(r.at) + "</td><td>" + esc(MOD_LABEL(r.modality)) + "</td><td>" + r.correct + "/" + r.total + "</td><td>" + r.after + ' <span class="' + (r.delta >= 0 ? "up" : "down") + '">(' + sg(r.delta) + ")</span></td></tr>").join("") + "</tbody></table>"
        : '<p class="muted">Aún no has completado rondas.</p>';
    } catch (e) { const el = $("#pf-hist"); if (el) el.innerHTML = ErrorBox(e); }
  }

  /* ===================== Aprender Jiak Noki (curso) ===================== */
  async function viewLearn(arg) {
    if (arg === "diccionario") { location.replace("#/diccionario/mis-palabras"); return; }
    if (arg === "progreso") return viewLearningProgress();
    if (arg) return viewLesson(arg);
    setView('<div class="page-head"><div><h1>Aprender Jiak Noki</h1><p class="muted">Primero aprendes, después practicas. Cada palabra muestra su fuente y su estado de validación.</p></div></div><div id="learn">' + Loading() + "</div>", "Aprender");
    const [c, lr] = await Promise.all([api("GET", "/api/course"), api("GET", "/api/learning")]);
    const el = $("#learn"); if (!el) return;
    const due = lr.words.dueForReview;
    el.innerHTML = '<section class="panel pad learn-head"><div class="tiles"><div class="tile"><small>Avance del curso</small><b>' + pct(c.percent) + '</b></div><div class="tile"><small>Lecciones completadas</small><b>' + c.lessonsCompleted + " / " + c.lessonsAvailable + "</b></div>" +
      '<div class="tile"><small>Palabras aprendidas</small><b>' + lr.words.wordsLearned + '</b></div><div class="tile"><small>Para repasar hoy</small><b>' + due + "</b></div></div><p></p>" + Bar(c.lessonsCompleted, c.lessonsAvailable, "sage", "Avance del curso") +
      '<p></p><div class="actions">' + (due ? '<a class="btn" href="#/juegos/vocabulario/repaso">' + I("repeat", 18) + "Repasar " + due + " palabra" + (due === 1 ? "" : "s") + "</a>" : "") +
      '<a class="btn ghost small" href="#/diccionario">' + I("book", 18) + 'Diccionario</a><a class="btn ghost small" href="#/aprender/progreso">' + I("star", 18) + "Mi progreso</a></div></section>" +
      '<div class="demo-note lex" role="note">' + I("info", 18) + "<span>" + esc(DEMO_TEXT) + "</span></div>" +
      '<div class="units">' + c.units.map((u, i) => '<section class="panel unit' + (u.unlocked ? "" : " locked") + '" aria-labelledby="ut-' + u.id + '"><div class="unit-head"><span class="unit-num" aria-hidden="true">' + ROMAN[i] + "</span><div><h2 id=\"ut-" + u.id + "\">Unidad " + (i + 1) + ". " + esc(u.title) + "</h2><p class=\"muted small\">" + esc(u.desc) + "</p></div>" +
        (u.unlocked ? '<span class="chip">' + u.completed + " / " + u.available + "</span>" : '<span class="chip">' + I("lock", 14) + "Bloqueada</span>") + "</div>" +
        (u.unlocked ? "" : '<p class="small muted">Completa todas las lecciones disponibles de la unidad anterior para desbloquearla.</p>') +
        '<ul class="lessons">' + u.lessons.map((l) => "<li>" + (u.unlocked && l.available ? '<a class="lesson" href="#/aprender/' + esc(l.id) + '">' : '<div class="lesson off">') +
          '<span class="lico">' + (l.completed ? I("check", 18) : !l.available ? I("info", 18) : l.type === "lectura" ? I("book", 18) : I("games", 18)) + '</span><span class="ltitle">' + esc(l.title) +
          '<small class="muted">' + (!l.available ? "Pendiente de contenido" : l.type === "lectura" ? "Lectura" : l.type === "practica" ? "Práctica" : l.words + " palabras" + (l.words > l.approvedWords ? " · " + (l.words - l.approvedWords) + " en revisión" : "")) +
          (l.completed ? " · Completada" : l.studied ? " · Estudiada" : "") + "</small></span>" + (u.unlocked && l.available ? I("chev", 18) + "</a>" : "</div>") + "</li>").join("") + "</ul></section>").join("") + "</div>";
  }

  // Lección: presentación → explicación → palabras nuevas → práctica → evaluación (juego) → resultados y repaso.
  async function viewLesson(id) {
    setView('<div id="lesson">' + Loading() + "</div>", "Lección");
    let data;
    try { data = await api("GET", "/api/course/lessons/" + encodeURIComponent(id)); }
    catch (e) { return setView('<div class="panel pad"><h1>Lección no disponible</h1><p>' + esc(e.message) + '</p><a class="btn" href="#/aprender">Volver al curso</a></div>', "Lección"); }
    S.lesson = { data, step: 0, card: 0, flip: false };
    renderLesson();
  }
  function lessonSteps(d) {
    if (d.type === "pendiente") return ["Presentación"];
    if (d.type === "lectura") return ["Presentación", "Explicación", "Ejemplos"];
    if (d.type === "practica") return ["Presentación", "Práctica"];
    return ["Presentación", "Explicación", "Palabras nuevas", "Práctica", "Evaluación"];
  }
  function lessonStep(n) { S.lesson.step = n; S.lesson.flip = false; renderLesson(); }
  async function lessonStudy() {
    const L = S.lesson; try { const r = await api("POST", "/api/course/lessons/" + L.data.id + "/study"); L.studied = true; L.completedNow = r.completed; } catch (e) { L.err = e.message; }
    if (L.data.type === "lectura") return renderLesson();
    lessonStep(L.step + 1);
  }
  function renderLesson(focusSel) {
    const L = S.lesson, d = L.data, steps = lessonSteps(d), st = Math.min(L.step, steps.length - 1), name = steps[st];
    const nav = (prev, next, nextLabel) => '<div class="actions">' + (prev ? '<button class="btn ghost" data-act="l-step" data-step="' + (st - 1) + '">Anterior</button>' : "") + (next || "") + "</div>";
    const nextBtn = (label) => '<button class="btn" data-act="l-step" data-step="' + (st + 1) + '">' + esc(label || "Siguiente") + "</button>";
    const approved = d.entries.filter((e) => e.status !== "en_revision" && e.status !== "pendiente_hablante");
    let body = "";
    if (name === "Presentación") body = '<p class="lead">' + esc(d.intro) + "</p>" + (d.type === "pendiente" ? '<div class="demo-note" role="note">' + I("info", 18) + "<span><b>Lección pendiente.</b> " + esc(d.pendingReason) + "</span></div>" + nav(false, '<a class="btn" href="#/aprender">Volver al curso</a>')
      : d.type === "practica" ? nav(false, nextBtn("Empezar")) : nav(false, nextBtn("Comenzar lección")));
    else if (name === "Explicación") body = (d.explanation.length ? '<ul class="explist">' + d.explanation.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>" : '<p class="muted">Esta lección presenta vocabulario. Revisa cada palabra con calma: su significado, su contexto y su fuente.</p>') +
      (d.refs.length ? '<div class="refs"><h3>Fuentes</h3><ul>' + d.refs.map((r) => "<li>" + esc(r.cita || r.source) + " — " + esc(r.ref) + "</li>").join("") + "</ul></div>" : "") + nav(true, nextBtn());
    else if (name === "Ejemplos") body = (d.examples.length ? '<div class="wgrid">' + d.examples.map((e) => (e.meaning ? WordCard(e, { compact: true }) : '<article class="wcard"><p class="wword" lang="yaq">' + esc(e.word) + "</p></article>")).join("") + "</div>" : "") +
      (d.progress && d.progress.completedAt || L.completedNow ? '<div class="banner">Lección completada.</div>' + nav(true, '<a class="btn" href="#/aprender">Volver al curso</a>')
        : nav(true, '<button class="btn" data-act="l-study">' + I("check", 18) + "Marcar como leída</button>"));
    else if (name === "Palabras nuevas") body = '<p class="muted">' + d.entries.length + " palabras. Las marcadas «En revisión» tienen diferencias entre fuentes: puedes estudiarlas, pero no se evalúan.</p>" +
      '<div class="wgrid">' + d.entries.map((e) => WordCard(e)).join("") + "</div>" + nav(true, '<button class="btn" data-act="l-study">Ya las revisé, practicar</button>');
    else if (name === "Práctica" && d.type === "practica") {
      const route = d.evalModality === "repaso" ? "#/juegos/vocabulario/u5-repaso" : "#/juegos/" + d.evalModality + "/" + d.id;
      body = (d.explanation.length ? '<ul class="explist">' + d.explanation.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>" : "") + '<p class="muted">Se usan las palabras documentadas de las unidades anteriores. La práctica se completa al lograr al menos ' + pct(d.passThreshold) + " de aciertos.</p>" +
        nav(true, '<a class="btn" href="' + route + '">' + I("games", 18) + "Ir a la práctica</a>");
    } else if (name === "Práctica") {
      if (!approved.length) body = '<p class="muted">No hay palabras aprobadas para practicar en esta lección.</p>' + nav(true, nextBtn());
      else {
        const e = approved[L.card % approved.length];
        body = '<p class="muted">Tarjetas de práctica: intenta recordar el significado antes de voltear. Esta práctica no cuenta para tu rating.</p>' +
          '<div class="flash"><p class="small muted">Tarjeta ' + (L.card % approved.length + 1) + " de " + approved.length + '</p><p class="wword" lang="yaq">' + esc(e.word) + "</p>" + (L.flip ? '<p class="wmean">' + esc(e.meaning) + "</p>" + (e.context ? '<p class="small">' + esc(e.context) + "</p>" : "") : "") +
          '<div class="actions"><button class="btn ghost" data-act="l-flip" aria-expanded="' + L.flip + '">' + (L.flip ? "Ocultar" : "Ver significado") + '</button><button class="btn ghost" data-act="l-next-card">Siguiente tarjeta</button></div></div>' + nav(true, nextBtn("Ir a la evaluación"));
      }
    } else if (name === "Evaluación") {
      body = approved.length >= 4 ? '<p>Responde un juego de ' + esc(MODS[d.evalModality].name.toLowerCase()) + " con las palabras de esta lección. Necesitas al menos " + pct(d.passThreshold) + " de aciertos para completarla.</p>" +
        '<p class="small muted">Cuenta para tu XP y para tu rating de ' + esc(MODS[d.evalModality].short) + ". Tu avance en el curso se guarda aparte.</p>" +
        (d.progress && d.progress.completedAt ? '<div class="banner">Ya completaste esta lección (mejor resultado: ' + pct(d.progress.bestScore) + "). Puedes repetirla cuando quieras.</div>" : "") +
        nav(true, '<a class="btn" href="#/juegos/' + d.evalModality + "/" + d.id + '">' + I("games", 18) + "Comenzar evaluación</a>")
        : '<p class="muted">Esta lección aún no tiene suficientes palabras aprobadas (mínimo 4) para evaluarse.</p>' + nav(true, '<a class="btn" href="#/aprender">Volver al curso</a>');
    }
    const stepper = steps.length > 1 ? '<ol class="stepper" aria-label="Pasos de la lección">' + steps.map((x, i) => '<li class="' + (i === st ? "cur" : i < st ? "done" : "") + '"' + (i === st ? ' aria-current="step"' : "") + "><span>" + (i + 1) + "</span>" + esc(x) + "</li>").join("") + "</ol>" : "";
    const v = $("#view");
    v.innerHTML = '<div class="game"><div class="game-top"><a class="link" href="#/aprender">' + I("back", 18) + "Curso</a><h1>" + esc(d.title) + "</h1></div>" + stepper +
      '<div class="panel">' + (L.err ? '<div class="form-error" role="alert">' + esc(L.err) + "</div>" : "") + "<h2>" + esc(name) + "</h2><p></p>" + body + "</div></div>";
    applyBars(v); document.title = d.title + " · Jiak Noki";
    const f = focusSel ? v.querySelector(focusSel) : v.querySelector(".panel h2"); if (f) { if (!focusSel) f.setAttribute("tabindex", "-1"); f.focus({ preventScroll: !!focusSel }); }
    window.scrollTo(0, 0);
  }

  async function viewGlossary() {
    setView('<div class="page-head"><div><h1>Mi diccionario</h1><p class="muted">Las palabras que has estudiado o practicado.</p></div><a class="link" href="#/aprender">' + I("back", 18) + 'Curso</a></div><div id="gl">' + Loading() + "</div>", "Mi diccionario");
    const g = await api("GET", "/api/glossary"), el = $("#gl"); if (!el) return;
    S.gloss = g.entries;
    el.innerHTML = (g.entries.length ? '<div class="field"><label for="gl-q">Buscar</label><input id="gl-q" type="search" placeholder="Palabra en Jiak noki o en español" autocomplete="off"></div><div class="wgrid" id="gl-list">' + g.entries.map((e) => WordCard(e, { compact: true })).join("") + "</div>"
      : '<div class="panel pad"><p class="muted" style="margin:0">Todavía no hay palabras. Estudia una lección para empezar tu diccionario.</p><p></p><a class="btn" href="#/aprender">Ir al curso</a></div>') +
      '<section class="panel pad" style="margin-top:20px"><h2 style="font-size:1.1em;margin-bottom:8px">Fuentes del vocabulario</h2><ul class="lines">' + g.sources.map((f) => "<li><span>" + esc(f.cita) + "</span></li>").join("") + "</ul></section>";
  }
  async function viewLearningProgress() {
    setView('<div class="page-head"><div><h1>Mi progreso de aprendizaje</h1><p class="muted">Independiente del rating de cada modalidad.</p></div><a class="link" href="#/aprender">' + I("back", 18) + 'Curso</a></div><div id="lp">' + Loading() + "</div>", "Mi progreso");
    const lr = await api("GET", "/api/learning"), el = $("#lp"); if (!el) return;
    const EV = { lesson_studied: "Estudiaste", lesson_completed: "Completaste", lesson_attempt: "Intentaste" };
    const title = (id) => { for (const u of (S.courseCache || [])) for (const l of u.lessons) if (l.id === id) return l.title; return id; };
    if (!S.courseCache) { try { S.courseCache = (await api("GET", "/api/course")).units; } catch (_) {} }
    el.innerHTML = '<div class="grid2"><div class="stack"><section class="panel pad"><h2 style="font-size:1.2em;margin-bottom:10px">Curso</h2><div class="tiles"><div class="tile"><small>Avance</small><b>' + pct(lr.course.percent) + '</b></div><div class="tile"><small>Lecciones</small><b>' + lr.course.lessonsCompleted + " / " + lr.course.lessonsAvailable + "</b></div></div><p></p>" + Bar(lr.course.lessonsCompleted, lr.course.lessonsAvailable, "sage", "Avance") +
      '<ul class="lines" style="margin-top:12px">' + lr.course.units.map((u) => "<li><span>" + esc(u.title) + "</span><b>" + (u.unlocked ? u.completed + " / " + u.available : "Bloqueada") + "</b></li>").join("") + "</ul></section>" +
      '<section class="panel pad"><h2 style="font-size:1.2em;margin-bottom:10px">Palabras</h2><div class="tiles"><div class="tile"><small>Estudiadas</small><b>' + lr.words.wordsSeen + '</b></div><div class="tile"><small>Aprendidas</small><b>' + lr.words.wordsLearned + '</b></div><div class="tile"><small>Para repasar</small><b>' + lr.words.dueForReview + "</b></div></div>" +
      '<p class="small muted" style="margin-top:10px">Una palabra cuenta como aprendida tras acertarla dos veces seguidas. Las que fallas vuelven pronto; las que dominas, cada vez con más espacio.</p>' +
      (lr.words.dueForReview ? '<a class="btn small" href="#/juegos/vocabulario/repaso">Repasar ahora</a>' : "") + "</section></div>" +
      '<div class="stack"><section class="panel pad"><h2 style="font-size:1.2em;margin-bottom:10px">Errores frecuentes</h2>' + (lr.topErrors.length ? '<ul class="lines">' + lr.topErrors.map((t) => '<li><span><b lang="yaq">' + esc(t.word) + "</b> — " + esc(t.meaning) + "</span><b>" + t.wrong + " error" + (t.wrong === 1 ? "" : "es") + "</b></li>").join("") + "</ul>" : '<p class="muted" style="margin:0">Sin errores registrados.</p>') + "</section>" +
      '<section class="panel pad"><h2 style="font-size:1.2em;margin-bottom:10px">Resultados por modalidad</h2>' + (lr.modalities.length ? '<ul class="lines">' + lr.modalities.map((m) => "<li><span>" + esc(MOD_LABEL(m.modality)) + "</span><b>" + m.rounds + " rondas · precisión " + pct(m.accuracy) + "</b></li>").join("") + "</ul>" : '<p class="muted" style="margin:0">Aún no hay rondas.</p>') + "</section>" +
      '<section class="panel pad"><h2 style="font-size:1.2em;margin-bottom:10px">Historial</h2>' + (lr.history.length ? '<ul class="lines">' + lr.history.map((h) => "<li><span>" + esc(EV[h.type] || h.type) + " «" + esc(title(h.lessonId)) + "»" + (h.detail && typeof h.detail.score === "number" ? " · " + pct(h.detail.score) : "") + "</span><b>" + fmtDate(h.at) + "</b></li>").join("") + "</ul>" : '<p class="muted" style="margin:0">Aún no hay actividad.</p>') + "</section></div></div>";
    applyBars(el);
  }

  /* ===================== Diccionario: explorar, ficha, estudiar, tarjetas y mis palabras ===================== */
  const DICT_TABS = [["", "Explorar", "book"], ["estudiar", "Estudiar", "cap"], ["tarjetas", "Tarjetas", "repeat"], ["mis-palabras", "Mis palabras", "star"]];
  const CAT_LABEL = (d, id) => ((d.categories.find((c) => c.id === id) || {}).label || id);
  const isMine = (e, f) => { const p = e.progress; return f === "estudiadas" ? !!p : f === "aprendidas" ? !!(p && p.learned) : f === "favoritas" ? !!(p && p.favorite)
    : f === "repaso" ? !!(p && p.due) : f === "pendientes" ? e.approved && !(p && p.learned) : true; };
  function DictHeader(active, c) {
    return '<div class="page-head"><div><h1>Diccionario</h1><p class="muted">Aprende cada palabra antes de encontrarla en los juegos. Todas vienen del mismo banco central.</p></div></div>' +
      (c ? '<div class="tiles dict-tiles"><div class="tile"><small>Disponibles</small><b>' + c.available + '</b></div><div class="tile"><small>Estudiadas</small><b>' + c.studied + '</b></div><div class="tile"><small>Aprendidas</small><b>' + c.learned +
        '</b></div><div class="tile"><small>Para repasar</small><b>' + c.needReview + '</b></div><div class="tile"><small>Favoritas</small><b>' + c.favorites + '</b></div><div class="tile"><small>Progreso</small><b>' + pct(c.percent) + "</b></div></div><p></p>" : "") +
      '<nav class="tabs" aria-label="Secciones del diccionario">' + DICT_TABS.map(([k, l, ic]) => '<a href="#/diccionario' + (k ? "/" + k : "") + '"' + (k === active ? ' aria-current="page"' : "") + ">" + I(ic, 18) + l + "</a>").join("") + "</nav><p></p>";
  }
  async function loadDict() { S.dict = Object.assign({ cat: "todas", q: "" }, S.dict || {}, { data: await api("GET", "/api/dictionary") }); return S.dict.data; }
  async function viewDictionary(arg, arg2) {
    if (arg === "palabra" && arg2) return viewWord(arg2);
    if (arg === "estudiar" || arg === "tarjetas") { setView(DictHeader(arg) + '<div id="dz">' + Loading() + "</div>", "Diccionario"); return startStudy(arg, S.study && S.study.mode === arg ? S.study.set : arg === "tarjetas" ? "srs" : "all", S.study && S.study.mode === arg ? S.study.category : undefined); }
    if (arg === "mis-palabras") { setView(DictHeader("mis-palabras") + '<div id="dz">' + Loading() + "</div>", "Mis palabras"); const d = await loadDict(); $("#view").innerHTML = DictHeader("mis-palabras", d.counts) + '<div id="dz"></div>'; S.mine = S.mine || "estudiadas"; return renderMine(); }
    setView(DictHeader("") + '<div id="dz">' + Loading() + "</div>", "Diccionario");
    const d = await loadDict();
    $("#view").innerHTML = DictHeader("", d.counts) + '<div class="field"><label for="d-q">Buscar en Jiak noki o en español</label><input id="d-q" type="search" autocomplete="off" placeholder="Ej.: maaso, venado, agua" value="' + esc(S.dict.q) + '"></div>' +
      '<div class="seg chips-row" role="group" aria-label="Categorías">' + [{ id: "todas", label: "Todas", count: d.entries.length }].concat(d.categories).map((c) => '<button type="button" data-act="d-cat" data-cat="' + c.id + '" aria-pressed="' + (S.dict.cat === c.id) + '">' + esc(c.label) + ' <span class="muted">' + c.count + "</span></button>").join("") + "</div><p></p>" +
      '<div id="dz"></div>' + (d.counts.inReview ? '<p class="small muted">' + d.counts.inReview + " palabras están «En revisión» por diferencias entre fuentes: se muestran marcadas y no se practican ni se evalúan todavía.</p>" : "");
    renderExplore();
  }
  const norm2 = (t) => String(t || "").toLocaleLowerCase("es").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’‘ʼ]/g, "'");
  function DictCard(e, d) {
    const p = e.progress;
    return '<article class="dcard' + (e.approved ? "" : " rev") + '"><a class="dlink" href="#/diccionario/palabra/' + esc(e.key) + '"><span class="wword" lang="yaq">' + esc(e.word) + '</span><span class="wmean">' + esc(e.meaning) + '</span><span class="small muted">' + esc(CAT_LABEL(d, e.category)) + "</span></a>" +
      '<div class="dfoot"><div class="wmeta">' + (p && p.learned ? '<span class="badge ok">' + I("check", 12) + " Aprendida</span>" : p ? '<span class="badge">Estudiada</span>' : '<span class="badge muted-b">Sin estudiar</span>') + (e.approved ? "" : StatusBadge(e.status)) + "</div>" +
      (e.audio ? '<button class="icon-btn" data-act="play-audio" data-src="' + esc(e.audio.url) + '" aria-label="Escuchar ' + esc(e.word) + '">' + I("speaker", 20) + "</button>" : '<span class="icon-btn off" title="Pronunciación pendiente: aún no hay grabación autorizada" aria-label="Sin audio todavía">' + I("speaker", 20) + "</span>") +
      '<button class="icon-btn fav" data-act="d-fav" data-key="' + esc(e.key) + '" aria-pressed="' + !!(p && p.favorite) + '" aria-label="' + (p && p.favorite ? "Quitar de favoritas: " : "Agregar a favoritas: ") + esc(e.word) + '">' + I("star", 20) + "</button></div></article>";
  }
  function renderExplore(keepFocus) {
    const d = S.dict.data, el = $("#dz"); if (!el) return;
    const q = norm2(S.dict.q.trim());
    const list = d.entries.filter((e) => (S.dict.cat === "todas" || e.category === S.dict.cat) && (!q || norm2(e.word).includes(q) || norm2(e.meaning).includes(q) || e.variants.some((v) => norm2(v).includes(q))));
    $$('[data-act="d-cat"]').forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cat === S.dict.cat)));
    if (!list.length) { el.innerHTML = '<div class="panel pad"><p class="muted" style="margin:0">No hay palabras que coincidan. Solo se incluyen palabras con respaldo en las fuentes; no se agregan traducciones inventadas.</p></div>'; return; }
    const groups = (S.dict.cat === "todas" ? d.categories.map((c) => c.id) : [S.dict.cat]).map((id) => [id, list.filter((e) => e.category === id)]).filter((g) => g[1].length);
    el.innerHTML = '<p class="small muted" role="status">' + list.length + " palabra" + (list.length === 1 ? "" : "s") + "</p>" + groups.map(([id, es]) => '<section class="dgroup"><h2>' + esc(CAT_LABEL(d, id)) + '</h2><div class="dgrid">' + es.map((e) => DictCard(e, d)).join("") + "</div></section>").join("");
    if (keepFocus) { const i = $("#d-q"); if (i && document.activeElement !== i) i.focus(); }
  }
  async function dictToggle(key, field, value, btn) {
    btn.disabled = true;
    try {
      const r = await api("PATCH", "/api/dictionary/entries/" + encodeURIComponent(key), { [field]: value });
      if (S.dict && S.dict.data) { const e = S.dict.data.entries.find((x) => x.key === key); if (e) e.progress = r.progress; }
      const route = parseRoute();
      if (route.arg === "palabra") return viewWord(key, field === "learned" ? (value ? "Marcada como aprendida (en tu progreso personal)." : "Quitada de aprendidas.") : value ? "Agregada a favoritas." : "Quitada de favoritas.");
      btn.setAttribute("aria-pressed", String(value)); btn.setAttribute("aria-label", (value ? "Quitar de favoritas: " : "Agregar a favoritas: ") + key);
      if (route.arg === "mis-palabras") renderMine();
    } catch (e) { alertBox(e.message); } finally { btn.disabled = false; }
  }
  function alertBox(msg) { const v = $("#view"), d = document.createElement("div"); d.className = "form-error"; d.setAttribute("role", "alert"); d.textContent = msg; v.prepend(d); setTimeout(() => d.remove(), 5000); }

  async function viewWord(key, note) {
    setView('<div id="wd">' + Loading() + "</div>", "Palabra");
    let e; try { e = await api("GET", "/api/dictionary/entries/" + encodeURIComponent(key)); }
    catch (err) { return setView('<div class="panel pad"><h1>Palabra no encontrada</h1><p>' + esc(err.message) + '</p><a class="btn" href="#/diccionario">Volver al diccionario</a></div>', "Diccionario"); }
    const p = e.progress || {};
    setView('<div class="game"><div class="game-top"><a class="link" href="#/diccionario">' + I("back", 18) + "Diccionario</a></div>" + (note ? '<div class="form-ok" role="status">' + esc(note) + "</div>" : "") +
      '<article class="panel ficha"><p class="small muted">' + esc(e.categoryLabel) + (e.pos ? " · " + esc(e.pos) : "") + '</p><h1 class="wword big" lang="yaq">' + esc(e.word) + "</h1>" +
      (e.variants.length ? '<p class="muted">También registrada como: <span lang="yaq">' + e.variants.map(esc).join(", ") + "</span></p>" : "") +
      '<p class="wmean big">' + esc(e.meaning) + "</p>" +
      '<div class="actions">' + (e.audio ? '<button class="btn" data-act="play-audio" data-src="' + esc(e.audio.url) + '">' + I("speaker", 18) + "Escuchar</button>" : '<p class="small muted inl" style="margin:0">' + I("speaker", 16) + "<span>Pronunciación pendiente: aún no hay una grabación autorizada.</span></p>") + "</div>" +
      '<div class="ficha-grid"><section><h2>Explicación</h2>' + (e.context ? "<p>" + esc(e.context) + "</p>" : '<p class="muted">Sin explicación adicional en las fuentes.</p>') + (e.notes ? '<p class="note-l small">' + esc(e.notes) + "</p>" : "") +
      "<h2>Ejemplo de uso</h2>" + (e.example ? '<p lang="yaq"><b>' + esc(e.example.text) + "</b></p><p>" + esc(e.example.translation) + "</p>" : '<p class="muted">Sin ejemplo validado todavía. No se inventan ejemplos.</p>') +
      (e.related.length ? "<h2>Palabras relacionadas</h2><ul class=\"lines\">" + e.related.map((r) => '<li><a href="#/diccionario/palabra/' + esc(r.key) + '" lang="yaq">' + esc(r.word) + "</a><span>" + esc(r.meaning) + "</span></li>").join("") + "</ul>" : "") + "</section>" +
      '<section><h2>Validación lingüística</h2><div class="wmeta">' + StatusBadge(e.status) + '</div><p class="small muted">' + esc((STATUS[e.status] || [])[1] || "") + "</p>" +
      "<h2>Fuente de referencia</h2><ul class=\"refs-l\">" + Array.from(e.sourcesFull.reduce((m, x) => m.set(x.source, (m.get(x.source) || { cita: x.cita || x.source, refs: [] })) && (m.get(x.source).refs.push(x.ref), m), new Map()).values())
        .map((g) => "<li>" + esc(g.cita) + " <b>" + g.refs.map(esc).join("; ") + "</b></li>").join("") + "</ul>" +
      '<h2>Tu progreso</h2><p class="small muted">Es personal y distinto de la validación lingüística.</p><ul class="lines"><li><span>Estado</span><b>' + (p.learned ? "Aprendida" + (p.selfLearned ? " (marcada por ti)" : "") : p.studied ? "Estudiada" : "Sin estudiar") + "</b></li>" +
      (p.studied ? "<li><span>Aciertos / errores</span><b>" + p.correct + " / " + p.wrong + "</b></li><li><span>Próximo repaso</span><b>" + (p.correct + p.wrong > 0 || p.reviews ? fmtDate(p.dueAt) : "—") + "</b></li>" : "") + "</ul>" +
      (e.lessonInfo ? '<p class="small">Aparece en la lección <a href="#/aprender/' + esc(e.lessonInfo.id) + '">«' + esc(e.lessonInfo.title) + "»</a>.</p>" : "") + "</section></div>" +
      '<div class="actions">' + (e.approved ? '<button class="btn" data-act="d-learned" data-key="' + esc(e.key) + '" aria-pressed="' + !!p.learned + '">' + I("check", 18) + (p.learned ? "Quitar de aprendidas" : "Marcar como aprendida") + "</button>" : '<p class="small muted" style="margin:0">Palabra en revisión: no se puede marcar como aprendida ni practicar todavía.</p>') +
      '<button class="btn ghost" data-act="d-fav" data-key="' + esc(e.key) + '" aria-pressed="' + !!p.favorite + '">' + I("star", 18) + (p.favorite ? "Quitar de favoritas" : "Agregar a favoritas") + "</button>" +
      (e.approved ? '<a class="btn ghost" href="#/diccionario/tarjetas">' + I("repeat", 18) + "Practicar con tarjetas</a>" : "") + "</div></article></div>", e.word);
  }

  // Estudiar (recorrido con autoevaluación, adelante y atrás) y Tarjetas (repetición espaciada con 4 calificaciones).
  const STUDY_SETS = [["all", "Todas las palabras"], ["pending", "Pendientes"], ["review", "Para repasar"], ["favorites", "Favoritas"]];
  async function startStudy(mode, set, category) {
    const el = $("#dz"); if (el) el.innerHTML = Loading();
    let d = S.dict && S.dict.data; if (!d) d = await loadDict();
    const qs = "set=" + encodeURIComponent(set || "all") + (set === "category" ? "&category=" + encodeURIComponent(category) : "") + "&limit=" + (mode === "tarjetas" ? 20 : 100);
    const r = await api("GET", "/api/dictionary/study?" + qs);
    S.study = { mode, set, category, items: r.entries, i: 0, reveal: false, graded: {}, tally: { again: 0, hard: 0, good: 0, easy: 0 }, done: false, requeued: {} };
    const v = $("#view"); v.innerHTML = DictHeader(mode, d.counts) + '<div id="dz"></div>'; renderStudy();
  }
  function renderStudy(focusSel) {
    const st = S.study, el = $("#dz"), d = S.dict.data; if (!el) return;
    const opts = (st.mode === "tarjetas" ? [["srs", "Sesión recomendada (repaso espaciado)"]] : []).concat(STUDY_SETS).concat(d.categories.filter((c) => c.id !== "relacionadas" || true).map((c) => ["category:" + c.id, "Categoría: " + c.label]));
    const cur = st.set === "category" ? "category:" + st.category : st.set;
    const picker = '<div class="field"><label for="st-set">Palabras</label><select id="st-set">' + opts.map(([v, l]) => '<option value="' + v + '"' + (v === cur ? " selected" : "") + ">" + esc(l) + "</option>").join("") + "</select></div>";
    if (!st.items.length) { el.innerHTML = picker + '<div class="panel pad"><p class="muted" style="margin:0">' + (st.set === "review" ? "No tienes palabras pendientes de repaso por ahora." : st.set === "favorites" ? "Aún no tienes palabras favoritas. Márcalas con la estrella en el diccionario." : st.mode === "tarjetas" ? "No hay tarjetas para hoy: las palabras que dominas volverán cuando toque repasarlas." : "No hay palabras en este conjunto.") + '</p><p></p><a class="btn ghost small" href="#/diccionario">Explorar el diccionario</a></div>'; return; }
    if (st.done) {
      el.innerHTML = picker + '<div class="panel pad"><h2>Sesión terminada</h2><p></p><div class="tiles"><div class="tile"><small>No la recordé</small><b>' + st.tally.again + '</b></div><div class="tile"><small>Me costó</small><b>' + st.tally.hard + '</b></div><div class="tile"><small>Bien</small><b>' + st.tally.good + '</b></div><div class="tile"><small>Fácil</small><b>' + st.tally.easy + "</b></div></div>" +
        '<p class="small muted">Las palabras que no recordaste volverán primero en tu próximo repaso; las fáciles, más adelante. También pueden aparecer en los juegos.</p><div class="actions"><button class="btn" data-act="d-again">Otra sesión</button><a class="btn ghost" href="#/juegos">Ir a jugar</a></div></div>';
      return;
    }
    const e = st.items[st.i], g = st.graded[st.i + ":" + e.key];
    const grades = st.mode === "tarjetas" ? [["again", "No la recordé"], ["hard", "Me costó"], ["good", "Bien"], ["easy", "Fácil"]] : [["easy", "Ya la conozco"], ["hard", "Necesito practicarla"], ["again", "Todavía no la recuerdo"]];
    el.innerHTML = picker + '<div class="panel flashcard"><div class="meta"><span>' + (st.mode === "tarjetas" ? "Tarjeta " : "Palabra ") + (st.i + 1) + " de " + st.items.length + "</span><span>" + esc(CAT_LABEL(d, e.category)) + "</span></div>" + Bar(st.i + (g ? 1 : 0), st.items.length, "sage", "Avance de la sesión") +
      '<p class="q-label" style="margin-top:16px">¿Qué significa?</p><p class="wword big" lang="yaq">' + esc(e.word) + "</p>" +
      (e.audio ? '<button class="btn ghost small" data-act="play-audio" data-src="' + esc(e.audio.url) + '">' + I("speaker", 18) + "Escuchar</button>" : '<p class="small muted inl">' + I("speaker", 14) + "<span>Pronunciación pendiente.</span></p>") +
      (st.reveal ? '<div class="reveal"><p class="wmean big">' + esc(e.meaning) + "</p>" + (e.variants.length ? '<p class="small muted">También: ' + e.variants.map(esc).join(", ") + "</p>" : "") + (e.context ? '<p class="small">' + esc(e.context) + "</p>" : "") + SourceLine(e.sources) +
        '<p class="small" style="margin-top:6px">¿Qué tan bien la recordaste?</p><div class="grades">' + grades.map(([k, l]) => '<button class="btn ' + (k === "again" ? "ghost" : "") + '" data-act="d-grade" data-grade="' + k + '"' + (g === k ? ' aria-pressed="true"' : "") + ">" + l + "</button>").join("") + "</div>" + (g ? '<p class="small muted">Registrado: ' + esc((grades.find((x) => x[0] === g) || [0, g])[1]) + "</p>" : "") + "</div>"
        : '<div class="actions"><button class="btn" data-act="d-reveal">Mostrar significado</button></div>') +
      (st.mode === "estudiar" ? '<div class="actions nav2"><button class="btn ghost small" data-act="d-move" data-dir="-1"' + (st.i === 0 ? " disabled" : "") + '>Anterior</button><button class="btn ghost small" data-act="d-move" data-dir="1"' + (st.i >= st.items.length - 1 ? " disabled" : "") + ">Siguiente</button></div>" : "") +
      '<a class="link" href="#/diccionario/palabra/' + esc(e.key) + '">Ver ficha completa</a></div>';
    applyBars(el); const f = focusSel ? el.querySelector(focusSel) : null; if (f) f.focus();
  }
  async function studyGrade(grade) {
    const st = S.study, e = st.items[st.i];
    try { await api("POST", "/api/dictionary/entries/" + encodeURIComponent(e.key) + "/grade", { grade }); }
    catch (err) { return alertBox(err.message); }
    st.graded[st.i + ":" + e.key] = grade; st.tally[grade]++;
    // En tarjetas, las que no se recordaron vuelven una vez más al final de la sesión.
    if (st.mode === "tarjetas" && grade === "again" && !st.requeued[e.key]) { st.requeued[e.key] = true; st.items.push(e); }
    if (st.i < st.items.length - 1) { st.i++; st.reveal = false; return renderStudy('[data-act="d-reveal"]'); }
    if (st.mode === "tarjetas") { st.done = true; } 
    renderStudy(st.done ? '[data-act="d-again"]' : '[data-act="d-move"][data-dir="-1"]');
    if (st.mode === "estudiar" && st.i === st.items.length - 1) { const el = $("#dz .flashcard"); if (el) el.insertAdjacentHTML("beforeend", '<div class="banner">Llegaste al final de la lista.</div>'); }
  }
  function renderMine() {
    const d = S.dict.data, el = $("#dz"); if (!el) return;
    const F = [["estudiadas", "Estudiadas"], ["aprendidas", "Aprendidas"], ["pendientes", "Pendientes"], ["favoritas", "Favoritas"], ["repaso", "Necesitan repaso"]];
    const list = d.entries.filter((e) => isMine(e, S.mine));
    el.innerHTML = '<div class="seg chips-row" role="group" aria-label="Filtrar mis palabras">' + F.map(([k, l]) => '<button type="button" data-act="d-mine" data-f="' + k + '" aria-pressed="' + (S.mine === k) + '">' + l + ' <span class="muted">' + d.entries.filter((e) => isMine(e, k)).length + "</span></button>").join("") + "</div><p></p>" +
      (S.mine === "repaso" && list.length ? '<a class="btn small" href="#/diccionario/tarjetas">' + I("repeat", 18) + "Repasar con tarjetas</a><p></p>" : "") +
      (list.length ? '<div class="dgrid">' + list.map((e) => DictCard(e, d)).join("") + "</div>" : '<div class="panel pad"><p class="muted" style="margin:0">' + ({ estudiadas: "Aún no has estudiado palabras. Abre una ficha o usa el modo Estudiar.", aprendidas: "Aún no hay palabras aprendidas. Practica con tarjetas o márcalas desde su ficha.", favoritas: "Aún no tienes favoritas.", repaso: "Nada pendiente de repaso por ahora.", pendientes: "¡No tienes palabras pendientes!" }[S.mine]) + "</p></div>");
  }

  /* ===================== Revisión lingüística (solo docentes o hablantes autorizados) ===================== */
  async function viewReview(status) {
    if (!["reviewer", "admin"].includes(S.me.account.role)) return setView('<div class="panel pad"><h1>Revisión</h1><p>Esta sección es solo para revisores autorizados (docentes o hablantes).</p><a class="btn" href="#/inicio">Ir al inicio</a></div>', "Revisión");
    const st = status || "en_revision";
    setView('<div class="page-head"><div><h1>Revisión lingüística</h1><p class="muted">Aprueba, corrige el estado o retira entradas. Cada decisión queda registrada con tu nombre y una nota.</p></div></div>' +
      '<div class="seg" role="group" aria-label="Filtrar por estado">' + ["en_revision", "verificado_documental", "pendiente_hablante", "validado_hablante", "no_aprobado"].map((k) => '<a class="segl" href="#/revision/' + k + '" aria-current="' + (k === st) + '">' + esc(STATUS[k][0]) + "</a>").join("") + "</div><p></p>" +
      '<div id="rv">' + Loading() + "</div>", "Revisión");
    const r = await api("GET", "/api/review/entries?status=" + encodeURIComponent(st)), el = $("#rv"); if (!el) return;
    el.innerHTML = r.entries.length ? '<div class="wgrid">' + r.entries.map((e) => '<div class="rv-item">' + WordCard(e, { compact: true }) +
      '<div class="panel pad rv-form"><div class="field"><label for="rs-' + esc(e.key) + '">Nuevo estado</label><select id="rs-' + esc(e.key) + '">' + r.statuses.map((k) => '<option value="' + k + '"' + (k === e.status ? " selected" : "") + ">" + esc(STATUS[k][0]) + "</option>").join("") + "</select></div>" +
      '<div class="field"><label for="rn-' + esc(e.key) + '">Nota (obligatoria para aprobar, retirar o enviar a revisión)</label><input id="rn-' + esc(e.key) + '" maxlength="500"></div>' +
      '<button class="btn small" data-act="rv-save" data-key="' + esc(e.key) + '">Guardar decisión</button><div id="rm-' + esc(e.key) + '"></div>' +
      (e.reviews.length ? '<ul class="lines small">' + e.reviews.map((x) => "<li><span>" + esc(STATUS[x.toStatus] ? STATUS[x.toStatus][0] : x.toStatus) + " · " + esc(x.reviewer || "—") + (x.note ? ": " + esc(x.note) : "") + "</span><b>" + fmtDate(x.at) + "</b></li>").join("") + "</ul>" : "") + "</div></div>").join("") + "</div>"
      : '<p class="muted">No hay entradas con este estado.</p>';
  }
  async function reviewSave(key) {
    const box = document.getElementById("rm-" + key), stv = document.getElementById("rs-" + key).value, note = document.getElementById("rn-" + key).value.trim();
    if (["validado_hablante", "no_aprobado", "en_revision"].includes(stv) && !note) { box.innerHTML = '<div class="form-error" role="alert">Escribe una nota que justifique la decisión.</div>'; document.getElementById("rn-" + key).focus(); return; }
    try { const r = await api("POST", "/api/review/entries/" + encodeURIComponent(key), { status: document.getElementById("rs-" + key).value, note: document.getElementById("rn-" + key).value });
      box.innerHTML = '<div class="form-ok" role="status">Guardado: ' + esc(STATUS[r.to][0]) + "</div>"; }
    catch (e) { box.innerHTML = '<div class="form-error" role="alert">' + esc(e.message) + "</div>"; }
  }

  /* ===================== Conocimiento (pendiente de contenido validado) ===================== */
  function viewKnowledge() {
    const topics = [["Territorio", "Lugares y paisaje del pueblo yaqui."], ["Lengua", "Cómo se escribe y se pronuncia la lengua, con audios de hablantes."], ["Comunidad", "Organización comunitaria y vida cotidiana."], ["Tradiciones", "Celebraciones y expresiones culturales, contadas desde la comunidad."]];
    setView('<div class="page-head"><div><h1>Conocimiento</h1><p class="muted">Contenidos culturales del pueblo yaqui.</p></div></div>' +
      '<div class="demo-note" role="note">' + I("info", 18) + "<span><b>Sección pendiente de contenido validado.</b> Para no difundir información inexacta, aquí solo se publicarán textos, imágenes y audios aportados o revisados por personas de la comunidad o respaldados por fuentes verificables. La estructura ya está lista para recibirlos.</span></div>" +
      '<div class="know">' + topics.map(([t, d]) => '<article class="panel"><h2>' + esc(t) + '</h2><p class="muted">' + esc(d) + '</p><span class="badge">Pendiente de validación</span></article>').join("") + "</div>", "Conocimiento");
  }

  /* ===================== Ajustes ===================== */
  function viewSettings(note) {
    const seg = (key, opts, label) => '<div class="field"><span id="l-' + key + '"><b>' + label + '</b></span><div class="seg" role="group" aria-labelledby="l-' + key + '">' + opts.map(([v, t]) => '<button type="button" data-set="' + key + '" data-v="' + v + '" aria-pressed="' + (settings[key] === v) + '">' + t + "</button>").join("") + "</div></div>";
    setView('<div class="page-head"><div><h1>Ajustes</h1><p class="muted">Las preferencias de apariencia se guardan en este navegador.</p></div></div>' + (typeof note === "string" && note ? '<div class="form-ok" role="status">' + esc(note) + "</div>" : "") +
      '<div class="grid2"><section class="panel pad"><h2 style="font-size:1.2em;margin-bottom:14px">Apariencia y accesibilidad</h2>' +
      seg("theme", [["system", "Según el sistema"], ["light", "Claro"], ["dark", "Oscuro"]], "Tema") + seg("text", [["normal", "Normal"], ["large", "Grande"]], "Tamaño del texto") +
      seg("motion", [["system", "Según el sistema"], ["reduce", "Reducir"]], "Animaciones") +
      '<div class="field"><label for="vol">Volumen de los clips de prueba</label><input id="vol" type="range" min="0" max="1" step="0.1" value="' + settings.volume + '"><small>Afecta al Duelo auditivo.</small></div>' +
      '<button class="btn ghost small" data-act="test-audio">' + I("play", 18) + "Probar sonido</button></section>" +
      '<section class="panel pad"><h2 style="font-size:1.2em;margin-bottom:14px">Cuenta</h2><ul class="lines"><li><span>Correo</span><b>' + esc(S.me.account.email) + "</b></li><li><span>Nombre visible</span><b>" + esc(S.me.profile.displayName) + "</b></li></ul><p></p>" +
      '<div class="actions"><a class="btn ghost small" href="#/perfil">Editar perfil</a><button class="btn small" data-act="logout">' + I("out", 18) + "Cerrar sesión</button></div>" +
      '<p class="muted small" style="margin-top:16px">Cambio de contraseña, recuperación por correo y eliminación de cuenta: pendientes (requieren un servicio de correo).</p></section>' +
      '<section class="panel pad"><h2 style="font-size:1.2em;margin-bottom:14px">Instalar como app</h2>' + S.installUi() + "</section></div>", "Ajustes");
    $("#vol").addEventListener("change", (e) => { settings.volume = Number(e.target.value); store.set("settings", settings); });
  }

  /* ===================== Información ===================== */
  function viewInfo() {
    setView('<div class="page-head"><div><h1>Información</h1><p class="muted">Acerca de Jiak Noki.</p></div></div><div class="grid2"><div class="stack">' +
      '<section class="panel pad"><h2 style="font-size:1.25em;margin-bottom:8px">Qué es Jiak Noki</h2><p>Una plataforma educativa individual para aprender la lengua yaqui y conocer su cultura. Juegas contra retos generados por el sistema, no contra otras personas.</p><p style="margin:0">La competencia sirve para motivar; lo importante es aprender.</p></section>' +
      '<section class="panel pad"><h2 style="font-size:1.25em;margin-bottom:8px">Sobre el contenido</h2><p>' + esc(DEMO_TEXT) + '</p><p>El saludo «Jaisiuwa» y el nombre «Jiak Noki» son provisionales hasta contar con validación lingüística.</p><p style="margin:0">El emblema es un diseño gráfico propio del proyecto, no un símbolo tradicional. La silueta del fondo es neutra y no reproduce indumentaria ceremonial.</p></section></div>' +
      '<div class="stack"><section class="panel pad"><h2 style="font-size:1.25em;margin-bottom:8px">Rating y XP</h2><ul class="lines"><li><span><b>Rating</b>: habilidad estimada en cada modalidad. Sube o baja al terminar una ronda según tu rendimiento y la dificultad.</span></li>' +
      "<li><span><b>XP</b>: actividad acumulada. Se gana al completar rondas, acertar, mantener rachas y lograr metas. Nunca disminuye.</span></li><li><span><b>Temporadas</b>: organizan la clasificación por mes. Tu rating continúa entre temporadas.</span></li></ul></section>" +
      '<section class="panel pad"><h2 style="font-size:1.25em;margin-bottom:8px">Privacidad</h2><p style="margin:0">En la clasificación solo se muestran tu nombre visible, tu avatar y tu rating. Tu correo y tu contraseña nunca se comparten; la contraseña se guarda cifrada con un algoritmo de derivación (scrypt).</p></section>' +
      '<section class="panel pad"><h2 style="font-size:1.25em;margin-bottom:8px">Versión</h2><p style="margin:0">Prototipo académico 1.0.</p></section></div></div>', "Información");
  }

  /* ===================== Eventos globales ===================== */
  document.addEventListener("click", async (ev) => {
    const t = ev.target.closest("[data-act],[data-opt],[data-card],[data-board],[data-set]");
    if (!t) { const pop = $("#notif-pop"); if (pop && !pop.hidden && !ev.target.closest(".userbar")) toggleNotif($('[data-act="notif"]')); return; }
    if (t.dataset.opt) return answerChoice(Number(t.dataset.opt));
    if (t.dataset.card) return flipCard(Number(t.dataset.card));
    if (t.dataset.board) { S.boardSeason = null; return go("#/clasificacion/" + t.dataset.board); }
    if (t.dataset.set) { settings[t.dataset.set] = t.dataset.v; store.set("settings", settings); applySettings(); return viewSettings("Preferencia guardada."); }
    const a = t.dataset.act;
    if (a === "retry") return route();
    if (a === "notif") return toggleNotif(t);
    if (a === "logout") { try { await api("POST", "/api/auth/logout"); } catch (_) {} S.me = null; S.game = {}; return go("#/acceso"); }
    if (a === "test-audio") return playTones("tones:440,523,659");
    if (a === "play-audio") return playAudio(t.dataset.src);
    if (a === "ins-glottal") { const inp = $("#w-in"); if (inp) { const p0 = inp.selectionStart || inp.value.length; inp.value = inp.value.slice(0, p0) + "'" + inp.value.slice(inp.selectionEnd || p0); inp.focus(); inp.setSelectionRange(p0 + 1, p0 + 1); } return; }
    if (a === "l-step") return lessonStep(Number(t.dataset.step));
    if (a === "l-study") return lessonStudy();
    if (a === "l-flip") { S.lesson.flip = !S.lesson.flip; return renderLesson('[data-act="l-flip"]'); }
    if (a === "l-next-card") { S.lesson.card = (S.lesson.card + 1) % S.lesson.data.entries.filter((x) => x.status !== "en_revision").length; S.lesson.flip = false; return renderLesson('[data-act="l-flip"]'); }
    if (a === "rv-save") return reviewSave(t.dataset.key);
    if (a === "d-fav") return dictToggle(t.dataset.key, "favorite", t.getAttribute("aria-pressed") !== "true", t);
    if (a === "d-learned") return dictToggle(t.dataset.key, "learned", t.getAttribute("aria-pressed") !== "true", t);
    if (a === "d-cat") { S.dict.cat = t.dataset.cat; return renderExplore(); }
    if (a === "d-reveal") { S.study.reveal = true; return renderStudy('[data-act="d-grade"]'); }
    if (a === "d-grade") return studyGrade(t.dataset.grade);
    if (a === "d-move") { S.study.i = Math.max(0, Math.min(S.study.items.length - 1, S.study.i + Number(t.dataset.dir))); S.study.reveal = false; return renderStudy('[data-act="d-reveal"]'); }
    if (a === "d-again") return startStudy(S.study.mode, S.study.set, S.study.category);
    if (a === "d-mine") { S.mine = t.dataset.f; return renderMine(); }
    if (a === "install" && installPrompt) { const p = installPrompt; installPrompt = null; p.prompt(); try { await p.userChoice; } catch (_) {} return viewSettings(); }
    if (a.startsWith("g-") || a.startsWith("a-")) return gameAction(a, t).catch((e) => { S.game.err = e.message; renderGame(); });
  });
  document.addEventListener("input", (ev) => {
    if (ev.target.id === "d-q") { S.dict.q = ev.target.value; return renderExplore(true); }
    if (ev.target.id !== "gl-q" || !S.gloss) return;
    const q = ev.target.value.trim().toLocaleLowerCase("es"), list = $("#gl-list"); if (!list) return;
    const f = S.gloss.filter((e) => !q || e.word.toLocaleLowerCase("es").includes(q) || e.meaning.toLocaleLowerCase("es").includes(q) || e.variants.some((v) => v.includes(q)));
    list.innerHTML = f.length ? f.map((e) => WordCard(e, { compact: true })).join("") : '<p class="muted">Sin resultados.</p>';
  });
  document.addEventListener("change", (ev) => {
    if (ev.target.id === "st-set") { const [set, cat] = ev.target.value.split(":"); return startStudy(S.study ? S.study.mode : "estudiar", set, cat); }
    if (ev.target.id === "season") { S.boardSeason = { mod: S.boardMod, id: ev.target.value }; viewBoard(S.boardMod).catch((e) => setView(ErrorBox(e, true))); }
  });
  document.addEventListener("submit", (ev) => {
    if (ev.target.id === "w-form") { ev.preventDefault(); const v = $("#w-in").value; if (!v.trim()) { S.game.err = "Escribe una respuesta antes de comprobar."; renderGame("#w-in"); return; } answerWriting(v); }
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") { const pop = $("#notif-pop"); if (pop && !pop.hidden) { const b = $('[data-act="notif"]'); toggleNotif(b); b.focus(); } }
    const g = S.game;
    if (g && g.phase === "play" && g.round && g.round.type === "choice" && /^[1-4]$/.test(ev.key) && !ev.target.closest("input,textarea,select")) {
      const c = g.round.challenges[g.idx], o = c && c.options[Number(ev.key) - 1]; if (o && !c.answered) answerChoice(o.id);
    }
  });
  /* ===================== Instalación como app (PWA) ===================== */
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; if (parseRoute().name === "ajustes" && S.me) viewSettings(); });
  window.addEventListener("appinstalled", () => { installPrompt = null; if (parseRoute().name === "ajustes" && S.me) viewSettings("Jiak Noki se instaló como app."); });
  const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  S.installUi = () => isStandalone() ? '<p class="muted" style="margin:0">Ya estás usando Jiak Noki como app instalada.</p>'
    : installPrompt ? '<p class="muted">Agrega Jiak Noki a tu pantalla de inicio para abrirla como cualquier otra app.</p><button class="btn small" data-act="install">' + I("star", 18) + "Instalar app</button>"
    : '<p class="muted" style="margin:0">Para instalarla: en <b>Android o computadora</b> (Chrome o Edge), abre el menú del navegador y elige «Instalar app» o «Agregar a pantalla de inicio». En <b>iPhone</b> (Safari), toca Compartir y luego «Agregar a inicio».</p>';
  if ("serviceWorker" in navigator && location.protocol !== "file:") window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
  route();
})();
