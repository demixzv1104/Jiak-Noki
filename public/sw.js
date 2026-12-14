/* Service worker de LinkGuard: permite instalar la app y abrirla rápido.
   - Solo guarda en caché la interfaz (HTML, CSS, JS, iconos).
   - /api/ va SIEMPRE por red: nunca se guardan informes, historial ni datos de la cuenta en caché. */
"use strict";
const VERSION = "lg-v1";
const SHELL = ["/", "/css/app.css", "/js/ui.js", "/js/app.js", "/favicon.svg", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;   // red directa
  const key = e.request.mode === "navigate" ? "/" : e.request;   // /compartir y demás navegaciones usan la misma interfaz
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const cached = await cache.match(key);
    const fresh = fetch(e.request.mode === "navigate" ? "/" : e.request).then((res) => { if (res.ok) cache.put(key, res.clone()); return res; }).catch(() => cached);
    return cached || fresh;
  }));
});
