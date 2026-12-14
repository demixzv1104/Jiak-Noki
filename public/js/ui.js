"use strict";
/* Utilidades de interfaz. REGLA: todo texto dinámico se inserta con textContent (nunca innerHTML),
   así un dato hostil (p. ej. una URL con <script>) solo se muestra como texto. */
(function () {
  const SVGNS = "http://www.w3.org/2000/svg";
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "dataset") Object.assign(el.dataset, v);
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);   // CSSOM: permitido por la CSP
      else if (k === "value") el.value = v;
      else if (k === "checked" || k === "disabled" || k === "selected" || k === "open") el[k] = !!v;
      else if (k === "href") { if (!/^(#|\/(?!\/))/.test(String(v))) throw new Error("href no permitido"); el.setAttribute("href", v); }  // solo enlaces internos
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    append(el, kids);
    return el;
  }
  function append(el, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k === null || k === undefined || k === false) continue;
      el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    }
    return el;
  }
  function s(tag, attrs, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
    for (const k of kids) el.appendChild(k);
    return el;
  }
  // Iconos (trazos simples, sin recursos externos)
  const P = {
    shield: "M12 3 4 6v6c0 5 3.4 8.6 8 9.9 4.6-1.3 8-4.9 8-9.9V6Z",
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-4.3-4.3",
    home: "M3 11 12 4l9 7M5 10v10h14V10",
    history: "M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7v5l3 2",
    chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
    gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm8 3 2-1-2-4-2 1a7 7 0 0 0-2-1l-.5-2h-4l-.5 2a7 7 0 0 0-2 1l-2-1-2 4 2 1a7 7 0 0 0 0 2l-2 1 2 4 2-1a7 7 0 0 0 2 1l.5 2h4l.5-2a7 7 0 0 0 2-1l2 1 2-4-2-1a7 7 0 0 0 0-2Z",
    admin: "M12 3 4 6v6c0 5 3.4 8.6 8 9.9 4.6-1.3 8-4.9 8-9.9V6ZM9 12l2 2 4-4",
    help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-12a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14m0 3h.01",
    out: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
    copy: "M9 9h11v11H9zM5 15H4V4h11v1",
    trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
    menu: "M4 6h16M4 12h16M4 18h16",
    chev: "M9 6l6 6-6 6",
    back: "M15 6l-6 6 6 6",
    bolt: "M13 2 4 14h7l-1 8 9-12h-7Z",
    download: "M12 4v11M7 10l5 5 5-5M5 20h14"
  };
  function icon(name, cls) {
    return s("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", class: cls || "" }, s("path", { d: P[name] || "" }));
  }

  /* Cliente de la API: mismo origen, JSON, cookie HttpOnly gestionada por el navegador. */
  class ApiError extends Error { constructor(status, body) { super((body && body.error && body.error.message) || "Error " + status); this.status = status; this.code = body && body.error && body.error.code; this.body = body; } }
  async function api(method, path, body) {
    let r;
    try {
      r = await fetch(path, { method, credentials: "same-origin", headers: body !== undefined ? { "Content-Type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (_) { throw new ApiError(0, { error: { message: "No hay conexión con el servidor" } }); }
    let j = null; try { j = await r.json(); } catch (_) {}
    if (!r.ok) { const e = new ApiError(r.status, j); if (r.status === 401 && path !== "/api/auth/login") window.dispatchEvent(new CustomEvent("lg:unauthorized")); throw e; }
    return j;
  }

  function toast(msg, ms) {
    const t = h("div", { class: "toast", role: "status" }, msg);
    document.body.appendChild(t); setTimeout(() => t.remove(), ms || 2800);
  }
  // Diálogo modal accesible. Devuelve una promesa con true/false (o el valor que resuelva onOk).
  function modal({ title, body, okText, cancelText, danger, onOk }) {
    return new Promise((resolve) => {
      const prev = document.activeElement;
      const err = h("p", { class: "err", role: "alert" });
      const ok = h("button", { class: "btn " + (danger ? "danger" : "primary"), type: "button" }, okText || "Aceptar");
      const cancel = h("button", { class: "btn", type: "button" }, cancelText || "Cancelar");
      const id = "m" + Math.random().toString(36).slice(2);
      const box = h("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-labelledby": id }, h("h2", { id }, title), body, err, h("div", { class: "actions" }, cancel, ok));
      const ov = h("div", { class: "overlay" }, box);
      const close = (v) => { ov.remove(); document.removeEventListener("keydown", key); if (prev && prev.focus) prev.focus(); resolve(v); };
      const key = (e) => { if (e.key === "Escape") close(false); if (e.key === "Tab") { const f = box.querySelectorAll("button, input, select, textarea, [tabindex]"); if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } } };
      cancel.addEventListener("click", () => close(false));
      ov.addEventListener("click", (e) => { if (e.target === ov) close(false); });
      ok.addEventListener("click", async () => {
        if (!onOk) return close(true);
        ok.disabled = true; err.textContent = "";
        try { const v = await onOk(); close(v === undefined ? true : v); } catch (e) { err.textContent = e.message; ok.disabled = false; }
      });
      document.addEventListener("keydown", key);
      document.body.appendChild(ov);
      (box.querySelector("input") || ok).focus();
    });
  }
  const fmtDate = (iso) => { try { return new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }); } catch (_) { return iso; } };
  const fmtDay = (d) => { try { return new Date(d + "T12:00:00Z").toLocaleDateString("es-MX", { day: "numeric", month: "short" }); } catch (_) { return d; } };
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (_) {
      const ta = h("textarea", { class: "sr", readonly: true }); ta.value = text; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand("copy"); } catch (_) {} ta.remove(); return ok;
    }
  }
  window.LG = { h, s, append, icon, api, ApiError, toast, modal, fmtDate, fmtDay, copyText };
})();
