"use strict";
/* LinkGuard — interfaz. Nunca abre, enlaza ni incrusta los sitios analizados: las URL se muestran solo como texto. */
(function () {
  const { h, s, icon, api, toast, modal, fmtDate, fmtDay, copyText } = window.LG;
  const add = (el, ...kids) => window.LG.append(el, kids);   // Element.append no aplana arreglos
  const root = document.getElementById("app");
  const ST = { seguro: "Seguro", sospechoso: "Sospechoso", peligroso: "Peligroso", no_verificado: "No verificado", realizado: "Realizada" };
  const LV = { bajo: "Bajo", moderado: "Moderado", elevado: "Elevado", alto: "Alto", critico: "Crítico" };
  const LEVELS = Object.keys(LV);
  const state = { me: null, caps: null, registration: "open", current: null, histQuery: { level: "", mode: "", q: "", from: "", to: "", offset: 0 } };

  const chip = (st, text) => h("span", { class: "chip st-" + st }, text || ST[st] || st);
  const badge = (lv, text) => h("span", { class: "badge lv-" + lv }, text || LV[lv]);
  const errBox = () => h("p", { class: "err", role: "alert" });
  const setErr = (el, e) => { el.textContent = e ? (e.message || String(e)) : ""; };
  function overall(r) {
    if (r.level === "alto" || r.level === "critico") return "peligroso";
    if (r.level === "moderado" || r.level === "elevado") return "sospechoso";
    return r.checks.some((c) => c.mode === "externo" && c.status === "realizado") ? "seguro" : "no_verificado";
  }
  const overallText = { seguro: "Sin señales de riesgo y sin coincidencias en las fuentes consultadas.", sospechoso: "Hay señales que conviene revisar antes de continuar.", peligroso: "Evita este enlace.",
    no_verificado: "No encontramos señales de riesgo en el análisis pasivo, pero no se consultaron fuentes externas. Usa el análisis activo para verificarlo." };

  /* ===================== Arranque y sesión ===================== */
  window.addEventListener("lg:unauthorized", () => { if (state.me) { state.me = null; toast("Tu sesión terminó. Vuelve a iniciar sesión."); render(); } });
  window.addEventListener("hashchange", render);
  /* ===================== App instalable (PWA) ===================== */
  let installPrompt = null;
  const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; if (state.me) render(); });
  window.addEventListener("appinstalled", () => { installPrompt = null; toast("LinkGuard quedó instalada en tu dispositivo"); if (state.me) render(); });
  if ("serviceWorker" in navigator && location.protocol !== "file:") window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
  async function install() {
    if (installPrompt) { installPrompt.prompt(); try { await installPrompt.userChoice; } catch (_) {} installPrompt = null; render(); return; }
    modal({ title: "Instalar LinkGuard", okText: "Entendido", cancelText: "Cerrar", body: h("div", { class: "stack" },
      isIOS() ? h("ol", {}, h("li", {}, "Abre esta página en Safari."), h("li", {}, "Toca el botón Compartir (cuadro con flecha)."), h("li", {}, "Elige «Agregar a pantalla de inicio»."))
        : h("ol", {}, h("li", {}, "Abre el menú del navegador (⋮)."), h("li", {}, "Elige «Instalar aplicación» o «Agregar a pantalla de inicio»."))) });
  }
  // «Compartir → LinkGuard» desde otra app del celular: llega como /compartir?url=…&text=…
  (function sharedLink() {
    if (location.pathname !== "/compartir") return;
    const q = new URLSearchParams(location.search), text = [q.get("url"), q.get("text"), q.get("title")].filter(Boolean).join(" ");
    const m = /https?:\/\/[^\s<>"']+/i.exec(text) || /\b[a-z0-9-]+(\.[a-z0-9-]+)+\/?[^\s<>"']*/i.exec(text);
    state.shared = m ? m[0].slice(0, 4096) : (q.get("url") || "").slice(0, 4096);
    history.replaceState(null, "", "/#/analizar");
  })();

  async function boot() {
    try { const r = await api("GET", "/api/session"); state.me = r.me; state.registration = r.registration; }
    catch (e) { root.replaceChildren(h("div", { class: "boot" }, "No se pudo conectar con el servidor. ", e.message)); return; }
    if (state.me) loadCaps();
    render();
  }
  async function loadCaps() { try { state.caps = await api("GET", "/api/capabilities"); } catch (_) { state.caps = null; } }
  const route = () => (location.hash.replace(/^#\/?/, "") || "panel").split("/");

  function render() {
    if (!state.me) return renderAuth();
    const [view, arg] = route();
    const views = { panel: viewPanel, analizar: viewAnalyze, resultado: viewResult, historial: viewHistory, estadisticas: viewStats, configuracion: viewSettings, admin: viewAdmin, ayuda: viewHelp };
    const fn = views[view] || viewPanel;
    if (view === "admin" && state.me.role !== "admin") { location.hash = "#/panel"; return; }
    const main = h("main", { class: "main", id: "main", tabindex: "-1" });
    root.replaceChildren(shell(view, main));
    Promise.resolve(fn(main, arg)).catch((e) => main.replaceChildren(h("div", { class: "notice bad" }, "No se pudo cargar esta sección: ", e.message)));
    window.scrollTo(0, 0);
  }

  /* ===================== Estructura ===================== */
  function shell(active, main) {
    const items = [["panel", "Panel", "home"], ["analizar", "Analizar URL", "search"], ["historial", "Historial", "history"], ["estadisticas", "Estadísticas", "chart"], ["configuracion", "Configuración", "gear"]];
    if (state.me.role === "admin") items.push(["admin", "Administración", "admin"]);
    items.push(["ayuda", "Cómo funciona", "help"]);
    const side = h("aside", { class: "side", "aria-label": "Navegación" },
      h("div", { class: "brand" }, h("img", { src: "/favicon.svg", alt: "" }), h("div", {}, "LinkGuard", h("small", {}, "Analizador de enlaces"))),
      h("nav", { class: "nav" }, items.map(([id, label, ic]) => h("a", { href: "#/" + id, "aria-current": id === active || (active === "resultado" && id === "analizar") ? "page" : null, onclick: () => side.classList.remove("open") }, icon(ic), label))),
      h("div", { class: "grow" }),
      !standalone() && (installPrompt || isIOS()) ? h("button", { class: "btn sm primary", type: "button", style: { margin: "0 8px 10px" }, onclick: install }, icon("download"), "Instalar app") : null,
      h("div", { class: "who" }, h("strong", {}, state.me.displayName), h("span", {}, state.me.role === "admin" ? "Administración" : "Usuario"),
        h("div", { class: "row", style: { marginTop: "8px" } }, h("button", { class: "btn sm ghost", type: "button", onclick: logout }, icon("out"), "Cerrar sesión"))));
    const top = h("header", { class: "topbar" }, h("div", { class: "brand" }, h("img", { src: "/favicon.svg", alt: "" }), "LinkGuard"),
      h("button", { class: "btn sm", type: "button", "aria-label": "Abrir menú", onclick: () => side.classList.toggle("open") }, icon("menu")));
    const tabs = [["panel", "Inicio", "home"], ["analizar", "Analizar", "search"], ["historial", "Historial", "history"], ["estadisticas", "Datos", "chart"], ["configuracion", "Ajustes", "gear"]];
    const tabbar = h("nav", { class: "tabbar", "aria-label": "Navegación inferior" }, tabs.map(([id, label, ic]) => h("a", { href: "#/" + id, "aria-current": id === active || (active === "resultado" && id === "analizar") ? "page" : null }, icon(ic), h("span", {}, label))));
    return h("div", {}, top, h("div", { class: "shell" }, side, main), tabbar);
  }
  async function logout() { try { await api("POST", "/api/auth/logout", {}); } catch (_) {} state.me = null; state.current = null; location.hash = ""; render(); }

  /* ===================== Acceso ===================== */
  function renderAuth() {
    let mode = "login";
    const box = h("div");
    const hero = h("section", { class: "hero" },
      h("div", { class: "brand" }, h("img", { src: "/favicon.svg", alt: "" }), h("div", {}, "LinkGuard", h("small", {}, "Analizador de enlaces"))),
      h("h1", {}, "¿Ese enlace es de fiar? Revísalo antes de abrirlo."),
      h("p", { class: "muted" }, "LinkGuard estima el riesgo de una URL y te explica por qué, en lenguaje sencillo y con detalle técnico."),
      h("ul", {}, h("li", {}, "Detecta imitaciones de marcas, caracteres engañosos y trucos en la dirección."),
        h("li", {}, "Análisis activo opcional: DNS, certificado, antigüedad, redirecciones y bases de amenazas, siempre con tu confirmación."),
        h("li", {}, "Nunca abre el enlace en tu navegador ni ejecuta su código.")));
    const draw = () => {
      const err = errBox();
      const email = h("input", { class: "in", type: "email", id: "email", autocomplete: "email", required: true, maxlength: 254 });
      const pw = h("input", { class: "in", type: "password", id: "password", autocomplete: mode === "login" ? "current-password" : "new-password", required: true, minlength: mode === "login" ? 1 : 10, maxlength: 128 });
      const name = h("input", { class: "in", type: "text", id: "displayName", autocomplete: "nickname", required: true, minlength: 2, maxlength: 40 });
      const btn = h("button", { class: "btn primary", type: "submit", style: { width: "100%", marginTop: "18px" } }, mode === "login" ? "Iniciar sesión" : "Crear cuenta");
      const form = h("form", { novalidate: true, onsubmit: async (e) => {
        e.preventDefault(); setErr(err); btn.disabled = true;
        try {
          const body = mode === "login" ? { email: email.value, password: pw.value } : { email: email.value, password: pw.value, displayName: name.value };
          state.me = await api("POST", mode === "login" ? "/api/auth/login" : "/api/auth/register", body);
          await loadCaps(); location.hash = "#/panel"; render();
        } catch (ex) { setErr(err, ex); btn.disabled = false; }
      } },
        mode === "register" ? h("div", { class: "field" }, h("label", { class: "f", for: "displayName" }, "Nombre"), name) : null,
        h("div", { class: "field" }, h("label", { class: "f", for: "email" }, "Correo electrónico"), email),
        h("div", { class: "field" }, h("label", { class: "f", for: "password" }, "Contraseña"), pw, mode === "register" ? h("p", { class: "faint" }, "Mínimo 10 caracteres. Usa una frase que no uses en otros sitios.") : null),
        err, btn);
      const tabs = h("div", { class: "tabs", role: "tablist" },
        h("button", { type: "button", role: "tab", "aria-selected": String(mode === "login"), onclick: () => { mode = "login"; draw(); } }, "Iniciar sesión"),
        state.registration === "open" ? h("button", { type: "button", role: "tab", "aria-selected": String(mode === "register"), onclick: () => { mode = "register"; draw(); } }, "Crear cuenta") : null);
      box.replaceChildren(h("div", { class: "card pad-lg" }, tabs, form, state.registration !== "open" ? h("p", { class: "faint" }, "El registro está cerrado; pide una cuenta a la administración.") : null));
      (mode === "register" ? name : email).focus();
    };
    root.replaceChildren(h("div", { class: "auth" }, hero, h("section", { class: "form" }, box)));
    draw();
  }

  /* ===================== Analizador ===================== */
  function analyzer(opts) {
    const err = errBox();
    const input = h("input", { class: "in", type: "text", id: "url", placeholder: "Pega aquí el enlace, p. ej. https://ejemplo.com/inicio", autocomplete: "off", autocapitalize: "off", spellcheck: "false", maxlength: 4096, "aria-label": "URL a analizar", value: (opts && opts.value) || state.shared || "" });
    if (state.shared) { state.shared = null; setTimeout(() => toast("Enlace recibido. Revisa la dirección y pulsa Analizar."), 50); }
    const caps = state.caps;
    const activeOn = h("input", { type: "checkbox", id: "active", disabled: !(caps && caps.active) });
    const btn = h("button", { class: "btn primary", type: "submit" }, icon("shield"), "Analizar");
    const form = h("form", { class: "analyzer", onsubmit: async (e) => {
      e.preventDefault(); setErr(err);
      const url = input.value.trim(); if (!url) { setErr(err, "Escribe o pega una URL."); input.focus(); return; }
      let confirm = false;
      if (activeOn.checked) { confirm = await confirmActive(url); if (!confirm) return; }
      btn.disabled = true; btn.replaceChildren(h("span", { class: "spinner" }), activeOn.checked ? "Analizando (puede tardar unos segundos)…" : "Analizando…");
      try {
        const r = await api("POST", "/api/analyze", { url, ...(activeOn.checked ? { active: true, confirm } : {}) });
        state.current = r; location.hash = "#/resultado";
      } catch (ex) { setErr(err, ex); btn.disabled = false; btn.replaceChildren(icon("shield"), "Analizar"); }
    } },
      h("div", { class: "urlbox" }, input,
        navigator.clipboard && navigator.clipboard.readText ? h("button", { class: "btn", type: "button", onclick: async () => { try { const t = (await navigator.clipboard.readText()).trim(); if (t) { input.value = t.slice(0, 4096); input.focus(); } } catch (_) { toast("Permite el acceso al portapapeles o pega con el teclado"); } } }, icon("copy"), "Pegar") : null,
        btn),
      h("div", { class: "opts" },
        h("label", { class: "switch", for: "active" }, activeOn, h("span", {}, "Incluir análisis activo", h("span", { class: "faint" }, caps && caps.active ? " · consulta la red y fuentes externas" : " · " + (caps && caps.activeReason || "no disponible")))),
        h("span", { class: "faint" }, "LinkGuard no abre el enlace en tu navegador.")),
      err);
    setTimeout(() => input.focus(), 0);
    return form;
  }
  function confirmActive(url) {
    const src = state.caps && state.caps.sources || {};
    const names = { safebrowsing: "Google Safe Browsing", virustotal: "VirusTotal (solo consulta, no envía la URL a analizar)", urlhaus: "URLhaus (abuse.ch)", phishtank: "PhishTank" };
    const on = Object.keys(names).filter((k) => src[k]), off = Object.keys(names).filter((k) => !src[k]);
    return modal({ title: "¿Ejecutar el análisis activo?", okText: "Sí, analizar", cancelText: "Solo análisis pasivo",
      body: h("div", { class: "stack" },
        h("p", {}, "Para el análisis activo, el servidor de LinkGuard (no tu equipo) se conectará a la red para revisar:"),
        h("p", { class: "mono target" }, url),
        h("ul", {}, h("li", {}, "Registros DNS y antigüedad del dominio (RDAP)."),
          h("li", {}, "Certificado TLS y hasta 5 redirecciones, sin ejecutar código de la página ni enviar tus datos."),
          h("li", {}, "Si la página pide contraseña (se leen como máximo 128 KB de HTML)."),
          on.length ? h("li", {}, "Enviará la URL a: " + on.map((k) => names[k]).join(", ") + ".") : h("li", {}, "No hay fuentes externas configuradas en este servidor."),
          off.length ? h("li", {}, "No configuradas (aparecerán como «No verificado»): " + off.map((k) => names[k].split(" (")[0]).join(", ") + ".") : null),
        h("p", { class: "faint" }, "El dueño del sitio podría ver una visita desde el servidor de LinkGuard. Si la URL contiene datos privados (tokens, correos), elimínalos antes.")) });
  }

  /* ===================== Panel ===================== */
  async function viewPanel(main) {
    const recent = h("div", {}, h("p", { class: "muted" }, "Cargando…")), stats = h("div", { class: "grid g4" });
    add(main, h("h1", {}, "Hola, " + state.me.displayName), h("p", { class: "sub" }, "Analiza un enlace antes de abrirlo."),
      h("section", { class: "card pad-lg" }, h("h2", {}, "Analizar una URL"), analyzer()),
      h("div", { style: { height: "16px" } }), stats, h("div", { style: { height: "16px" } }),
      h("div", { class: "grid g2" }, h("section", { class: "card" }, h("div", { class: "row between" }, h("h2", {}, "Análisis recientes"), h("a", { href: "#/historial", class: "btn sm ghost" }, "Ver todo")), recent),
        h("section", { class: "card" }, h("h2", {}, "Estado de las comprobaciones"), capsBox())));
    const [hist, st] = await Promise.all([api("GET", "/api/history?limit=5"), api("GET", "/api/me/stats")]);
    recent.replaceChildren(hist.items.length ? historyTable(hist.items, true) : h("p", { class: "empty" }, "Todavía no has analizado enlaces."));
    stats.replaceChildren(kpi(st.total, "Análisis guardados"), kpi((st.byLevel.alto || 0) + (st.byLevel.critico || 0), "Riesgo alto o crítico"), kpi(st.byMode.activo, "Análisis activos"), kpi(st.averageScore == null ? "—" : st.averageScore, "Puntuación media"));
    if (!st.settings.saveHistory) recent.prepend(h("p", { class: "notice warn" }, "El guardado del historial está desactivado en tu configuración."));
  }
  const kpi = (n, l) => h("div", { class: "card kpi" }, h("div", { class: "n" }, String(n)), h("div", { class: "l" }, l));
  function capsBox() {
    const c = state.caps;
    if (!c) return h("p", { class: "muted" }, "No disponible.");
    const row = (label, ok, why) => h("div", { class: "row between", style: { padding: "6px 0", borderBottom: "1px solid var(--line)" } }, h("span", {}, label), ok ? chip("realizado", "Disponible") : chip("no_verificado", why || "No configurado"));
    return h("div", {}, row("Análisis pasivo (local)", true), row("Análisis activo (red aislada)", c.active, c.active ? null : "No disponible"),
      row("Google Safe Browsing", c.sources.safebrowsing), row("VirusTotal", c.sources.virustotal), row("URLhaus", c.sources.urlhaus), row("PhishTank", c.sources.phishtank),
      !c.active && c.activeReason ? h("p", { class: "faint" }, c.activeReason) : null);
  }

  /* ===================== Analizar / Resultado ===================== */
  function viewAnalyze(main) {
    add(main, h("h1", {}, "Analizar URL"), h("p", { class: "sub" }, "Pega un enlace sospechoso: te diremos qué tan riesgoso parece y por qué."),
      h("section", { class: "card pad-lg" }, analyzer()),
      h("div", { style: { height: "16px" } }),
      h("div", { class: "grid g2" },
        h("div", { class: "card" }, h("h3", {}, "Análisis pasivo (siempre)"), h("p", { class: "muted" }, "Revisa la dirección sin conectarse a ella: imitación de marcas, caracteres engañosos, IP, redirecciones ocultas, archivos peligrosos y más.")),
        h("div", { class: "card" }, h("h3", {}, "Análisis activo (opcional)"), h("p", { class: "muted" }, "Con tu confirmación, el servidor consulta DNS, antigüedad del dominio, certificado, redirecciones y bases de amenazas. Nunca desde tu equipo."))));
  }
  function viewResult(main, id) {
    if (id) {
      add(main, h("p", { class: "muted" }, "Cargando informe…"));
      return api("GET", "/api/history/" + encodeURIComponent(id)).then((r) => { main.replaceChildren(); report(main, r, true); });
    }
    if (!state.current) { location.hash = "#/analizar"; return; }
    report(main, state.current, false);
  }
  function gauge(score) {
    const R = 78, C = 2 * Math.PI * R;
    return h("div", { class: "gauge", role: "img", "aria-label": "Puntuación de riesgo " + score + " de 100" },
      s("svg", { viewBox: "0 0 190 190" }, s("circle", { cx: 95, cy: 95, r: R, fill: "none", stroke: "#243049", "stroke-width": 14 }),
        s("circle", { cx: 95, cy: 95, r: R, fill: "none", stroke: "var(--lv)", "stroke-width": 14, "stroke-linecap": "round", "stroke-dasharray": (C * score / 100) + " " + C })),
      h("div", { class: "val" }, h("b", {}, String(score)), h("span", {}, "de 100 · riesgo")));
  }
  function report(main, data, fromHistory) {
    const r = data.report, ov = overall(r);
    const actions = h("div", { class: "row" },
      h("button", { class: "btn", type: "button", onclick: async () => toast(await copyText(data.text) ? "Informe copiado al portapapeles" : "No se pudo copiar") }, icon("copy"), "Copiar informe"),
      !fromHistory ? h("a", { class: "btn", href: "#/analizar" }, "Analizar otra URL") : h("a", { class: "btn", href: "#/historial" }, icon("back"), "Volver al historial"),
      data.id ? h("button", { class: "btn danger", type: "button", onclick: async () => {
        if (await modal({ title: "¿Borrar este análisis?", body: h("p", {}, "Se eliminará de tu historial. No se puede deshacer."), okText: "Borrar", danger: true, onOk: () => api("DELETE", "/api/history/" + encodeURIComponent(data.id)) })) { toast("Análisis borrado"); location.hash = "#/historial"; }
      } }, icon("trash"), "Borrar") : null);
    const canActive = !fromHistory && r.mode === "pasivo" && state.caps && state.caps.active;
    add(main, 
      h("div", { class: "row between", style: { marginBottom: "14px" } }, h("div", {}, h("h1", {}, "Resultado del análisis"), h("p", { class: "sub", style: { margin: 0 } }, "Análisis " + r.mode + " · " + fmtDate(r.analyzedAt))), actions),
      h("section", { class: "card pad-lg verdict lv-" + r.level },
        gauge(r.score),
        h("div", { class: "stack" },
          h("div", { class: "row" }, badge(r.level, r.levelLabel), chip(ov)),
          h("h2", {}, r.levelLabel + " (" + r.score + "/100)"),
          h("p", {}, r.summary), h("p", { class: "muted", style: { margin: 0 } }, overallText[ov]),
          h("div", { class: "target" }, h("div", { class: "faint" }, "Sitio real al que lleva la dirección"), h("div", { class: "host" }, r.url.unicodeHost),
            r.url.unicodeHost !== r.url.host ? h("div", { class: "mono faint" }, "Forma técnica (punycode): " + r.url.host) : null,
            h("div", { class: "mono faint", style: { marginTop: "4px" } }, r.url.normalized)),
          r.reasons.length ? h("div", {}, h("strong", {}, "Motivos principales"), h("ul", { class: "reasons" }, r.reasons.map((x) => h("li", {}, x)))) : null,
          h("div", {}, h("div", { class: "row between faint" }, h("span", {}, "Comprobaciones realizadas"), h("span", {}, r.coverage.done + " de " + r.coverage.total)),
            h("div", { class: "coverage", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": r.coverage.total, "aria-valuenow": r.coverage.done }, h("i", { style: { width: (100 * r.coverage.done / r.coverage.total) + "%" } }))),
          data.saved === false && !fromHistory ? h("p", { class: "faint" }, "Este análisis no se guardó (el historial está desactivado).") : null,
          r.redacted ? h("p", { class: "faint" }, "Por privacidad, los parámetros (?…) y fragmentos (#…) de la URL no se guardaron.") : null)),
      canActive ? h("div", { class: "notice", style: { margin: "14px 0" } }, h("div", { class: "row between" }, h("span", {}, "¿Quieres más evidencia? El análisis activo revisa DNS, certificado, antigüedad, redirecciones y bases de amenazas."),
        h("button", { class: "btn sm primary", type: "button", onclick: () => rerunActive(r.url.input) }, icon("bolt"), "Ejecutar análisis activo"))) : h("div", { style: { height: "16px" } }),
      h("section", { class: "card", style: { marginBottom: "16px" } }, h("h2", {}, "Qué te recomendamos"), h("ul", { class: "advice" }, r.advice.map((x) => h("li", {}, x)))),
      h("h2", {}, "Informe por secciones"),
      r.sections.map((sec) => section(sec)),
      h("section", { class: "card", style: { marginTop: "16px" } }, h("h2", {}, "Evaluación general"),
        h("p", {}, "Puntuación " + r.score + "/100 · " + r.levelLabel + ". " + (r.floors && r.floors.length ? "Incluye un mínimo de " + Math.max(...r.floors) + " por coincidencia en bases de amenazas." : "")),
        h("p", { class: "muted" }, "Fuentes externas consultadas: " + (r.sources.length ? r.sources.join(", ") : "ninguna") + "."),
        h("h3", {}, "Todas las comprobaciones"),
        h("div", { class: "checks" }, r.checks.map((c) => h("div", { class: "checkitem" }, h("div", { class: "row between" }, h("span", {}, c.label), chip(c.status === "realizado" ? "realizado" : "no_verificado")),
          h("div", { class: "reason" }, (c.mode === "pasivo" ? "Pasiva" : c.mode === "activo" ? "Activa" : "Fuente externa") + (c.reason ? " · " + c.reason : "") + (c.cached ? " · resultado en caché" : ""))))),
        h("p", { class: "faint", style: { marginTop: "14px" } }, r.disclaimer)));
  }
  async function rerunActive(url) {
    if (!(await confirmActive(url))) return;
    toast("Ejecutando análisis activo…", 4000);
    try { state.current = await api("POST", "/api/analyze", { url, active: true, confirm: true }); render(); } catch (e) { toast(e.message, 5000); }
  }
  function section(sec) {
    const det = h("details", { class: "section", open: sec.status === "peligroso" || sec.status === "sospechoso" },
      h("summary", {}, h("span", { class: "row" }, icon("chev", "caret"), sec.title), chip(sec.status)),
      h("div", { class: "body" },
        sec.indicators.length ? sec.indicators.map((i) => h("div", { class: "ind" }, chip(i.status),
          h("div", {}, h("div", { class: "t" }, i.title), h("p", {}, i.explanation), i.source ? h("p", { class: "faint" }, "Fuente: " + i.source) : null),
          h("details", {}, h("summary", {}, "Detalles técnicos"), h("div", { class: "tech" }, i.technical + (i.evidence ? "\nEvidencia: " + i.evidence : "") + "\nIndicador: " + i.id + " · puntos " + i.points + " × certeza " + i.confidence))))
          : h("p", { class: "muted" }, "Sin hallazgos en esta sección."),
        sec.checks.filter((c) => c.status !== "realizado").map((c) => h("div", { class: "ind" }, chip("no_verificado"), h("div", {}, h("div", { class: "t" }, c.label), h("p", {}, c.reason || "No se realizó"))))));
    return det;
  }

  /* ===================== Historial ===================== */
  function historyTable(items, compact) {
    if (!items.length) return h("p", { class: "empty" }, "Sin resultados.");
    return h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Riesgo"), h("th", {}, "URL"), compact ? null : h("th", { class: "hide-sm" }, "Modo"), h("th", { class: "hide-sm" }, "Fecha"), compact ? null : h("th", {}, h("span", { class: "sr" }, "Acciones")))),
      h("tbody", {}, items.map((it) => {
        const open = () => { location.hash = "#/resultado/" + it.id; };
        return h("tr", { class: "clickable", tabindex: "0", onclick: open, onkeydown: (e) => { if (e.key === "Enter") open(); } },
          h("td", {}, h("span", { class: "lv-" + it.level }, h("span", { class: "score-pill" }, String(it.score)), " ", badge(it.level))),
          h("td", {}, h("strong", {}, it.host), h("span", { class: "mono faint" }, it.url)),
          compact ? null : h("td", { class: "hide-sm" }, it.mode === "activo" ? "Activo" : "Pasivo"),
          h("td", { class: "hide-sm faint" }, fmtDate(it.createdAt)),
          compact ? null : h("td", {}, h("button", { class: "btn sm ghost", type: "button", "aria-label": "Borrar análisis de " + it.host, onclick: async (e) => {
            e.stopPropagation();
            if (await modal({ title: "¿Borrar este análisis?", body: h("p", {}, it.host), okText: "Borrar", danger: true, onOk: () => api("DELETE", "/api/history/" + encodeURIComponent(it.id)) })) { toast("Análisis borrado"); render(); }
          } }, icon("trash"))));
      }))));
  }
  async function viewHistory(main) {
    const q = state.histQuery, list = h("div", {}, h("p", { class: "muted" }, "Cargando…")), pager = h("div", { class: "pager" });
    const sel = (id, label, opts, val) => h("div", {}, h("label", { class: "f", for: id }, label), h("select", { class: "in", id }, opts.map(([v, t]) => h("option", { value: v, selected: v === val }, t))));
    const search = h("input", { class: "in", id: "hq", type: "search", placeholder: "Dominio o URL", value: q.q, maxlength: 200 });
    const form = h("form", { class: "filters", onsubmit: (e) => { e.preventDefault(); Object.assign(q, { q: search.value.trim(), level: form.querySelector("#hl").value, mode: form.querySelector("#hm").value, from: form.querySelector("#hf").value, to: form.querySelector("#ht").value, offset: 0 }); load(); } },
      h("div", { class: "wide" }, h("label", { class: "f", for: "hq" }, "Buscar"), search),
      sel("hl", "Nivel", [["", "Todos"], ...LEVELS.map((l) => [l, LV[l]])], q.level),
      sel("hm", "Modo", [["", "Todos"], ["pasivo", "Pasivo"], ["activo", "Activo"]], q.mode),
      h("div", {}, h("label", { class: "f", for: "hf" }, "Desde"), h("input", { class: "in", id: "hf", type: "date", value: q.from })),
      h("div", {}, h("label", { class: "f", for: "ht" }, "Hasta"), h("input", { class: "in", id: "ht", type: "date", value: q.to })),
      h("button", { class: "btn primary", type: "submit" }, "Filtrar"));
    add(main, h("div", { class: "row between" }, h("div", {}, h("h1", {}, "Historial"), h("p", { class: "sub" }, "Solo tú puedes ver tus análisis.")),
      h("button", { class: "btn danger", type: "button", onclick: clearAll }, icon("trash"), "Borrar todo el historial")),
      h("section", { class: "card" }, form), h("div", { style: { height: "14px" } }), h("section", { class: "card" }, list, pager));
    const LIM = 20;
    async function load() {
      const p = new URLSearchParams({ limit: LIM, offset: q.offset }); for (const k of ["level", "mode", "q", "from", "to"]) if (q[k]) p.set(k, q[k]);
      try {
        const r = await api("GET", "/api/history?" + p);
        list.replaceChildren(r.items.length ? historyTable(r.items) : h("p", { class: "empty" }, r.total === 0 && !q.q && !q.level && !q.mode && !q.from && !q.to ? "Tu historial está vacío." : "Ningún análisis coincide con los filtros."));
        pager.replaceChildren(h("span", { class: "faint" }, r.total ? (q.offset + 1) + "–" + Math.min(q.offset + LIM, r.total) + " de " + r.total : ""),
          h("div", { class: "row" }, h("button", { class: "btn sm", type: "button", disabled: q.offset === 0, onclick: () => { q.offset = Math.max(0, q.offset - LIM); load(); } }, "Anterior"),
            h("button", { class: "btn sm", type: "button", disabled: q.offset + LIM >= r.total, onclick: () => { q.offset += LIM; load(); } }, "Siguiente")));
      } catch (e) { list.replaceChildren(h("p", { class: "err" }, e.message)); }
    }
    async function clearAll() {
      if (await modal({ title: "¿Borrar todo tu historial?", body: h("p", {}, "Se eliminarán todos tus análisis guardados de forma permanente. Las estadísticas globales anónimas no contienen tus URL."), okText: "Borrar todo", danger: true,
        onOk: () => api("DELETE", "/api/history", { confirm: true }) })) { toast("Historial borrado"); q.offset = 0; load(); }
    }
    load();
  }

  /* ===================== Estadísticas ===================== */
  function dailyChart(days) {
    const max = Math.max(1, ...days.map((d) => d.n));
    return h("div", {}, h("div", { class: "bars", role: "img", "aria-label": "Análisis por día en los últimos 30 días" },
      days.map((d) => h("div", { class: "b", title: fmtDay(d.day) + ": " + d.n + " análisis, " + d.risky + " de riesgo alto/crítico", style: { height: (100 * d.n / max) + "%" } },
        d.n ? h("span", { class: "r", style: { height: (100 * d.risky / d.n) + "%" } }) : null))),
      h("div", { class: "bars-x" }, h("span", {}, fmtDay(days[0].day)), h("span", {}, fmtDay(days[days.length - 1].day))),
      h("div", { class: "legend", style: { marginTop: "8px" } }, h("span", {}, h("i", { style: { background: "var(--blue)" } }), "Análisis"), h("span", {}, h("i", { style: { background: "var(--orange)" } }), "Riesgo alto o crítico")));
  }
  function levelBars(byLevel) {
    const total = Math.max(1, Object.values(byLevel).reduce((a, b) => a + b, 0));
    return h("div", {}, LEVELS.map((l) => h("div", { class: "hbar lv-" + l }, h("span", {}, LV[l]), h("div", { class: "track" }, h("i", { style: { width: (100 * byLevel[l] / total) + "%" } })), h("span", { class: "faint" }, String(byLevel[l])))));
  }
  async function viewStats(main) {
    add(main, h("h1", {}, "Mis estadísticas"), h("p", { class: "sub" }, "Calculadas solo con tu historial guardado."));
    const st = await api("GET", "/api/me/stats");
    add(main, h("div", { class: "grid g4" }, kpi(st.total, "Análisis guardados"), kpi((st.byLevel.alto || 0) + (st.byLevel.critico || 0), "Riesgo alto o crítico"), kpi(st.byMode.pasivo, "Pasivos"), kpi(st.byMode.activo, "Activos")),
      h("div", { style: { height: "16px" } }),
      h("div", { class: "grid g2" }, h("section", { class: "card" }, h("h2", {}, "Últimos 30 días"), dailyChart(st.daily)), h("section", { class: "card" }, h("h2", {}, "Por nivel de riesgo"), levelBars(st.byLevel))),
      h("div", { style: { height: "16px" } }),
      h("section", { class: "card" }, h("h2", {}, "Dominios de mayor riesgo que analizaste"),
        st.topRisky.length ? h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Dominio"), h("th", {}, "Veces"), h("th", {}, "Máx."))), h("tbody", {}, st.topRisky.map((d) => h("tr", {}, h("td", { class: "mono" }, d.domain), h("td", {}, String(d.n)), h("td", {}, String(d.maxScore))))))
          : h("p", { class: "empty" }, "Ningún análisis de riesgo alto o crítico.")));
  }

  /* ===================== Configuración ===================== */
  function viewSettings(main) {
    const me = state.me, st = me.settings;
    const msg = h("p", { class: "ok", role: "status" }), err = errBox();
    const sw = (id, label, desc, val) => h("label", { class: "check", for: id, style: { padding: "10px 0" } }, h("span", { class: "switch" }, h("input", { type: "checkbox", id, checked: val })), h("span", {}, h("strong", {}, label), h("br"), h("span", { class: "faint" }, desc)));
    const retention = h("select", { class: "in", id: "retention" }, [7, 30, 90, 365].map((d) => h("option", { value: String(d), selected: d === st.retentionDays }, d === 365 ? "1 año" : d + " días")));
    const prefs = h("form", { onsubmit: async (e) => {
      e.preventDefault(); setErr(err); msg.textContent = "";
      try { me.settings = await api("PATCH", "/api/me/settings", { saveHistory: prefs.querySelector("#saveHistory").checked, stripQuery: prefs.querySelector("#stripQuery").checked, retentionDays: Number(retention.value) }); msg.textContent = "Preferencias guardadas."; }
      catch (ex) { setErr(err, ex); }
    } },
      sw("saveHistory", "Guardar mis análisis en el historial", "Si lo desactivas, los análisis nuevos no se guardan.", st.saveHistory),
      sw("stripQuery", "No guardar parámetros ni fragmentos de las URL", "Recomendado: los «?token=…» o «#…» pueden contener datos privados.", st.stripQuery),
      h("div", { class: "field" }, h("label", { class: "f", for: "retention" }, "Borrar automáticamente análisis más antiguos que"), retention),
      h("div", { class: "row", style: { marginTop: "14px" } }, h("button", { class: "btn primary", type: "submit" }, "Guardar preferencias")), msg, err);

    const nameIn = h("input", { class: "in", id: "name", value: me.displayName, maxlength: 40 }), msgN = h("p", { class: "ok", role: "status" }), errN = errBox();
    const profile = h("form", { onsubmit: async (e) => { e.preventDefault(); setErr(errN); msgN.textContent = ""; try { state.me = await api("PATCH", "/api/me", { displayName: nameIn.value }); msgN.textContent = "Nombre actualizado."; } catch (ex) { setErr(errN, ex); } } },
      h("div", { class: "field" }, h("label", { class: "f", for: "name" }, "Nombre"), nameIn), h("div", { class: "field" }, h("label", { class: "f" }, "Correo"), h("div", { class: "mono" }, me.email)),
      h("div", { class: "row", style: { marginTop: "14px" } }, h("button", { class: "btn", type: "submit" }, "Guardar nombre")), msgN, errN);

    const cur = h("input", { class: "in", id: "cur", type: "password", autocomplete: "current-password" }), nw = h("input", { class: "in", id: "nw", type: "password", autocomplete: "new-password", minlength: 10 });
    const msgP = h("p", { class: "ok", role: "status" }), errP = errBox();
    const pass = h("form", { onsubmit: async (e) => { e.preventDefault(); setErr(errP); msgP.textContent = ""; try { await api("POST", "/api/me/password", { currentPassword: cur.value, newPassword: nw.value }); cur.value = nw.value = ""; msgP.textContent = "Contraseña cambiada. Se cerraron tus otras sesiones."; } catch (ex) { setErr(errP, ex); } } },
      h("div", { class: "field" }, h("label", { class: "f", for: "cur" }, "Contraseña actual"), cur), h("div", { class: "field" }, h("label", { class: "f", for: "nw" }, "Nueva contraseña (mín. 10)"), nw),
      h("div", { class: "row", style: { marginTop: "14px" } }, h("button", { class: "btn", type: "submit" }, "Cambiar contraseña")), msgP, errP);

    add(main, h("h1", {}, "Configuración"), h("p", { class: "sub" }, "Tu cuenta y tu privacidad."),
      h("div", { class: "grid g2" }, h("section", { class: "card" }, h("h2", {}, "Privacidad del historial"), prefs),
        h("div", { class: "grid" }, h("section", { class: "card" }, h("h2", {}, "Perfil"), profile), h("section", { class: "card" }, h("h2", {}, "Contraseña"), pass))),
      h("div", { style: { height: "16px" } }),
      h("section", { class: "card" }, h("h2", {}, "App en tu dispositivo"),
        standalone() ? h("p", { class: "ok" }, "Estás usando LinkGuard como app instalada.")
          : h("div", { class: "stack" }, h("p", { class: "muted" }, "Instala LinkGuard para abrirla desde tu pantalla de inicio como cualquier app. En Android también aparecerá en el menú «Compartir»: comparte un enlace desde WhatsApp, el correo o el navegador y LinkGuard lo recibe listo para analizar."),
            h("button", { class: "btn primary", type: "button", onclick: install }, icon("download"), "Instalar LinkGuard"))),
      h("div", { style: { height: "16px" } }),
      h("section", { class: "card" }, h("h2", {}, "Mis datos"),
        h("p", { class: "muted" }, "Descarga una copia de tu cuenta e historial, o elimina tu cuenta y todos tus análisis."),
        h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: exportData }, icon("download"), "Descargar mis datos (JSON)"),
          h("button", { class: "btn danger", type: "button", onclick: deleteAccount }, icon("trash"), "Eliminar mi cuenta"))));
  }
  async function exportData() {
    try {
      const data = await api("GET", "/api/me/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = "linkguard-mis-datos.json"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { toast(e.message); }
  }
  async function deleteAccount() {
    const pw = h("input", { class: "in", type: "password", id: "delpw", autocomplete: "current-password" });
    const ok = await modal({ title: "¿Eliminar tu cuenta?", okText: "Eliminar definitivamente", danger: true,
      body: h("div", { class: "stack" }, h("p", {}, "Se borrarán tu cuenta, tu configuración y todo tu historial. No se puede deshacer."), h("div", {}, h("label", { class: "f", for: "delpw" }, "Escribe tu contraseña para confirmar"), pw)),
      onOk: () => api("DELETE", "/api/me", { password: pw.value, confirm: true }) });
    if (ok) { state.me = null; location.hash = ""; toast("Tu cuenta fue eliminada"); render(); }
  }

  /* ===================== Administración ===================== */
  async function viewAdmin(main) {
    add(main, h("h1", {}, "Administración"), h("p", { class: "sub" }, "Cifras agregadas y gestión de cuentas. La administración no puede ver URL ni historiales de los usuarios."));
    const [st, sys] = await Promise.all([api("GET", "/api/admin/stats"), api("GET", "/api/admin/system")]);
    const usersBox = h("div"), auditBox = h("div");
    add(main, 
      h("div", { class: "grid g4" }, kpi(st.users.total, "Cuentas"), kpi(st.users.active30, "Activas (30 días)"), kpi(st.users.new30, "Nuevas (30 días)"), kpi(st.analyses.total, "Análisis totales")),
      h("div", { style: { height: "16px" } }),
      h("div", { class: "grid g2" }, h("section", { class: "card" }, h("h2", {}, "Análisis por día (todas las cuentas)"), dailyChart(st.analyses.daily)),
        h("section", { class: "card" }, h("h2", {}, "Distribución por nivel"), levelBars(st.analyses.byLevel), h("p", { class: "faint" }, "Pasivos: " + st.analyses.byMode.pasivo + " · Activos: " + st.analyses.byMode.activo), h("p", { class: "faint" }, st.privacyNote))),
      h("div", { style: { height: "16px" } }),
      h("section", { class: "card" }, h("h2", {}, "Estado del sistema"),
        h("div", { class: "grid g3" },
          h("div", {}, h("div", { class: "faint" }, "Versión"), h("div", {}, sys.version + " · Node " + sys.node)),
          h("div", {}, h("div", { class: "faint" }, "Registro de cuentas"), h("div", {}, sys.registration === "open" ? "Abierto" : "Cerrado")),
          h("div", {}, h("div", { class: "faint" }, "Servicio de red aislado"), sys.netcheck && sys.netcheck.ok ? chip("realizado", "En línea") : chip("no_verificado", "No disponible" + (sys.netcheck && sys.netcheck.error ? " (" + sys.netcheck.error + ")" : "")))),
        h("div", { style: { height: "10px" } }), capsBox()),
      h("div", { style: { height: "16px" } }),
      h("section", { class: "card" }, h("h2", {}, "Cuentas"), usersBox),
      h("div", { style: { height: "16px" } }),
      h("section", { class: "card" }, h("h2", {}, "Bitácora de administración"), auditBox));
    const err = errBox(), emailQ = h("input", { class: "in", type: "email", id: "aq", placeholder: "Correo exacto", maxlength: 254 });
    let filter = {};
    const form = h("form", { class: "row", style: { marginBottom: "12px" }, onsubmit: (e) => { e.preventDefault(); filter = emailQ.value.trim() ? { email: emailQ.value.trim() } : {}; loadUsers(); } },
      h("div", { style: { flex: "1", minWidth: "220px" } }, h("label", { class: "sr", for: "aq" }, "Buscar por correo exacto"), emailQ), h("button", { class: "btn", type: "submit" }, "Buscar"),
      h("button", { class: "btn ghost", type: "button", onclick: () => { emailQ.value = ""; filter = {}; loadUsers(); } }, "Ver todas"));
    const tableBox = h("div");
    add(usersBox, h("p", { class: "faint" }, "Los correos se muestran enmascarados. Para encontrar una cuenta concreta, escribe su correo completo."), form, err, tableBox);
    async function loadUsers() {
      setErr(err);
      try {
        const r = await api("GET", "/api/admin/users?" + new URLSearchParams({ limit: 100, ...filter }));
        tableBox.replaceChildren(r.items.length ? h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Cuenta"), h("th", {}, "Rol"), h("th", {}, "Estado"), h("th", { class: "hide-sm" }, "Alta"), h("th", { class: "hide-sm" }, "Último acceso"), h("th", { class: "hide-sm" }, "Análisis"))),
          h("tbody", {}, r.items.map((u) => {
            const role = h("select", { class: "in", "aria-label": "Rol de " + u.displayName, disabled: u.self }, h("option", { value: "user", selected: u.role === "user" }, "Usuario"), h("option", { value: "admin", selected: u.role === "admin" }, "Administración"));
            const status = h("select", { class: "in", "aria-label": "Estado de " + u.displayName, disabled: u.self }, h("option", { value: "active", selected: u.status === "active" }, "Activa"), h("option", { value: "disabled", selected: u.status === "disabled" }, "Desactivada"));
            const save = async (field, el, prev) => {
              const ok = await modal({ title: "¿Confirmar el cambio?", body: h("p", {}, (field === "role" ? "Cambiar el rol de " : "Cambiar el estado de ") + u.displayName + " (" + u.email + ")."), okText: "Confirmar",
                onOk: () => api("PATCH", "/api/admin/users/" + u.id, { [field]: el.value }) });
              if (ok) { toast("Cuenta actualizada"); loadAudit(); } else el.value = prev;
            };
            role.addEventListener("change", () => save("role", role, u.role)); status.addEventListener("change", () => save("status", status, u.status));
            return h("tr", {}, h("td", {}, h("strong", {}, u.displayName + (u.self ? " (tú)" : "")), h("div", { class: "mono faint" }, u.email)), h("td", {}, role), h("td", {}, status),
              h("td", { class: "hide-sm faint" }, fmtDate(u.createdAt)), h("td", { class: "hide-sm faint" }, u.lastLoginAt ? fmtDate(u.lastLoginAt) : "—"), h("td", { class: "hide-sm" }, String(u.analyses)));
          })))) : h("p", { class: "empty" }, "No se encontró ninguna cuenta."));
      } catch (e) { setErr(err, e); }
    }
    async function loadAudit() {
      const r = await api("GET", "/api/admin/audit");
      const names = { cambio_rol: "Cambio de rol", cambio_estado: "Cambio de estado", cambio_contrasena: "Cambio de contraseña", cuenta_eliminada: "Cuenta eliminada", cli_admin: "Administrador por consola", cli_rol: "Rol por consola" };
      auditBox.replaceChildren(r.items.length ? h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Fecha"), h("th", {}, "Acción"), h("th", {}, "Quién"), h("th", {}, "Cuenta"), h("th", {}, "Detalle"))),
        h("tbody", {}, r.items.map((a) => h("tr", {}, h("td", { class: "faint" }, fmtDate(a.createdAt)), h("td", {}, names[a.action] || a.action), h("td", {}, a.actor || "Sistema"), h("td", {}, a.targetId ? "#" + a.targetId : "—"), h("td", { class: "faint" }, a.detail || "")))))) : h("p", { class: "empty" }, "Sin eventos."));
    }
    loadUsers(); loadAudit();
  }

  /* ===================== Ayuda ===================== */
  function viewHelp(main) {
    const lv = [["bajo", "0–20", "Sin señales relevantes en lo comprobado."], ["moderado", "21–40", "Algunas señales; revisa con cuidado."], ["elevado", "41–60", "Varias señales; no ingreses datos."], ["alto", "61–80", "Características típicas de fraude."], ["critico", "81–100", "Muy probablemente peligroso o confirmado por bases de amenazas."]];
    add(main, h("h1", {}, "Cómo funciona LinkGuard"), h("p", { class: "sub" }, "Qué revisamos, cómo puntuamos y qué limitaciones tiene."),
      h("div", { class: "grid g2" },
        h("section", { class: "card" }, h("h2", {}, "Niveles de riesgo"), lv.map(([l, r, d]) => h("div", { class: "row", style: { padding: "6px 0" } }, badge(l), h("span", { class: "faint" }, r), h("span", {}, d)))),
        h("section", { class: "card" }, h("h2", {}, "Estados de cada comprobación"),
          h("p", {}, chip("seguro"), " No se encontró el problema que se buscaba."), h("p", {}, chip("sospechoso"), " Señal que por sí sola no prueba un fraude."),
          h("p", {}, chip("peligroso"), " Señal fuerte de engaño o amenaza."), h("p", {}, chip("no_verificado"), " No se comprobó (no solicitado, fuente no configurada o error). Nunca cuenta como seguro."))),
      h("div", { style: { height: "16px" } }),
      h("section", { class: "card stack" }, h("h2", {}, "Puntuación"),
        h("p", {}, "Cada señal aporta puntos multiplicados por su certeza; el total se limita a 100. Una coincidencia confirmada en una base de amenazas fija un mínimo de 85–90."),
        h("p", {}, "HTTPS no hace que un enlace sea seguro: la mayoría del phishing actual usa HTTPS. Por eso no resta puntos; su ausencia sí suma."),
        h("h3", {}, "Limitaciones"),
        h("ul", {}, h("li", {}, "Un sitio fraudulento nuevo puede no tener señales todavía: un riesgo bajo no es una garantía."),
          h("li", {}, "La detección de imitaciones usa una lista curada de marcas; no cubre todas las empresas."),
          h("li", {}, "El análisis activo no ejecuta el código de la página, así que no ve lo que un script mostraría después."),
          h("li", {}, "Las fuentes externas dependen de sus propias bases y límites de uso."))),
      h("div", { style: { height: "16px" } }),
      h("section", { class: "card stack" }, h("h2", {}, "Tu privacidad"),
        h("ul", {}, h("li", {}, "El análisis pasivo se hace sin conectarse al sitio."), h("li", {}, "El activo solo se ejecuta si lo confirmas, y lo hace el servidor, no tu equipo."),
          h("li", {}, "Por defecto no guardamos parámetros ni fragmentos de las URL; puedes desactivar el historial o borrarlo cuando quieras."),
          h("li", {}, "La administración solo ve cifras agregadas, sin URL ni historiales."))));
  }

  boot();
})();
