/* Invitación XV años — Almari Danisa. Sin librerías externas. */
(function () {
  'use strict';
  var raiz = document.documentElement;
  var contenido = document.getElementById('contenido');
  var abrir = document.getElementById('abrir');
  var portada = document.getElementById('portada');
  var titulo = document.getElementById('titulo');
  var calma = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);

  /* Cada hoja lleva impresa su mitad del título: al abrirse se separan. */
  document.querySelectorAll('.hoja-cara').forEach(function (cara) {
    var copia = titulo.cloneNode(true);
    copia.removeAttribute('id');
    var h1 = copia.querySelector('h1');
    var p = document.createElement('p');
    p.className = h1.className;
    p.innerHTML = h1.innerHTML;
    h1.replaceWith(p);
    cara.appendChild(copia);
  });

  /* Días que faltan, según el calendario de Sonora (UTC-7 todo el año). */
  (function () {
    var hoy = Math.floor((Date.now() - 7 * 3600e3) / 864e5);
    var dia = Date.UTC(2026, 11, 28) / 864e5;
    var n = dia - hoy;
    var el = document.getElementById('faltan');
    if (n < 0) return;
    el.textContent = n === 0 ? '¡Es hoy!' : n === 1 ? 'Falta 1 día' : 'Faltan ' + n + ' días';
    el.hidden = false;
  })();

  /* Música: empieza con el toque que abre la invitación, nunca antes.
     Plan A: etiqueta <audio>. Plan B, si el visor la bloquea: Web Audio. */
  var piano = document.getElementById('piano');
  var sonido = document.getElementById('sonido');
  var quiere = false, planB = false, ctx = null, fuente = null, cargando = null;

  function datos() {
    if (!window.PIANO) return null;
    var t = atob(window.PIANO), u = new Uint8Array(t.length);
    for (var i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
    return u;
  }
  try { if (window.PIANO) piano.src = URL.createObjectURL(new Blob([datos()], { type: 'audio/mpeg' })); } catch (x) { planB = true; }

  function suena() { return planB ? !!fuente && ctx.state === 'running' : !piano.paused && !piano.error; }
  function pintar() {
    var s = suena();
    sonido.classList.toggle('suena', s);
    sonido.setAttribute('aria-label', s ? 'Pausar la música' : 'Escuchar la música');
  }
  function tocarB() {
    planB = true;
    if (!ctx) { pintar(); return; }
    ctx.resume();
    if (fuente) { pintar(); return; }
    if (!cargando) {
      cargando = (window.PIANO ? Promise.resolve(datos().buffer)
        : fetch(piano.getAttribute('src')).then(function (r) { return r.arrayBuffer(); }))
        .then(function (x) { return new Promise(function (si, no) { ctx.decodeAudioData(x, si, no); }); })
        .then(function (audio) {
          fuente = ctx.createBufferSource();
          fuente.buffer = audio; fuente.loop = true;
          fuente.connect(ctx.destination); fuente.start();
          if (!quiere) ctx.suspend();
          pintar();
        })
        .catch(function () { cargando = null; pintar(); });
    }
  }
  function tocar() {
    quiere = true;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!ctx && AC) { ctx = new AC(); ctx.onstatechange = pintar; }
    if (ctx) ctx.resume();            /* debe ocurrir dentro del toque */
    if (planB) { tocarB(); return; }
    var r = piano.play();
    if (r && r.catch) r.catch(function (e) {
      if (e && e.name === 'AbortError') return;
      if (e && e.name === 'NotAllowedError' && !(ctx && ctx.state === 'running')) { pintar(); return; }
      tocarB();
    });
  }
  function callar() { if (planB) { if (ctx) ctx.suspend(); } else piano.pause(); }
  piano.addEventListener('playing', pintar);
  piano.addEventListener('pause', pintar);
  sonido.addEventListener('click', function () {
    if (suena()) { quiere = false; callar(); } else tocar();
  });
  /* Se calla al salir (por ejemplo, a Maps o WhatsApp) y sigue al volver. */
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) callar(); else if (quiere) tocar();
  });

  /* Sorpresas: pétalos, brillos y mariposas. Solo se dibujan mientras hacen falta. */
  var lienzo = document.getElementById('petalos'), L = lienzo.getContext('2d');
  var piezas = [], antes = 0;
  var tonos = ['#FFFDF9', '#EBDDC6', '#DCCBAE', '#B7C8B6', '#8FAA93'];
  function azar(a, b) { return a + Math.random() * (b - a); }
  function cuadro(t) {
    var dt = Math.min(0.04, (t - antes) / 1000); antes = t;
    var w = innerWidth, h = innerHeight;
    L.clearRect(0, 0, w, h);
    piezas = piezas.filter(function (p) { return p.y < h + 40 && p.v > 0; });
    piezas.forEach(function (p) {
      p.e += dt;
      if (p.e < 0) return;
      p.vx *= 1 - 1.5 * dt; p.vy += ((p.oro ? 45 : 62) - p.vy) * 1.3 * dt;
      p.x += (p.vx + Math.sin(p.e * p.f + p.g) * 26) * dt; p.y += p.vy * dt; p.g2 += p.giro * dt;
      if (p.oro) p.v -= dt * 0.36;
      L.save(); L.translate(p.x, p.y); L.rotate(p.g2);
      L.globalAlpha = p.oro ? Math.max(0, p.v) * (0.55 + 0.45 * Math.sin(p.e * 9 + p.g)) : 0.95;
      if (p.oro) {
        L.fillStyle = '#C9AA66'; L.beginPath();
        for (var i = 0; i < 8; i++) { var r = i % 2 ? p.r * 0.22 : p.r, a = i * Math.PI / 4; L.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        L.fill();
      } else {
        L.scale(1, 0.35 + 0.65 * Math.abs(Math.sin(p.e * p.f * 0.8 + p.g)));
        L.fillStyle = p.c; L.strokeStyle = 'rgba(150,125,85,.35)'; L.lineWidth = 0.7;
        L.beginPath(); L.moveTo(0, p.r);
        L.bezierCurveTo(-p.r, p.r * 0.3, -p.r * 0.8, -p.r, 0, -p.r * 0.8);
        L.bezierCurveTo(p.r * 0.8, -p.r, p.r, p.r * 0.3, 0, p.r); L.fill(); L.stroke();
      }
      L.restore();
    });
    if (piezas.length) requestAnimationFrame(cuadro); else lienzo.style.display = 'none';
  }
  function pieza(x, y, vx, vy, oro, espera) {
    return { x: x, y: y, vx: vx, vy: vy, oro: oro, e: -espera, v: 1, r: oro ? azar(4, 9) : azar(6, 12), f: azar(1.4, 3), g: azar(0, 6), g2: azar(0, 6), giro: azar(-2, 2), c: tonos[Math.floor(azar(0, tonos.length))] };
  }
  function celebrar(x, y, lluvia) {
    if (calma) return;
    var vacio = !piezas.length, i, a, d = Math.min(2, devicePixelRatio || 1);
    if (vacio) { lienzo.width = innerWidth * d; lienzo.height = innerHeight * d; L.setTransform(d, 0, 0, d, 0, 0); lienzo.style.display = 'block'; }
    for (i = 0; i < 70; i++) { a = azar(-Math.PI, 0); var q = azar(120, 620); piezas.push(pieza(x, y, Math.cos(a) * q, Math.sin(a) * q, i % 5 < 2, azar(0, 0.15))); }
    for (i = 0; i < lluvia; i++) piezas.push(pieza(azar(0, innerWidth), -20, azar(-20, 20), azar(30, 80), i % 4 === 0, azar(0.3, 4)));
    if (vacio) { antes = performance.now(); requestAnimationFrame(cuadro); }
  }
  var molde = document.querySelector('.mariposa');
  function volar(x, y, n) {
    if (calma || !molde.animate) return;
    for (var i = 0; i < n; i++) (function (i) {
      var m = molde.cloneNode(true), s = azar(0.6, 1.15), lado = i % 2 ? 1 : -1;
      m.className = 'mariposa vuelo'; document.body.appendChild(m);
      var fx = x + lado * azar(60, innerWidth * 0.6), cx = x - lado * azar(20, innerWidth * 0.25);
      function k(px, py, r, e, o) { return { transform: 'translate(' + (px - 29) + 'px,' + (py - 23) + 'px) rotate(' + r + 'deg) scale(' + e + ')', opacity: o }; }
      m.animate([k(x, y, 0, 0.1, 0), k(x + lado * 30, y - innerHeight * 0.12, lado * 25, s, 1), k(cx, y - innerHeight * azar(0.3, 0.45), -lado * 30, s, 1), k((cx + fx) / 2, y - innerHeight * azar(0.5, 0.65), lado * 35, s, 1), k(fx, -90, lado * 20, s * 0.9, 1)],
        { duration: azar(4200, 6800), delay: i * 170, easing: 'ease-in-out', fill: 'both' }).onfinish = function () { m.remove(); };
    })(i);
  }
  function centro(el) { var r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }
  function posar() {
    document.querySelectorAll('.posada').forEach(function (m, i) {
      m.style.opacity = 1;
      if (calma || !m.animate) return;
      var t = getComputedStyle(m).transform, d = i ? -1 : 1;
      m.animate([{ transform: 'translate(' + (-d * innerWidth * 0.45) + 'px,' + (d * innerHeight * 0.4) + 'px) rotate(0deg) scale(.3)', opacity: 0 },
        { transform: 'translate(' + (-d * innerWidth * 0.1) + 'px,' + (d * innerHeight * 0.22) + 'px) rotate(' + d * 40 + 'deg)', opacity: 1, offset: 0.5 },
        { transform: 'translate(' + d * 18 + 'px,-26px) rotate(' + -d * 15 + 'deg)', opacity: 1, offset: 0.85 },
        { transform: t, opacity: 1 }], { duration: 3600, delay: 900 + i * 500, easing: 'ease-in-out', fill: 'backwards' });
    });
  }
  var sorpresa = document.getElementById('sorpresa');
  sorpresa.addEventListener('click', function () {
    var c = centro(sorpresa.querySelector('svg'));
    celebrar(c[0], c[1] - 20, sorpresa.classList.contains('flor-abierta') ? 0 : 50);
    if (sorpresa.classList.contains('flor-abierta')) return;
    sorpresa.classList.add('flor-abierta');
    document.getElementById('sorpresa-texto').textContent = '¡Nos vemos el 28 de diciembre!';
    setTimeout(function () { volar(c[0], c[1] - 20, 9); }, 450);
  });

  /* Apertura */
  contenido.inert = true;
  var abierta = false;
  function abrirInvitacion() {
    if (abierta) return;
    abierta = true;
    sonido.hidden = false;
    tocar();
    var c = centro(abrir.querySelector('.sello'));
    celebrar(c[0], c[1], 26);
    volar(c[0], c[1], 5);
    posar();
    raiz.classList.add('abierta');
    raiz.classList.remove('cerrada');
    contenido.inert = false;
    setTimeout(function () {
      raiz.classList.add('lista');
      portada.setAttribute('tabindex', '-1');
      portada.style.outline = 'none';
      portada.focus({ preventScroll: true });
    }, calma ? 60 : 2200);
  }
  portada.addEventListener('click', abrirInvitacion);

  /* Maps y WhatsApp: pestaña nueva si se puede; si no, en la misma;
     y si el visor bloquea ambas, se muestra el enlace para copiarlo. */
  var aviso = document.getElementById('aviso'), campo = document.getElementById('aviso-url');
  var copiar = document.getElementById('aviso-copiar'), origen = null;
  function cerrarAviso() { aviso.hidden = true; if (origen) origen.focus(); }
  document.querySelectorAll('a.boton').forEach(function (a) {
    a.addEventListener('click', function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      var w = null;
      try { w = window.open(a.href, '_blank'); } catch (x) { /* bloqueado */ }
      if (w) { try { w.opener = null; } catch (x) { /* otra página */ } return; }
      if (window.self === window.top) { window.location.href = a.href; return; }
      origen = a; campo.value = a.href; copiar.textContent = 'Copiar enlace';
      aviso.hidden = false; copiar.focus();
    });
  });
  copiar.addEventListener('click', function () {
    campo.focus(); campo.select(); campo.setSelectionRange(0, 9999);
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (x) { /* se copia a mano */ }
    copiar.textContent = ok ? 'Enlace copiado' : 'Mantén presionado el enlace para copiarlo';
  });
  document.getElementById('aviso-cerrar').addEventListener('click', cerrarAviso);
  aviso.addEventListener('click', function (e) { if (e.target === aviso) cerrarAviso(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !aviso.hidden) cerrarAviso(); });

  /* Aparición discreta de cada bloque */
  var suaves = document.querySelectorAll('.suave');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('ya'); io.unobserve(e.target); }
      });
    }, { threshold: 0.12 });
    suaves.forEach(function (s) { io.observe(s); });
  } else {
    suaves.forEach(function (s) { s.classList.add('ya'); });
  }

  /* El tallo del programa crece conforme se recorre */
  var linea = document.getElementById('linea');
  var brotes = [].slice.call(linea.querySelectorAll('[data-y]'));
  var avance = 0, pedido = false;
  function crecer() {
    pedido = false;
    var r = linea.getBoundingClientRect();
    var p = calma ? 1 : Math.min(1, Math.max(0, (innerHeight * 0.78 - r.top) / r.height));
    if (p <= avance) return;
    avance = p;
    linea.style.setProperty('--p', p.toFixed(4));
    brotes.forEach(function (b) { if (+b.dataset.y <= p) b.classList.add('ya'); });
    if (p === 1) removeEventListener('scroll', alMover);
  }
  function alMover() { if (!pedido) { pedido = true; requestAnimationFrame(crecer); } }
  addEventListener('scroll', alMover, { passive: true });
  addEventListener('resize', alMover);
  crecer();
})();
