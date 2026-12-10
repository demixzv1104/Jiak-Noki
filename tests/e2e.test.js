/* Prueba de punta a punta en Chromium (Playwright preinstalado). Ejecutar: node --no-warnings tests/e2e.test.js [carpeta_capturas] */
"use strict";
const { chromium } = require("playwright");
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const { openDb } = require("../server/db.js"), { createApp } = require("../server/app.js");
const SHOTS = process.argv[2] || null;
let n = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); n++; console.log("  ok  " + name); } catch (e) { failed++; console.log("FALLA " + name + "\n      " + String(e.message).split("\n").slice(0, 4).join("\n      ")); } };

(async () => {
  const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "jn-e2e-")), "e2e.db");
  let db = openDb(dbFile), server = createApp(db, { secureCookies: false });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  let base = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const problems = [];
  // Única excepción: el entorno de pruebas no tiene internet y las fuentes de Google fallan con ERR_TUNNEL_CONNECTION_FAILED.
  page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/fonts\.(googleapis|gstatic)|ERR_TUNNEL_CONNECTION_FAILED/.test(m.text())) problems.push(m.type() + ": " + m.text()); });
  page.on("pageerror", (e) => problems.push("pageerror: " + e.message));
  page.on("requestfailed", (r) => { if (!/fonts\.(googleapis|gstatic)/.test(r.url())) problems.push("requestfailed: " + r.url()); });
  const shot = async (name, p) => { if (SHOTS) await (p || page).screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: true }); };
  const waitIdle = () => page.waitForFunction(() => !document.querySelector('.state[role="status"]'), null, { timeout: 8000 });

  console.log("Acceso");
  await test("sin sesión se muestra el inicio de sesión; registro con avatar", async () => {
    await page.goto(base + "/#/inicio"); await page.waitForSelector("#auth-form");
    await page.click('a[href="#/acceso/registro"]'); await page.waitForSelector("#f-name");
    await page.fill("#f-name", "Tuzaki"); await page.fill("#f-email", "tuzaki@example.com"); await page.fill("#f-pw", "corta");
    await page.click('[data-av="sol"]'); await page.click('button[type="submit"]');
    await page.waitForSelector(".form-error"); assert.match(await page.textContent(".form-error"), /10 y 128/);
    await page.fill("#f-pw", "contraseña-segura-1"); await page.click('button[type="submit"]');
    await page.waitForSelector(".hud"); await waitIdle();
    assert.strictEqual(await page.textContent(".greet h1"), "Jaisiuwa");
    await shot("01-inicio-escritorio");
  });

  console.log("Navegación y HUD");
  await test("todas las secciones del menú abren su vista", async () => {
    for (const [k, h] of [["perfil", "Perfil"], ["juegos", "Juegos"], ["clasificacion", "Clasificación"], ["conocimiento", "Conocimiento"], ["ajustes", "Ajustes"], ["informacion", "Información"], ["inicio", "Jaisiuwa"]]) {
      await page.click('.nav a[data-k="' + k + '"]'); await page.waitForFunction((t) => document.querySelector("#view h1") && document.querySelector("#view h1").textContent === t, h);
      assert.strictEqual(await page.getAttribute('.nav a[data-k="' + k + '"]', "aria-current"), "page");
    }
  });
  await test("HUD: Comenzar, Ver más, juegos destacados, notificaciones y ver clasificación funcionan", async () => {
    await page.click('.hero a.btn'); await page.waitForFunction(() => location.hash === "#/aprender"); await page.goBack(); await page.waitForSelector(".hud");
    await page.click('[data-act="notif"]'); assert.strictEqual(await page.isVisible("#notif-pop"), true);
    await page.keyboard.press("Escape"); assert.strictEqual(await page.isVisible("#notif-pop"), false);
    await page.click('.game-tile[href="#/juegos/memorama"]'); await page.waitForSelector('[data-act="g-start"]'); await page.goBack(); await page.waitForSelector(".hud"); await waitIdle();
    await page.click('a[href="#/clasificacion"]'); await page.waitForSelector("#board-body .rows"); await page.goBack();
  });
  await test("no hay botones ni enlaces sin función (todo botón tiene acción, envía un formulario o es una opción)", async () => {
    for (const hash of ["#/inicio", "#/aprender", "#/aprender/u1-alfabeto", "#/aprender/progreso", "#/diccionario", "#/diccionario/palabra/venado", "#/diccionario/estudiar", "#/diccionario/tarjetas", "#/diccionario/mis-palabras", "#/perfil", "#/juegos", "#/clasificacion", "#/conocimiento", "#/ajustes", "#/informacion", "#/juegos/vocabulario"]) {
      await page.goto(base + "/" + hash); await page.waitForSelector("#view h1"); await waitIdle();
      const dead = await page.$$eval("#app button, #app a", (els) => els.filter((e) => e.tagName === "A" ? !e.getAttribute("href") || e.getAttribute("href") === "#"
        : !(e.dataset.act || e.dataset.opt || e.dataset.card || e.dataset.board || e.dataset.set || e.dataset.av || e.type === "submit")).map((e) => e.outerHTML.slice(0, 80)));
      assert.deepStrictEqual(dead, [], hash);
    }
  });

  console.log("Modalidades (completas, con registro en el servidor)");
  async function startGame(mod) {
    await page.goto(base + "/#/juegos/" + mod); await page.waitForSelector('[data-act="g-rules"]');
    await page.click('[data-act="g-rules"]'); await page.waitForSelector("ol.steps"); await page.click('[data-act="g-start"]');
  }
  async function playChoice(mod) {
    await startGame(mod);
    for (let i = 0; i < 8; i++) {
      await page.waitForSelector(".opt");
      if (mod === "auditivo") { await page.click('[data-act="a-play"]'); await page.waitForSelector('[data-act="a-play"]:has-text("Repetir")'); await page.click('[data-act="a-tr"]'); await page.waitForSelector(".transcript"); }
      if (i === 1) await page.keyboard.press("2"); else await page.click(".opt >> nth=0");
      await page.waitForSelector('[data-act="g-next"]'); const label = await page.textContent('[data-act="g-next"]');
      if (i === 0) await shot("02-" + mod + "-retroalimentacion");
      await page.click('[data-act="g-next"]'); if (/resultados/i.test(label)) break;
    }
    await page.waitForSelector(".big-score"); await shot("03-" + mod + "-resultados");
    const txt = await page.textContent(".game .panel"); assert.match(txt, /Rating/); assert.match(txt, /XP ganada/);
  }
  for (const mod of ["vocabulario", "auditivo", "expresiones"]) await test(mod + ": introducción → instrucciones → ronda → resultados", () => playChoice(mod));
  await test("escritura: valida, da pista y llega a resultados", async () => {
    await startGame("escritura"); await page.waitForSelector("#w-in");
    await page.click('#w-form button[type="submit"]'); await page.waitForSelector(".form-error");
    for (let i = 0; i < 6; i++) {
      await page.fill("#w-in", i === 0 ? "agua" : "respuesta"); await page.click('#w-form button[type="submit"]'); await page.waitForSelector('[data-act="g-next"]');
      if (i === 1) { assert.match(await page.textContent(".fb"), /Respuesta esperada/); await shot("02-escritura-retroalimentacion"); }
      await page.click('[data-act="g-next"]');
    }
    await page.waitForSelector(".big-score"); await shot("03-escritura-resultados");
  });
  await test("memorama: voltear tarjetas, contar intentos y ver resultados", async () => {
    await startGame("memorama"); await page.waitForSelector(".cards");
    const rid = await page.evaluate(() => null);
    const roundId = db.prepare("SELECT id FROM rounds WHERE modality_id='memorama' AND status='in_progress'").get().id;
    const pos = {}; db.prepare("SELECT position, correct_content_id k FROM round_challenges WHERE round_id=?").all(roundId).forEach((r) => (pos[r.k] = (pos[r.k] || []).concat(r.position)));
    const groups = Object.values(pos);
    await page.click('[data-card="' + groups[0][0] + '"]'); await page.waitForSelector('[data-card="' + groups[0][0] + '"].open');
    await page.click('[data-card="' + groups[1][0] + '"]'); await page.waitForSelector(".card.miss"); await shot("02-memorama-error");
    await page.waitForFunction(() => !document.querySelector(".card.miss"), null, { timeout: 4000 });
    for (const [a, b] of groups) { await page.click('[data-card="' + a + '"]'); await page.waitForSelector('[data-card="' + a + '"].open'); await page.click('[data-card="' + b + '"]'); await page.waitForSelector('[data-card="' + b + '"].matched'); }
    assert.match(await page.textContent(".meta"), /Intentos: 7 de 18/);
    await page.click('[data-act="g-finish"]'); await page.waitForSelector(".big-score"); assert.match(await page.textContent(".game .panel"), /Intentos usados: 7 de 18/); await shot("03-memorama-resultados");
    assert.ok(rid === null);
  });
  await test("cada modalidad quedó con su propio rating y la XP subió de nivel", async () => {
    const r = db.prepare("SELECT modality_id m, rounds FROM ratings ORDER BY 1").all(); assert.deepStrictEqual(r.map((x) => x.m), ["auditivo", "escritura", "expresiones", "memorama", "vocabulario"]);
    assert.ok(r.every((x) => x.rounds === 1));
    await page.goto(base + "/#/perfil"); await page.waitForSelector("#pf-hist table"); assert.match(await page.textContent(".userbar, .tiles") || "", /./);
    const lvl = db.prepare("SELECT level, total_xp FROM xp_accounts").get(); assert.ok(lvl.level >= 2, "nivel " + lvl.level); await shot("04-perfil");
  });
  await test("ronda a medias: se puede reanudar; abandonar no cambia rating ni XP", async () => {
    const before = JSON.stringify(db.prepare("SELECT * FROM ratings").all()) + JSON.stringify(db.prepare("SELECT total_xp FROM xp_accounts").all());
    await startGame("vocabulario"); await page.waitForSelector(".opt"); await page.click(".opt >> nth=0"); await page.waitForSelector('[data-act="g-next"]');
    await page.reload(); await page.waitForSelector('[data-act="g-resume"]'); await page.click('[data-act="g-resume"]');
    await page.waitForSelector(".meta"); assert.match(await page.textContent(".meta"), /Pregunta 2 de 8/);
    await page.reload(); await page.waitForSelector('[data-act="g-resume"]'); await page.click('[data-act="g-start"]'); await page.waitForSelector(".opt");
    assert.strictEqual(JSON.stringify(db.prepare("SELECT * FROM ratings").all()) + JSON.stringify(db.prepare("SELECT total_xp FROM xp_accounts").all()), before);
  });

  console.log("Aprender Jiak Noki");
  await test("curso: unidades visibles, solo la 1 desbloqueada; lección pendiente explica el motivo", async () => {
    await page.goto(base + "/#/aprender"); await page.waitForSelector(".units");
    assert.strictEqual((await page.$$(".unit.locked")).length, 4);
    assert.match(await page.textContent(".learn-head"), /Avance del curso/);
    await page.click('a.lesson[href="#/aprender/u1-que-es"]'); await page.waitForSelector(".stepper");
    await shot("08-leccion-presentacion");
  });
  await test("lecciones de lectura: explicación con fuentes, ejemplos documentados y «Marcar como leída»; se desbloquea la unidad 2", async () => {
    for (const id of ["u1-que-es", "u1-alfabeto", "u1-vocales-consonantes", "u1-escritura"]) {
      await page.goto(base + "/#/aprender/" + id); await page.waitForSelector(".stepper");
      await page.click('[data-act="l-step"][data-step="1"]'); await page.waitForSelector(".refs");
      assert.match(await page.textContent(".refs"), /INALI|Universidad de Sonora|Diccionario/);
      await page.click('[data-act="l-step"][data-step="2"]'); await page.waitForSelector('[data-act="l-study"]');
      if (id === "u1-alfabeto") await shot("09-leccion-ejemplos");
      await page.click('[data-act="l-study"]'); await page.waitForSelector(".banner");
    }
    await page.goto(base + "/#/aprender"); await page.waitForSelector(".units");
    assert.strictEqual((await page.$$(".unit.locked")).length, 3);
    await shot("10-curso");
  });
  await test("lección de vocabulario: tarjetas con fuente, estado y «pronunciación pendiente»; práctica con tarjetas; evaluación aprobada la completa", async () => {
    await page.goto(base + "/#/aprender/u2-colores"); await page.waitForSelector(".stepper");
    await page.click('[data-act="l-step"][data-step="1"]'); await page.click('[data-act="l-step"][data-step="2"]'); await page.waitForSelector(".wcard");
    const cards = await page.$$eval(".wcard", (els) => els.map((e) => e.textContent));
    assert.ok(cards.length === 6 && cards.every((t) => /Fuente:/.test(t) && /Pronunciación pendiente/.test(t) && /Documentado/.test(t)));
    await shot("11-palabras-nuevas");
    await page.click('[data-act="l-study"]'); await page.waitForSelector(".flash");
    await page.click('[data-act="l-flip"]'); await page.waitForSelector(".flash .wmean"); await page.click('[data-act="l-next-card"]');
    await shot("12-practica-tarjetas");
    await page.click('[data-act="l-step"][data-step="4"]'); await page.click('a[href="#/juegos/vocabulario/u2-colores"]');
    await page.waitForSelector('[data-act="g-start"]'); assert.match(await page.textContent("#view h1"), /Evaluación: Colores/);
    await page.click('[data-act="g-start"]'); await page.waitForSelector(".opt");
    const rid = db.prepare("SELECT id FROM rounds WHERE lesson_id='u2-colores' AND status='in_progress'").get().id;
    const keys = db.prepare("SELECT correct_content_id k FROM round_challenges WHERE round_id=? ORDER BY position").all(rid).map((r) => r.k);
    for (let i = 0; i < keys.length; i++) {
      await page.waitForSelector('.opt:not([disabled])'); await page.click('[data-opt="' + (i === 0 ? (await page.$$eval(".opt", (els, k) => els.map((e) => e.dataset.opt).find((x) => x !== String(k)), keys[0])) : keys[i]) + '"]');
      await page.waitForSelector(".explain"); if (i === 0) { assert.match(await page.textContent(".explain"), /Fuente:/); await shot("13-explicacion-respuesta"); }
      await page.click('[data-act="g-next"]');
    }
    await page.waitForSelector(".big-score"); const txt = await page.textContent(".game .panel");
    assert.match(txt, /Lección completada/); assert.match(txt, /Para repasar/);
    await shot("14-resultado-leccion");
    assert.ok(db.prepare("SELECT completed_at FROM lesson_progress WHERE lesson_id='u2-colores'").get().completed_at);
  });
  await test("repaso, diccionario y progreso: la palabra fallada aparece; búsqueda funciona; errores frecuentes listados", async () => {
    await page.goto(base + "/#/aprender"); await page.waitForSelector('a[href="#/juegos/vocabulario/repaso"]');
    await page.click('a[href="#/juegos/vocabulario/repaso"]'); await page.waitForSelector('[data-act="g-start"]'); await page.click('[data-act="g-start"]'); await page.waitForSelector(".opt");
    await page.goto(base + "/#/aprender/diccionario"); await page.waitForFunction(() => location.hash === "#/diccionario/mis-palabras"); await page.waitForSelector("#dz .dcard");
    assert.match(await page.textContent("#dz"), /toloko/, "las palabras estudiadas en la lección aparecen en Mis palabras");
    await page.goto(base + "/#/aprender/progreso"); await page.waitForSelector("#lp .tiles");
    assert.match(await page.textContent("#lp"), /Errores frecuentes/); assert.match(await page.textContent("#lp"), /Completaste/);
    await shot("16-progreso-aprendizaje");
  });
  await test("escritura real: botón para insertar saltillo y pista de vocal larga", async () => {
    await page.goto(base + "/#/juegos/escritura"); await page.waitForSelector('[data-act="g-start"]'); await page.click('[data-act="g-start"]'); await page.waitForSelector("#w-in");
    assert.match(await page.textContent(".q-label"), /Escribe en Jiak noki/);
    await page.click('[data-act="ins-glottal"]'); assert.strictEqual(await page.inputValue("#w-in"), "'");
    const rid = db.prepare("SELECT id FROM rounds WHERE modality_id='escritura' AND status='in_progress'").get().id;
    const w = db.prepare("SELECT i.label FROM round_challenges c JOIN content_items i ON i.id=c.content_id WHERE c.round_id=? AND c.position=0").get(rid).label;
    await page.fill("#w-in", w.toUpperCase()); await page.click('#w-form button[type="submit"]'); await page.waitForSelector(".fb.ok");
    await shot("17-escritura-real");
  });
  await test("revisión: oculta a aprendices; un revisor puede cambiar el estado con nota", async () => {
    await page.goto(base + "/#/revision"); await page.waitForSelector("#view h1"); assert.match(await page.textContent("#view"), /solo para revisores/);
    assert.strictEqual(await page.$('.nav a[data-k="revision"]'), null);
    db.prepare("UPDATE users SET role='reviewer' WHERE email='tuzaki@example.com'").run();
    await page.goto(base + "/#/inicio"); await page.reload(); await page.waitForSelector('.nav a[data-k="revision"]');
    await page.click('.nav a[data-k="revision"]'); await page.waitForSelector(".rv-item");
    assert.strictEqual((await page.$$(".rv-item")).length, 4);
    await page.click('[data-act="rv-save"]'); await page.waitForSelector(".rv-item .form-error");
    const key = await page.getAttribute('[data-act="rv-save"]', "data-key");
    await page.fill("#rn-" + key, "Revisado en prueba automática"); await page.selectOption("#rs-" + key, "pendiente_hablante"); await page.click('[data-act="rv-save"][data-key="' + key + '"]');
    await page.waitForSelector(".rv-item .form-ok"); await shot("18-revision");
    assert.strictEqual(db.prepare("SELECT COUNT(*) n FROM lexicon_reviews").get().n, 1);
    db.prepare("UPDATE users SET role='learner' WHERE email='tuzaki@example.com'").run();
  });

  console.log("Diccionario");
  await test("explorar: categorías, buscador en Jiak noki y en español, tarjetas con estado personal y favorito", async () => {
    await page.click('.nav a[data-k="diccionario"]'); await page.waitForSelector(".dcard");
    const total = (await page.$$(".dcard")).length; assert.ok(total >= 80);
    await page.click('[data-act="d-cat"][data-cat="animales"]'); await page.waitForFunction((t) => document.querySelectorAll(".dcard").length < t, total);
    assert.match(await page.textContent("#dz h2"), /Animales/);
    await page.click('[data-act="d-cat"][data-cat="todas"]');
    await page.fill("#d-q", "venado"); await page.waitForFunction(() => document.querySelectorAll(".dcard").length === 1); assert.match(await page.textContent(".dcard"), /maaso/);
    await page.fill("#d-q", "chuu’u"); await page.waitForFunction(() => document.querySelectorAll(".dcard").length === 1); assert.match(await page.textContent(".dcard"), /perro/);
    await page.fill("#d-q", ""); await page.waitForFunction((t) => document.querySelectorAll(".dcard").length === t, total);
    await shot("19-diccionario-explorar");
    const fav = '[data-act="d-fav"][data-key="sol"]';
    await page.click(fav); await page.waitForSelector(fav + '[aria-pressed="true"]');
  });
  await test("ficha: escritura, significado, fuente, validación y progreso personal por separado; marcar aprendida y favorita", async () => {
    await page.click('.dlink[href="#/diccionario/palabra/venado"]'); await page.waitForSelector(".ficha");
    const t = await page.textContent(".ficha");
    for (const re of [/maaso/, /venado/, /Validación lingüística/, /Documentado/, /Fuente de referencia/, /INALI/, /Tu progreso/, /Sin ejemplo validado/, /Pronunciación pendiente/]) assert.match(t, re);
    await page.click('[data-act="d-learned"]'); await page.waitForSelector(".form-ok"); assert.match(await page.textContent(".ficha"), /Aprendida \(marcada por ti\)/);
    assert.match(await page.textContent(".ficha"), /Documentado/, "la validación no cambia");
    await shot("20-ficha");
    await page.goto(base + "/#/diccionario/palabra/padre"); await page.waitForSelector(".ficha");
    assert.strictEqual(await page.$('[data-act="d-learned"]'), null, "una palabra no aprobada no se marca como aprendida"); assert.match(await page.textContent(".ficha"), /En revisión|Pendiente de validación/);
  });
  await test("estudiar: una por una, revelar, autoevaluar (3 opciones), avanzar y retroceder", async () => {
    await page.goto(base + "/#/diccionario/estudiar"); await page.waitForSelector('[data-act="d-reveal"]');
    await page.selectOption("#st-set", "category:colores"); await page.waitForFunction(() => /de 6/.test((document.querySelector(".flashcard .meta") || {}).textContent));
    const w1 = await page.textContent(".flashcard .wword");
    await page.click('[data-act="d-reveal"]'); await page.waitForSelector(".reveal");
    assert.deepStrictEqual(await page.$$eval('[data-act="d-grade"]', (b) => b.map((x) => x.textContent)), ["Ya la conozco", "Necesito practicarla", "Todavía no la recuerdo"]);
    await shot("21-estudiar");
    await page.click('[data-act="d-grade"][data-grade="hard"]'); await page.waitForFunction((w) => (document.querySelector(".flashcard .wword") || {}).textContent !== w, w1);
    await page.click('[data-act="d-move"][data-dir="-1"]'); await page.waitForFunction((w) => (document.querySelector(".flashcard .wword") || {}).textContent === w, w1);
    await page.click('[data-act="d-move"][data-dir="1"]');
    assert.ok(db.prepare("SELECT reviews FROM word_progress w JOIN content_items c ON c.id=w.content_id WHERE c.label=?").get(w1).reviews >= 1);
  });
  await test("tarjetas: mostrar significado, 4 calificaciones, las no recordadas vuelven al final y resumen de sesión", async () => {
    await page.goto(base + "/#/diccionario/tarjetas"); await page.waitForSelector("#st-set");
    await page.selectOption("#st-set", "category:numeros"); await page.waitForFunction(() => /de 3/.test((document.querySelector(".flashcard .meta") || {}).textContent));
    const first = await page.textContent(".flashcard .wword");
    await page.click('[data-act="d-reveal"]'); assert.strictEqual((await page.$$('[data-act="d-grade"]')).length, 4);
    await shot("22-tarjeta");
    await page.click('[data-act="d-grade"][data-grade="again"]'); await page.waitForFunction(() => /de 4/.test((document.querySelector(".flashcard .meta") || {}).textContent));
    for (let i = 0; i < 3; i++) { await page.click('[data-act="d-reveal"]'); await page.click('[data-act="d-grade"][data-grade="good"]'); if (i < 2) await page.waitForSelector('[data-act="d-reveal"]'); }
    await page.waitForSelector('[data-act="d-again"]'); assert.match(await page.textContent("#dz"), /Sesión terminada/);
    assert.ok(first);
    await shot("23-fin-sesion");
  });
  await test("mis palabras: filtros estudiadas, aprendidas, pendientes, favoritas y repaso; la favorita aparece", async () => {
    await page.goto(base + "/#/diccionario/mis-palabras"); await page.waitForSelector('[data-act="d-mine"]');
    for (const f of ["aprendidas", "pendientes", "repaso", "favoritas"]) { await page.click('[data-act="d-mine"][data-f="' + f + '"]'); await page.waitForSelector('[data-act="d-mine"][data-f="' + f + '"][aria-pressed="true"]'); }
    assert.match(await page.textContent("#dz"), /taa'a/);
    await shot("24-mis-palabras");
  });
  await test("del juego a la ficha: tras responder aparece «Ver ficha en el diccionario» y abre la palabra", async () => {
    await page.goto(base + "/#/juegos/vocabulario"); await page.waitForSelector('[data-act="g-start"]'); await page.click('[data-act="g-start"]'); await page.waitForSelector(".opt");
    await page.click(".opt >> nth=0"); await page.waitForSelector('.explain a[href^="#/diccionario/palabra/"]');
    await page.click('.explain a[href^="#/diccionario/palabra/"]'); await page.waitForSelector(".ficha");
  });
  await test("perfil: progreso del diccionario separado de la validación", async () => {
    await page.goto(base + "/#/perfil"); await page.waitForSelector("#pf-learn h3");
    const t = await page.textContent("#pf-learn"); assert.match(t, /Diccionario/); assert.match(t, /Favoritas/); assert.match(t, /no significa que la palabra esté validada/);
  });

  console.log("Clasificación, perfil y ajustes");
  await test("clasificación: selector de modalidad, filas demo marcadas, posición propia, estadísticas y evolución", async () => {
    await page.goto(base + "/#/clasificacion/memorama"); await page.waitForSelector("#board-body .rows");
    assert.strictEqual(await page.getAttribute('[data-board="memorama"]', "aria-selected"), "true");
    assert.ok((await page.$$(".row.demo")).length >= 1); assert.ok(await page.$(".row.me"));
    assert.match(await page.textContent("#board-body"), /Victorias/); assert.match(await page.textContent("#board-body"), /Historial de temporadas/);
    await page.click('[data-board="vocabulario"]'); await page.waitForFunction(() => location.hash === "#/clasificacion/vocabulario"); await page.waitForSelector("#board-body .rows");
    await shot("05-clasificacion");
  });
  await test("perfil: cambiar nombre y avatar se guarda; nombre inválido muestra error", async () => {
    await page.goto(base + "/#/perfil"); await page.waitForSelector("#pf");
    await page.fill("#pf-name", "<b>"); await page.click('#pf button[type="submit"]'); await page.waitForSelector("#pf-err .form-error");
    await page.fill("#pf-name", "Tuzaki Dos"); await page.click('#pf [data-av="luna"]'); await page.click('#pf button[type="submit"]'); await page.waitForSelector(".form-ok");
    assert.strictEqual(db.prepare("SELECT display_name d, avatar_key a FROM profiles").get().a, "luna");
  });
  await test("ajustes: tema oscuro y texto grande se aplican y se recuerdan", async () => {
    await page.goto(base + "/#/ajustes"); await page.waitForSelector('[data-set="theme"]');
    await page.click('[data-set="theme"][data-v="dark"]'); await page.click('[data-set="text"][data-v="large"]');
    assert.strictEqual(await page.getAttribute("html", "data-theme"), "dark"); await page.reload(); await page.waitForSelector("#view h1");
    assert.strictEqual(await page.getAttribute("html", "data-text"), "large");
    await page.goto(base + "/#/inicio"); await page.waitForSelector(".hud"); await waitIdle(); await shot("06-inicio-oscuro");
    await page.goto(base + "/#/ajustes"); await page.click('[data-set="theme"][data-v="system"]'); await page.click('[data-set="text"][data-v="normal"]');
  });

  console.log("Persistencia");
  await test("cerrar sesión, reiniciar el servidor e iniciar sesión conserva el progreso", async () => {
    const before = JSON.stringify(db.prepare("SELECT modality_id, rating, rounds FROM ratings ORDER BY 1").all()) + db.prepare("SELECT total_xp FROM xp_accounts").get().total_xp;
    await page.goto(base + "/#/ajustes"); await page.click('[data-act="logout"]'); await page.waitForSelector("#auth-form");
    server.closeAllConnections(); await new Promise((r) => server.close(r)); db.close();
    db = openDb(dbFile); server = createApp(db, { secureCookies: false }); await new Promise((r) => server.listen(0, "127.0.0.1", r)); base = "http://127.0.0.1:" + server.address().port;
    await page.goto(base + "/#/inicio"); await page.waitForSelector("#auth-form");
    await page.fill("#f-email", "tuzaki@example.com"); await page.fill("#f-pw", "contraseña-segura-1"); await page.click('button[type="submit"]'); await page.waitForSelector(".hud");
    const after = JSON.stringify(db.prepare("SELECT modality_id, rating, rounds FROM ratings ORDER BY 1").all()) + db.prepare("SELECT total_xp FROM xp_accounts").get().total_xp;
    assert.strictEqual(after, before); assert.match(await page.textContent(".xp"), new RegExp(db.prepare("SELECT total_xp FROM xp_accounts").get().total_xp.toLocaleString("es-MX")));
  });

  console.log("Responsividad y accesibilidad");
  for (const [name, vp] of [["movil", { width: 390, height: 844 }], ["tableta", { width: 820, height: 1180 }]]) {
    await test(name + ": sin desplazamiento horizontal en las vistas principales", async () => {
      await page.setViewportSize(vp);
      for (const hash of ["#/inicio", "#/aprender", "#/diccionario", "#/diccionario/palabra/venado", "#/diccionario/tarjetas", "#/aprender/u2-colores", "#/juegos", "#/clasificacion", "#/perfil", "#/juegos/memorama", "#/ajustes"]) {
        await page.goto(base + "/" + hash); await page.waitForSelector("#view h1"); await waitIdle();
        if (hash === "#/juegos/memorama") { await page.click('[data-act="g-start"]'); await page.waitForSelector(".cards"); }
        if (hash === "#/aprender/u2-colores") { await page.click('[data-act="l-step"][data-step="1"]'); await page.click('[data-act="l-step"][data-step="2"]'); await page.waitForSelector(".wcard"); }
        const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); assert.ok(over <= 1, hash + " desborda " + over + "px");
        const small = await page.$$eval("#app button:not(.card), #app a.btn, .nav a", (els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && r.height < 38; }).map((e) => e.textContent.trim().slice(0, 20)));
        assert.deepStrictEqual(small, [], hash + " objetivos táctiles < 38px");
        if (["#/inicio", "#/aprender", "#/diccionario", "#/diccionario/palabra/venado", "#/juegos/memorama", "#/clasificacion"].includes(hash)) await shot("07-" + name + "-" + hash.replace(/[#/]/g, "_"));
      }
    });
  }
  await test("teclado: se puede responder el quiz y navegar con Tab", async () => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await startGame("expresiones"); await page.waitForSelector(".opt"); await page.keyboard.press("1"); await page.waitForSelector('[data-act="g-next"]');
    const focused = await page.evaluate(() => document.activeElement && document.activeElement.dataset.act); assert.strictEqual(focused, "g-next");
    await page.keyboard.press("Enter"); await page.waitForSelector(".opt:not([disabled])");
  });
  console.log("App instalable");
  await test("service worker activo, manifiesto enlazado y sección de instalación en Ajustes", async () => {
    await page.goto(base + "/#/ajustes"); await page.waitForSelector("#view h1");
    const swOk = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; }); assert.ok(swOk);
    assert.strictEqual(await page.getAttribute('link[rel="manifest"]', "href"), "/manifest.webmanifest");
    assert.match(await page.textContent("#view"), /Instalar como app/);
  });
  await test("sin conexión: la app abre desde caché y avisa que no hay conexión (sin pantalla en blanco)", async () => {
    await page.reload(); await page.waitForSelector("#view h1");
    assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller), "la página debe estar controlada por el service worker");
    await ctx.setOffline(true);
    const before = problems.length;
    await page.reload(); await page.waitForSelector(".state.error, #view h1", { timeout: 8000 });
    assert.match(await page.textContent("#app"), /conexión/i);
    await ctx.setOffline(false);
    problems.splice(before);   // los fallos de red provocados a propósito no cuentan como errores
    await page.reload(); await page.waitForSelector("#view h1");
  });
  await test("sin errores en consola (incluye violaciones de CSP)", async () => { assert.deepStrictEqual(problems, [], problems.join("\n")); });

  await browser.close(); server.closeAllConnections(); server.close(); db.close();
  console.log("\n" + n + " pruebas correctas, " + failed + " fallidas");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
