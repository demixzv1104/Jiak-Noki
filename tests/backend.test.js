/* Ejecutar: node --no-warnings tests/backend.test.js  (usa node:sqlite y fetch; sin dependencias externas) */
"use strict";
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const { openDb } = require("../server/db.js"), { createApp } = require("../server/app.js");
const ratingStore = require("../server/ratingStore.js"), xpStore = require("../server/xpStore.js");

let n = 0, failed = 0;
const test = async (name, fn) => { try { await fn(); n++; console.log("  ok  " + name); } catch (e) { failed++; console.log("FALLA " + name + "\n      " + (e.message + "\n" + (e.stack || "").split("\n").find((l) => l.includes("backend.test"))).replace(/\n+/g, "\n      ")); } };

async function env(o = {}) {
  const db = openDb(o.file || ":memory:"); let t = new Date(o.start || "2026-12-10T10:00:00Z");
  const clock = { now: () => new Date(t), set: (d) => { t = new Date(d); }, add: (ms) => { t = new Date(t.getTime() + ms); } };
  const server = createApp(db, { secureCookies: false, allowedOrigins: ["http://app.test"], now: clock.now, sessionTtlMs: 90 * 864e5 });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { db, server, clock, base: "http://127.0.0.1:" + server.address().port,
    close: async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); db.close(); } };
}
class Client {
  constructor(base) { this.base = base; this.cookie = ""; }
  async req(method, p, body, o = {}) {
    const h = Object.assign({}, o.headers); if (this.cookie) h.cookie = this.cookie;
    let b; if (body !== undefined) { if (o.raw !== undefined) b = o.raw; else { h["content-type"] = h["content-type"] || "application/json"; b = JSON.stringify(body); } }
    const r = await fetch(this.base + p, { method, headers: h, body: b });
    const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    if (sc.length) { const c = sc[0].split(";")[0]; this.cookie = c.endsWith("=") ? "" : c; }
    let json = null; try { json = await r.json(); } catch (_) {}
    return { status: r.status, body: json, headers: r.headers, setCookie: sc[0] };
  }
  get(p) { return this.req("GET", p); } post(p, b) { return this.req("POST", p, b); } patch(p, b) { return this.req("PATCH", p, b); }
}
const PW = "contraseña-segura-1";
async function reg(e, i, name) {
  const c = new Client(e.base);
  const r = await c.post("/api/auth/register", { email: "user" + i + "@example.com", password: PW, displayName: name || "Jugador " + String.fromCharCode(64 + i) });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body)); return c;
}
const uidOf = (e, i) => e.db.prepare("SELECT id FROM users WHERE email=?").get("user" + i + "@example.com").id;
// Juega una ronda completa: 'nCorrect' aciertos (usa la clave correcta guardada SOLO en la BD del servidor).
async function play(e, c, nCorrect, complete = true) {
  const s = await c.post("/api/rounds", { modality: "vocabulario" }); assert.strictEqual(s.status, 201, JSON.stringify(s.body));
  const keys = e.db.prepare("SELECT position, correct_content_id k FROM round_challenges WHERE round_id=? ORDER BY position").all(s.body.roundId);
  for (const ch of s.body.challenges) {
    const k = keys[ch.position].k, pick = ch.position < nCorrect ? k : ch.options.find((o) => o.id !== k).id;
    const a = await c.post("/api/rounds/" + s.body.roundId + "/answer", { position: ch.position, optionId: pick }); assert.strictEqual(a.status, 200, JSON.stringify(a.body));
  }
  if (!complete) return { round: s.body };
  const r = await c.post("/api/rounds/" + s.body.roundId + "/complete"); assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  return { round: s.body, result: r.body };
}
const snap = (db, tables) => JSON.stringify(tables.map((t) => db.prepare("SELECT * FROM " + t + " ORDER BY 1,2").all()));
const throwsDb = (fn, re) => assert.throws(fn, re);

(async () => {
  let e = await env();
  console.log("Cuentas y sesiones");
  const A = await reg(e, 1), B = await reg(e, 2);
  await test("registro correcto: cookie HttpOnly + SameSite=Strict y perfil devuelto", async () => {
    const c = new Client(e.base), r = await c.post("/api/auth/register", { email: "nuevo@example.com", password: PW, displayName: "Nuevo Jugador", avatarKey: "sol" });
    assert.strictEqual(r.status, 201); assert.match(r.setCookie, /HttpOnly/); assert.match(r.setCookie, /SameSite=Strict/);
    assert.strictEqual(r.body.profile.avatarKey, "sol"); assert.strictEqual(r.body.xp.level, 1);
  });
  await test("la contraseña se guarda con scrypt y sal, nunca en claro; el token no se guarda en claro", async () => {
    const u = e.db.prepare("SELECT password_hash FROM users WHERE id=?").get(uidOf(e, 1));
    assert.ok(u.password_hash.startsWith("scrypt$")); assert.ok(!u.password_hash.includes(PW));
    const tok = A.cookie.split("=")[1], row = e.db.prepare("SELECT token_hash FROM sessions WHERE user_id=?").get(uidOf(e, 1));
    assert.notStrictEqual(row.token_hash, tok); assert.strictEqual(row.token_hash, crypto.createHash("sha256").update(tok).digest("hex"));
  });
  await test("registro inválido: correo repetido 409, contraseña corta 400, correo malo 400, campos extra 400", async () => {
    const c = new Client(e.base), ok = { email: "otro@example.com", password: PW, displayName: "Otro Jugador" };
    assert.strictEqual((await c.post("/api/auth/register", { ...ok, email: "USER1@example.com", displayName: "Zeta Uno" })).status, 409);
    assert.strictEqual((await c.post("/api/auth/register", { ...ok, password: "corta" })).status, 400);
    assert.strictEqual((await c.post("/api/auth/register", { ...ok, email: "no-es-correo" })).status, 400);
    assert.strictEqual((await c.post("/api/auth/register", { ...ok, isAdmin: true })).status, 400);
    assert.strictEqual((await c.post("/api/auth/register", { ...ok, displayName: "<script>" })).status, 400);
    assert.strictEqual((await c.post("/api/auth/register", { ...ok, avatarKey: "../../etc" })).status, 400);
  });
  await test("login: errores genéricos iguales para correo inexistente y contraseña errónea", async () => {
    const c = new Client(e.base), a = await c.post("/api/auth/login", { email: "user1@example.com", password: "incorrecta-123" }), b = await c.post("/api/auth/login", { email: "nadie@example.com", password: "incorrecta-123" });
    assert.strictEqual(a.status, 401); assert.strictEqual(b.status, 401); assert.deepStrictEqual(a.body, b.body);
  });
  await test("bloqueo tras 5 intentos fallidos (429), incluso con la contraseña correcta", async () => {
    const c = new Client(e.base);
    for (let i = 0; i < 5; i++) await c.post("/api/auth/login", { email: "user2@example.com", password: "incorrecta-123" });
    assert.strictEqual((await c.post("/api/auth/login", { email: "user2@example.com", password: PW })).status, 429);
  });
  await test("GET /api/session: 200 sin sesión (me: null) y con sesión (perfil propio)", async () => {
    const anon = await new Client(e.base).get("/api/session"); assert.strictEqual(anon.status, 200); assert.strictEqual(anon.body.me, null);
    const mine = await A.get("/api/session"); assert.strictEqual(mine.status, 200); assert.strictEqual(mine.body.me.account.email, "user1@example.com");
  });
  await test("sin sesión todo devuelve 401; con cierre de sesión la cookie deja de servir", async () => {
    const anon = new Client(e.base);
    for (const p of ["/api/me", "/api/me/history", "/api/leaderboard?modality=vocabulario", "/api/rounds/current?modality=vocabulario"]) assert.strictEqual((await anon.get(p)).status, 401, p);
    assert.strictEqual((await anon.post("/api/rounds", { modality: "vocabulario" })).status, 401);
    const c = new Client(e.base); await c.post("/api/auth/login", { email: "nuevo@example.com", password: PW }); const old = c.cookie;
    assert.strictEqual((await c.get("/api/me")).status, 200); await c.post("/api/auth/logout");
    const re = new Client(e.base); re.cookie = old; assert.strictEqual((await re.get("/api/me")).status, 401);
  });

  console.log("Perfil y control de acceso");
  await test("GET /api/me no expone contraseñas ni ids internos", async () => {
    const r = await A.get("/api/me"), s = JSON.stringify(r.body);
    assert.strictEqual(r.status, 200); assert.ok(!/password|hash|token/i.test(s)); assert.deepStrictEqual(r.body.ratings, []);
  });
  await test("actualizar perfil: válido, nombre repetido 409, avatar inválido 400; B no altera a A", async () => {
    assert.strictEqual((await A.patch("/api/me/profile", { displayName: "Tuzaki", avatarKey: "cerro" })).status, 200);
    assert.strictEqual((await B.patch("/api/me/profile", { displayName: "tuzaki" })).status, 409);
    assert.strictEqual((await B.patch("/api/me/profile", { avatarKey: "javascript:alert(1)" })).status, 400);
    assert.strictEqual((await B.patch("/api/me/profile", { avatarKey: "luna" })).status, 200);
    assert.strictEqual((await A.get("/api/me")).body.profile.displayName, "Tuzaki");
  });
  await test("el navegador no puede escribir rating, XP, nivel ni userId por el perfil", async () => {
    const before = snap(e.db, ["ratings", "xp_accounts", "xp_events"]);
    for (const body of [{ rating: 5000 }, { xp: 99999 }, { level: 50 }, { userId: uidOf(e, 2) }, { displayName: "Valido", total_xp: 1 }])
      assert.strictEqual((await A.patch("/api/me/profile", body)).status, 400, JSON.stringify(body));
    assert.strictEqual(snap(e.db, ["ratings", "xp_accounts", "xp_events"]), before);
  });

  console.log("Rondas: autoridad del servidor");
  await test("la ronda no revela respuestas correctas ni dificultades numéricas antes de responder", async () => {
    const s = await B.post("/api/rounds", { modality: "vocabulario" }), txt = JSON.stringify(s.body);
    assert.strictEqual(s.body.challenges.length, 8); assert.ok(!/correctOptionId|difficulty|is_correct/.test(txt));
    await B.req("POST", "/api/rounds", { modality: "vocabulario" }); // la deja abandonada; se verifica más abajo
  });
  await test("ronda completa: rating y XP guardados; el cliente no envía resultados", async () => {
    const { result } = await play(e, A, 8), me = (await A.get("/api/me")).body;
    assert.ok(result.rating.after > 1000, "ganar sube el rating"); assert.strictEqual(me.ratings[0].modality, "vocabulario");
    assert.strictEqual(me.ratings[0].rating, result.rating.after); assert.strictEqual(me.xp.total, result.xp.gained); assert.ok(me.xp.total > 0);
    assert.ok(me.achievements.some((a) => a.id === "perfect_round")); assert.strictEqual(me.streak.current, 1);
  });
  await test("completar dos veces la misma ronda no duplica rating, XP ni historial", async () => {
    const { round, result } = await play(e, A, 5), before = snap(e.db, ["ratings", "rating_history", "xp_accounts", "xp_events", "daily_activity"]);
    const again = await A.post("/api/rounds/" + round.roundId + "/complete"), third = await A.post("/api/rounds/" + round.roundId + "/complete", { rating: 9999, xp: 9999 });
    assert.strictEqual(again.body.duplicate, true); assert.strictEqual(again.body.rating.after, result.rating.after); assert.strictEqual(third.status, 200);
    assert.strictEqual(snap(e.db, ["ratings", "rating_history", "xp_accounts", "xp_events", "daily_activity"]), before);
    assert.strictEqual(e.db.prepare("SELECT COUNT(*) n FROM rating_history WHERE round_id=?").get(round.roundId).n, 1);
  });
  await test("completar con respuestas pendientes → 409; responder dos veces → 409; opción o posición inválida → 400", async () => {
    const { round } = await play(e, A, 3, false); const id = round.roundId;
    // play() respondió todo; creamos una ronda a medias en B
    const s = await B.post("/api/rounds", { modality: "vocabulario" }), rid = s.body.roundId, ch = s.body.challenges[0];
    assert.strictEqual((await B.post("/api/rounds/" + rid + "/complete")).status, 409);
    const k = e.db.prepare("SELECT correct_content_id k FROM round_challenges WHERE round_id=? AND position=0").get(rid).k;
    assert.strictEqual((await B.post("/api/rounds/" + rid + "/answer", { position: 0, optionId: k })).status, 200);
    assert.strictEqual((await B.post("/api/rounds/" + rid + "/answer", { position: 0, optionId: k })).status, 409);
    assert.strictEqual((await B.post("/api/rounds/" + rid + "/answer", { position: 1, optionId: 999999 })).status, 400);
    assert.strictEqual((await B.post("/api/rounds/" + rid + "/answer", { position: 77, optionId: ch.options[0].id })).status, 400);
    assert.strictEqual((await B.post("/api/rounds/" + rid + "/answer", { position: 1, optionId: ch.options[0].id, isCorrect: true })).status, 400);
    assert.ok(id);
  });
  await test("un usuario no puede ver, responder ni completar la ronda de otro (404)", async () => {
    const s = await B.post("/api/rounds", { modality: "vocabulario" }), rid = s.body.roundId, opt = s.body.challenges[0].options[0].id;
    assert.strictEqual((await A.post("/api/rounds/" + rid + "/answer", { position: 0, optionId: opt })).status, 404);
    assert.strictEqual((await A.post("/api/rounds/" + rid + "/complete")).status, 404);
    const cur = (await A.get("/api/rounds/current?modality=vocabulario")).body.round;   // A puede tener su propia ronda abierta
    assert.ok(cur === null || cur.roundId !== rid, "A no debe ver la ronda de B");
  });
  await test("ronda abandonada (se inicia otra) y ronda a medias NO cambian rating ni XP", async () => {
    const C = await reg(e, 3, "Jugador C"), s1 = await C.post("/api/rounds", { modality: "vocabulario" }), s2 = await C.post("/api/rounds", { modality: "vocabulario" });
    assert.strictEqual(e.db.prepare("SELECT status FROM rounds WHERE id=?").get(s1.body.roundId).status, "abandoned");
    assert.strictEqual((await C.post("/api/rounds/" + s1.body.roundId + "/complete")).status, 409);
    assert.strictEqual((await C.post("/api/rounds/" + s1.body.roundId + "/answer", { position: 0, optionId: s1.body.challenges[0].options[0].id })).status, 409);
    const me = (await C.get("/api/me")).body; assert.deepStrictEqual(me.ratings, []); assert.strictEqual(me.xp.total, 0);
    assert.ok(s2.body.roundId);
  });
  await test("una ronda a medias se puede reanudar (GET /rounds/current) con sus respuestas", async () => {
    const D = await reg(e, 4, "Jugador D"), s = await D.post("/api/rounds", { modality: "vocabulario" }), k = e.db.prepare("SELECT correct_content_id k FROM round_challenges WHERE round_id=? AND position=0").get(s.body.roundId).k;
    await D.post("/api/rounds/" + s.body.roundId + "/answer", { position: 0, optionId: k });
    const cur = (await D.get("/api/rounds/current?modality=vocabulario")).body.round;
    assert.strictEqual(cur.roundId, s.body.roundId); assert.strictEqual(cur.challenges[0].answered, true); assert.strictEqual(cur.challenges[1].answered, false);
    assert.strictEqual(cur.challenges[1].correctOptionId, undefined);
  });
  await test("ronda vencida (30 min): 410, queda 'expired' y no modifica rating ni XP", async () => {
    const E5 = await reg(e, 5, "Jugador E"), p = await play(e, E5, 8, false); e.clock.add(31 * 60e3);
    assert.strictEqual((await E5.post("/api/rounds/" + p.round.roundId + "/complete")).status, 410);
    assert.strictEqual(e.db.prepare("SELECT status FROM rounds WHERE id=?").get(p.round.roundId).status, "expired");
    assert.strictEqual((await E5.get("/api/rounds/current?modality=vocabulario")).body.round, null);
    const me = (await E5.get("/api/me")).body; assert.deepStrictEqual(me.ratings, []); assert.strictEqual(me.xp.total, 0);
  });
  await test("modalidad inexistente, inactiva o con inyección → 400", async () => {
    for (const m of ["ajedrez", "nada", "vocabulario' OR '1'='1", 5]) assert.strictEqual((await A.post("/api/rounds", { modality: m })).status, 400, String(m));
  });

  console.log("Separación rating / XP y protecciones de la BD");
  await test("el rating de una modalidad no cambia al jugar otra", async () => {
    const F = await reg(e, 6, "Jugador F"), uid = uidOf(e, 6), t = new Date().toISOString();
    e.db.prepare("INSERT INTO ratings(user_id,modality_id,rating,rounds,peak,updated_at) VALUES(?, 'auditivo', 1234, 7, 1300, ?)").run(uid, t);
    const before = JSON.stringify(e.db.prepare("SELECT * FROM ratings WHERE user_id=? AND modality_id='auditivo'").get(uid));
    await play(e, F, 8);
    assert.strictEqual(JSON.stringify(e.db.prepare("SELECT * FROM ratings WHERE user_id=? AND modality_id='auditivo'").get(uid)), before);
    assert.strictEqual(e.db.prepare("SELECT COUNT(*) n FROM rating_history WHERE user_id=? AND modality_id='auditivo'").get(uid).n, 0);
    assert.strictEqual((await F.get("/api/me")).body.ratings.length, 2);
  });
  await test("escribir XP no toca tablas de rating, y escribir rating no toca tablas de XP", async () => {
    const uid = uidOf(e, 1), R = ["ratings", "rating_history"], X = ["xp_accounts", "xp_events", "streaks", "daily_activity", "user_achievements"];
    const done = e.db.prepare("SELECT id FROM rounds WHERE user_id=? AND status='completed' LIMIT 1").get(uid).id;
    const r0 = snap(e.db, R); xpStore.applyRound(e.db, { userId: uid, roundId: done, at: "2026-12-10T10:00:00Z", day: "2026-12-10", events: [{ type: "prueba", amount: 7 }], level: 2, streak: { current: 1, best: 1, lastDay: "2026-12-10" }, achievements: [] });
    assert.strictEqual(snap(e.db, R), r0);
    const open = (await A.post("/api/rounds", { modality: "vocabulario" })).body.roundId, x0 = snap(e.db, X);
    ratingStore.applyRound(e.db, { userId: uid, modality: "vocabulario", roundId: open, seasonId: "2026-12", at: "2026-12-10T10:00:00Z", rating: { before: 1000, after: 1010, delta: 10, expected: .5, k: 24 }, score: { value: .75, difficulty: 1000, correct: 6, total: 8 } });
    assert.strictEqual(snap(e.db, X), x0);
  });
  await test("la BD rechaza bajar XP, XP negativa, editar eventos, rating < 100 y rating duplicado por ronda", async () => {
    const uid = uidOf(e, 1);
    throwsDb(() => e.db.prepare("UPDATE xp_accounts SET total_xp=0 WHERE user_id=?").run(uid), /no puede disminuir/);
    throwsDb(() => e.db.prepare("INSERT INTO xp_events(user_id,round_id,type,amount,created_at) VALUES(?,NULL,'x',-5,'t')").run(uid), /CHECK/);
    throwsDb(() => e.db.prepare("UPDATE xp_events SET amount=999 WHERE user_id=?").run(uid), /solo inserción/);
    throwsDb(() => e.db.prepare("UPDATE ratings SET rating=50 WHERE user_id=?").run(uid), /CHECK/);
    throwsDb(() => e.db.prepare("UPDATE rating_history SET delta=0 WHERE user_id=?").run(uid), /solo inserción/);
    const h = e.db.prepare("SELECT * FROM rating_history WHERE user_id=? LIMIT 1").get(uid);
    throwsDb(() => e.db.prepare("INSERT INTO rating_history(user_id,modality_id,round_id,season_id,rating_before,rating_after,delta,score,expected,difficulty,k,correct,total,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(uid, h.modality_id, h.round_id, h.season_id, 1, 2, 1, .5, .5, 1000, 24, 4, 8, "t"), /UNIQUE/);
  });
  await test("la XP nunca disminuye tras perder rondas seguidas, aunque el rating baje", async () => {
    const G = await reg(e, 7, "Jugador G"); let prevXp = 0, prevR = 1000;
    for (let i = 0; i < 3; i++) { const { result } = await play(e, G, 0); assert.ok(result.xp.total >= prevXp); assert.ok(result.rating.after <= prevR); prevXp = result.xp.total; prevR = result.rating.after; }
    assert.ok(prevXp > 0 && prevR < 1000);
  });

  console.log("Historial, clasificación y temporadas");
  await test("historial: solo rondas propias, orden descendente y límites validados", async () => {
    const r = (await A.get("/api/me/history?modality=vocabulario&limit=5")).body;
    assert.ok(r.rounds.length >= 2); assert.ok(r.rounds.every((x) => x.modality === "vocabulario")); assert.ok(r.rounds[0].at >= r.rounds[1].at);
    const own = e.db.prepare("SELECT round_id FROM rating_history WHERE user_id=?").all(uidOf(e, 1)).map((x) => x.round_id);
    assert.ok(r.rounds.every((x) => own.includes(x.roundId)));
    for (const q of ["limit=0", "limit=500", "modality=x'--"]) assert.strictEqual((await A.get("/api/me/history?" + q)).status, 400, q);
  });
  await test("clasificación: ordenada por rating, con posición propia y sin datos privados", async () => {
    const Gc = new Client(e.base); await Gc.post("/api/auth/login", { email: "user7@example.com", password: PW });
    const r = await Gc.get("/api/leaderboard?modality=vocabulario"); assert.strictEqual(r.status, 200);
    const ratings = r.body.entries.map((x) => x.rating); assert.deepStrictEqual(ratings, ratings.slice().sort((a, b) => b - a));
    assert.deepStrictEqual(r.body.entries.map((x) => x.rank), r.body.entries.map((_, i) => i + 1));
    assert.ok(r.body.me && r.body.me.displayName === "Jugador G"); assert.ok(r.body.me.rank > 1);
    assert.ok(!/@|email|_uid|user_id|password/i.test(JSON.stringify(r.body)));
    assert.strictEqual((await Gc.get("/api/leaderboard?modality=vocabulario&season=hoy")).status, 400);
    assert.strictEqual((await Gc.get("/api/leaderboard?modality=ajedrez")).status, 400);
    const real = r.body.entries.filter((x) => !x.demo), demo = r.body.entries.filter((x) => x.demo);
    assert.strictEqual(real.length, r.body.realCount); assert.strictEqual(demo.length, r.body.demoCount);
    assert.ok(demo.every((x) => /demo/i.test(x.displayName) && x.rounds === 0), "las filas ficticias deben estar marcadas");
    assert.strictEqual(e.db.prepare("SELECT COUNT(*) n FROM profiles WHERE display_name LIKE 'Jugador demo%'").get().n, 0, "no se guardan en la BD");
  });
  await test("cerrar temporada guarda el resultado histórico sin reiniciar el rating; es idempotente y el rating continúa", async () => {
    const svc = e.server.services, uid = uidOf(e, 1), ratingBefore = e.db.prepare("SELECT rating FROM ratings WHERE user_id=? AND modality_id='vocabulario'").get(uid).rating;
    assert.strictEqual(svc.closeSeason("2026-12"), true);
    const sr = e.db.prepare("SELECT * FROM season_results WHERE user_id=? AND modality_id='vocabulario'").get(uid);
    assert.strictEqual(sr.final_rating, ratingBefore); assert.ok(sr.rank >= 1);
    assert.strictEqual(e.db.prepare("SELECT rating FROM ratings WHERE user_id=? AND modality_id='vocabulario'").get(uid).rating, ratingBefore);
    const count = e.db.prepare("SELECT COUNT(*) n FROM season_results").get().n; assert.strictEqual(svc.closeSeason("2026-12"), false);
    assert.strictEqual(e.db.prepare("SELECT COUNT(*) n FROM season_results").get().n, count);
    e.clock.set("2027-01-05T10:00:00Z"); const { result } = await play(e, A, 6);
    assert.strictEqual(result.rating.before, ratingBefore); assert.strictEqual(result.season, "2027-01");
    const me = (await A.get("/api/me")).body; assert.ok(me.seasons.some((s) => s.season === "2026-12"));
    assert.ok(e.db.prepare("SELECT COUNT(*) n FROM rating_history WHERE user_id=?").get(uid).n >= 3);
    const old = (await A.get("/api/leaderboard?modality=vocabulario&season=2026-12")).body; assert.ok(old.entries.length >= 1);
  });

  console.log("Otras modalidades (validadas en el servidor)");
  const keyOf = (rid, pos) => e.db.prepare("SELECT correct_content_id k FROM round_challenges WHERE round_id=? AND position=?").get(rid, pos).k;
  async function playChoice(c, mod, nCorrect) {
    const s = (await c.post("/api/rounds", { modality: mod })).body;
    for (const ch of s.challenges) { const k = keyOf(s.roundId, ch.position); await c.post("/api/rounds/" + s.roundId + "/answer", { position: ch.position, optionId: ch.position < nCorrect ? k : ch.options.find((o) => o.id !== k).id }); }
    return { s, r: (await c.post("/api/rounds/" + s.roundId + "/complete")).body };
  }
  const H = await reg(e, 8, "Jugador H");
  await test("auditivo: recibe clip de tonos y transcripción (alternativa visual), sin el texto en 'prompt'", async () => {
    const s = (await H.post("/api/rounds", { modality: "auditivo" })).body;
    assert.strictEqual(s.challenges.length, 6); assert.ok(s.challenges.every((c) => /^tones:/.test(c.media) && /^Clip demo/.test(c.transcript) && c.prompt === null));
    assert.ok(!JSON.stringify(s).includes("correctOptionId"));
  });
  await test("auditivo y expresiones: ronda completa con rating propio, sin tocar vocabulario", async () => {
    const before = (await H.get("/api/me")).body.ratings;
    const a = await playChoice(H, "auditivo", 6), x = await playChoice(H, "expresiones", 2);
    assert.strictEqual(a.r.modality, "auditivo"); assert.strictEqual(x.r.modality, "expresiones"); assert.strictEqual(a.r.score.total, 6);
    const after = (await H.get("/api/me")).body.ratings, ids = after.map((r) => r.modality).sort();
    assert.deepStrictEqual(ids, ["auditivo", "expresiones"]); assert.deepStrictEqual(before, []);
    assert.ok(after.find((r) => r.modality === "auditivo").rating > 1000); assert.ok(after.find((r) => r.modality === "expresiones").rating < 1000);
  });
  await test("escritura (banco real): se pide la palabra en Jiak noki; saltillo ' o ’ equivalentes; pistas de saltillo y vocal larga", async () => {
    const s = (await H.post("/api/rounds", { modality: "escritura" })).body;
    const row = (pos) => e.db.prepare("SELECT i.label, i.meaning, i.variants_json v, i.status FROM round_challenges c JOIN content_items i ON i.id=c.content_id WHERE c.round_id=? AND c.position=?").get(s.roundId, pos);
    assert.strictEqual(s.content, "lexico"); assert.strictEqual(s.demo, false);
    assert.ok(s.challenges.every((c) => c.expected === undefined && c.accepted === undefined && c.direction === "es-yaq"));
    for (let p = 0; p < s.total; p++) assert.ok(["verificado_documental", "validado_hablante"].includes(row(p).status), "solo entradas aprobadas");
    assert.strictEqual(s.challenges[0].prompt, row(0).meaning, "se muestra el significado en español");
    const w0 = row(0).label, r0 = (await H.post("/api/rounds/" + s.roundId + "/answer", { position: 0, text: "  " + w0.toUpperCase().replace(/'/g, "’") + " " })).body;
    assert.strictEqual(r0.isCorrect, true, "mayúsculas y ’ tipográfico se aceptan"); assert.ok(r0.info && r0.info.sources.length);
    const w1 = row(1).label, bad1 = w1.includes("'") ? w1.replace(/'/g, "") : w1.replace(/([aeiou])\1/, "$1") !== w1 ? w1.replace(/([aeiou])\1/, "$1") : w1 + "x";
    const r1 = (await H.post("/api/rounds/" + s.roundId + "/answer", { position: 1, text: bad1 })).body;
    assert.strictEqual(r1.isCorrect, false); assert.ok(["glottal", "long_vowel", "close"].includes(r1.hint), r1.hint); assert.strictEqual(r1.expected, w1);
    assert.strictEqual((await H.post("/api/rounds/" + s.roundId + "/answer", { position: 2, text: "x".repeat(81) })).status, 400);
    assert.strictEqual((await H.post("/api/rounds/" + s.roundId + "/answer", { position: 2, optionId: 3 })).status, 400);
    for (let p = 2; p < s.total; p++) await H.post("/api/rounds/" + s.roundId + "/answer", { position: p, text: "nada" });
    const r = (await H.post("/api/rounds/" + s.roundId + "/complete")).body; assert.strictEqual(r.score.correct, 1); assert.strictEqual(r.modality, "escritura");
    assert.ok(r.toReview.length >= s.total - 1, "las palabras falladas quedan para repaso");
  });
  await test("escritura: las variantes documentadas se aceptan; formas no registradas no", async () => {
    const svcCheck = async (key, text) => {
      const id = e.db.prepare("SELECT id FROM content_items WHERE entry_key=?").get(key).id;
      const s = (await H.post("/api/rounds", { modality: "escritura" })).body;
      e.db.prepare("UPDATE round_challenges SET content_id=?, correct_content_id=? WHERE round_id=? AND position=0").run(id, id, s.roundId);
      return (await H.post("/api/rounds/" + s.roundId + "/answer", { position: 0, text })).body;
    };
    assert.strictEqual((await svcCheck("negro", "chukuri")).isCorrect, true, "chukuri es variante registrada");
    assert.strictEqual((await svcCheck("negro", "chukura")).isCorrect, false);
    assert.strictEqual((await svcCheck("perro", "chuu’u")).isCorrect, true);
    assert.strictEqual((await svcCheck("perro", "chuuu")).hint, "glottal");
    assert.strictEqual((await svcCheck("venado", "maso")).hint, "long_vowel");
  });
  await test("memorama: textos ocultos hasta voltear; intentos contados en el servidor; eficiencia como rendimiento", async () => {
    const s = (await H.post("/api/rounds", { modality: "memorama" })).body, id = s.roundId;
    assert.strictEqual(s.cards.length, 12); assert.ok(s.cards.every((c) => c.text === null)); assert.strictEqual(s.maxAttempts, 18);
    assert.strictEqual((await H.post("/api/rounds/" + id + "/complete")).status, 409);
    const pairs = {}; e.db.prepare("SELECT position, correct_content_id k FROM round_challenges WHERE round_id=?").all(id).forEach((r) => (pairs[r.k] = (pairs[r.k] || []).concat(r.position)));
    const groups = Object.values(pairs), wrongA = groups[0][0], wrongB = groups[1][0];
    const f1 = (await H.post("/api/rounds/" + id + "/answer", { position: wrongA })).body; assert.ok(f1.first && f1.text);
    assert.strictEqual((await H.post("/api/rounds/" + id + "/answer", { position: wrongA })).status, 400);
    const f2 = (await H.post("/api/rounds/" + id + "/answer", { position: wrongB })).body; assert.strictEqual(f2.match, false); assert.strictEqual(f2.attempts, 1);
    for (const [a, b] of groups) { await H.post("/api/rounds/" + id + "/answer", { position: a }); const m = (await H.post("/api/rounds/" + id + "/answer", { position: b })).body; assert.strictEqual(m.match, true); }
    assert.strictEqual((await H.post("/api/rounds/" + id + "/answer", { position: groups[0][0] })).status, 409);
    const r = (await H.post("/api/rounds/" + id + "/complete")).body;
    assert.strictEqual(r.score.correct, 6); assert.strictEqual(r.board.attempts, 7);
    assert.ok(Math.abs(r.score.value - (1 - 1 / 12)) < 1e-9); assert.ok(!r.xp.events.some((x) => x.type === "perfect_round"));
  });
  await test("memorama: al agotar intentos sin terminar, se puede cerrar con rendimiento 0", async () => {
    const s = (await H.post("/api/rounds", { modality: "memorama" })).body, id = s.roundId;
    const byK = {}; e.db.prepare("SELECT position, correct_content_id k FROM round_challenges WHERE round_id=?").all(id).forEach((r) => (byK[r.k] = (byK[r.k] || []).concat(r.position)));
    const g = Object.values(byK);
    for (let i = 0; i < 18; i++) { await H.post("/api/rounds/" + id + "/answer", { position: g[0][0] }); await H.post("/api/rounds/" + id + "/answer", { position: g[1][0] }); }
    assert.strictEqual((await H.post("/api/rounds/" + id + "/answer", { position: g[0][0] })).status, 409);
    const r = (await H.post("/api/rounds/" + id + "/complete")).body; assert.strictEqual(r.score.value, 0); assert.ok(r.rating.delta < 0); assert.ok(r.xp.gained >= 0);
  });
  await test("estadísticas: victorias, derrotas, máximo y evolución por modalidad; separadas de la XP", async () => {
    const st = (await H.get("/api/me/stats?modality=memorama")).body;
    assert.strictEqual(st.rounds, 2); assert.strictEqual(st.wins + st.losses + st.draws, 2); assert.strictEqual(st.evolution.length, 2);
    assert.ok(st.peak >= st.rating); assert.ok(!("xp" in st) && !("level" in st));
    const none = (await H.get("/api/me/stats?modality=vocabulario")).body; assert.strictEqual(none.unplayed, true); assert.strictEqual(none.rating, 1000);
    assert.strictEqual((await H.get("/api/me/stats?modality=x")).status, 400);
  });
  await test("temporadas: lista la actual con el resumen propio", async () => {
    const r = (await H.get("/api/seasons?modality=auditivo")).body;
    assert.strictEqual(r.current, r.seasons[0].id); assert.ok(r.seasons[0].mine && r.seasons[0].mine.rounds >= 1);
  });
  await test("catálogo de modalidades: las cinco activas", async () => {
    const r = (await H.get("/api/modalities")).body; assert.deepStrictEqual(r.modalities.map((m) => m.id).sort(), ["auditivo", "escritura", "expresiones", "memorama", "vocabulario"]);
  });

  console.log("HTTP y seguridad de transporte");
  await test("cabeceras de seguridad, errores JSON sin filtrar detalles, 404", async () => {
    const r = await A.get("/api/nada"); assert.strictEqual(r.status, 404);
    assert.strictEqual(r.headers.get("x-content-type-options"), "nosniff"); assert.strictEqual(r.headers.get("cache-control"), "no-store"); assert.match(r.headers.get("content-security-policy"), /default-src 'none'/);
    assert.strictEqual(r.headers.get("x-frame-options"), "DENY");
  });
  await test("JSON inválido 400, content-type incorrecto 415, cuerpo grande 413", async () => {
    const c = new Client(e.base);
    assert.strictEqual((await c.req("POST", "/api/auth/login", "{no json", { raw: "{no json", headers: { "content-type": "application/json" } })).status, 400);
    assert.strictEqual((await c.req("POST", "/api/auth/login", {}, { raw: "a=1", headers: { "content-type": "text/plain" } })).status, 415);
    const big = await c.req("POST", "/api/auth/login", {}, { raw: JSON.stringify({ email: "a".repeat(20000) }) }).catch(() => ({ status: 413 }));
    assert.strictEqual(big.status, 413);
  });
  await test("archivos estáticos: index con CSP estricta; rutas con ../ bloqueadas", async () => {
    const r = await fetch(e.base + "/"); assert.strictEqual(r.status, 200); assert.match(r.headers.get("content-security-policy"), /script-src 'self'/);
    assert.match(await r.text(), /Jiak Noki/);
    for (const p of ["/../server/db.js", "/%2e%2e/server/db.js", "/..%2fserver%2fdb.js", "/no-existe.js"]) assert.strictEqual((await fetch(e.base + p)).status, 404, p);
  });
  await test("CSRF: origen no permitido → 403; origen permitido recibe CORS; GET con otro origen no recibe permisos", async () => {
    const c = new Client(e.base);
    assert.strictEqual((await c.req("POST", "/api/auth/login", { email: "user1@example.com", password: PW }, { headers: { origin: "http://malo.test" } })).status, 403);
    const ok = await c.req("POST", "/api/auth/login", { email: "user1@example.com", password: PW }, { headers: { origin: "http://app.test" } });
    assert.strictEqual(ok.status, 200); assert.strictEqual(ok.headers.get("access-control-allow-origin"), "http://app.test");
    const g = await c.req("GET", "/api/health", undefined, { headers: { origin: "http://malo.test" } }); assert.strictEqual(g.headers.get("access-control-allow-origin"), null);
  });
  console.log("Curso «Aprender Jiak Noki», banco central y repaso");
  const K = await reg(e, 9, "Aprendiz K"), kId = uidOf(e, 9);
  await test("curso: 5 unidades; solo la primera desbloqueada; lecciones pendientes marcadas con motivo", async () => {
    const c = (await K.get("/api/course")).body;
    assert.deepStrictEqual(c.units.map((u) => u.id), ["u1", "u2", "u3", "u4", "u5"]);
    assert.deepStrictEqual(c.units.map((u) => u.unlocked), [true, false, false, false, false]);
    const pend = c.units.flatMap((u) => u.lessons).filter((l) => !l.available);
    assert.ok(pend.length >= 5 && pend.every((l) => l.pendingReason), "las lecciones pendientes explican por qué");
    assert.strictEqual((await K.get("/api/course/lessons/u2-saludos")).status, 403, "unidad 2 bloqueada");
    assert.strictEqual((await K.get("/api/course/lessons/no-existe")).status, 404);
  });
  await test("lección de lectura: muestra fuentes con cita; al estudiarla se completa; al terminar la unidad 1 se desbloquea la 2", async () => {
    const l = (await K.get("/api/course/lessons/u1-alfabeto")).body;
    assert.ok(l.refs.every((r) => r.cita && r.ref)); assert.ok(l.explanation.length >= 3);
    for (const id of ["u1-que-es", "u1-alfabeto", "u1-vocales-consonantes", "u1-escritura"]) assert.strictEqual((await K.post("/api/course/lessons/" + id + "/study")).body.completed, true);
    assert.strictEqual((await K.post("/api/course/lessons/u1-sonidos/study")).status, 409, "lección pendiente no se puede completar");
    const c = (await K.get("/api/course")).body; assert.strictEqual(c.units[1].unlocked, true); assert.strictEqual(c.units[0].completed, 4);
  });
  await test("lección de vocabulario: cada palabra trae significado, fuente, estado y aviso de audio pendiente; las en revisión se muestran marcadas", async () => {
    const l = (await K.get("/api/course/lessons/u2-familia")).body;
    assert.ok(l.entries.length >= 10);
    assert.ok(l.entries.every((x) => x.word && x.meaning && x.sources.length && x.status && x.audio === null));
    const rev = l.entries.filter((x) => x.status === "en_revision"); assert.ok(rev.length >= 2 && rev.every((x) => /DISCREPANCIA/.test(x.notes)));
  });
  await test("evaluación de lección: solo palabras aprobadas de esa lección; aprobar (≥60 %) la completa; XP y rating usan el sistema existente", async () => {
    await K.post("/api/course/lessons/u2-familia/study");
    const s = (await K.post("/api/rounds", { modality: "vocabulario", lessonId: "u2-familia" })).body;
    assert.strictEqual(s.lessonId, "u2-familia"); assert.strictEqual(s.content, "lexico");
    const rows = e.db.prepare("SELECT i.lesson_id l, i.status st FROM round_challenges c JOIN content_items i ON i.id=c.content_id WHERE c.round_id=?").all(s.roundId);
    assert.ok(rows.every((r) => r.l === "u2-familia" && r.st === "verificado_documental"), "sin entradas en revisión");
    for (const ch of s.challenges) {   // opciones sin significados que se traslapen
      const ms = ch.options.map((o) => o.text.toLowerCase().split(/[^a-záéíóúüñ]+/).filter((t) => t.length >= 4));
      for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) assert.ok(!ms[i].some((t) => ms[j].includes(t)), ch.options.map((o) => o.text).join(" | "));
    }
    const xp0 = e.db.prepare("SELECT total_xp t FROM xp_accounts WHERE user_id=?").get(kId).t;
    for (const ch of s.challenges) await K.post("/api/rounds/" + s.roundId + "/answer", { position: ch.position, optionId: keyOf(s.roundId, ch.position) });
    const r = (await K.post("/api/rounds/" + s.roundId + "/complete")).body;
    assert.strictEqual(r.lesson.passed, true); assert.ok(r.xp.gained > 0); assert.ok(e.db.prepare("SELECT total_xp t FROM xp_accounts WHERE user_id=?").get(kId).t > xp0);
    assert.ok(e.db.prepare("SELECT completed_at c FROM lesson_progress WHERE user_id=? AND lesson_id='u2-familia'").get(kId).c);
    assert.strictEqual(e.db.prepare("SELECT COUNT(*) n FROM learning_events WHERE user_id=? AND type='lesson_completed' AND lesson_id='u2-familia'").get(kId).n, 1);
  });
  await test("repetición espaciada: un error deja la palabra para repaso; el repaso la trae primero; acertar la espacia", async () => {
    const s = (await K.post("/api/rounds", { modality: "vocabulario", lessonId: "u2-colores" })).body;
    const wrongId = keyOf(s.roundId, 0);
    for (const ch of s.challenges) { const k = keyOf(s.roundId, ch.position); await K.post("/api/rounds/" + s.roundId + "/answer", { position: ch.position, optionId: ch.position === 0 ? ch.options.find((o) => o.id !== k).id : k }); }
    const done = (await K.post("/api/rounds/" + s.roundId + "/complete")).body; assert.strictEqual(done.toReview.length, 1);
    const wp = e.db.prepare("SELECT box, wrong FROM word_progress WHERE user_id=? AND content_id=?").get(kId, wrongId); assert.strictEqual(wp.box, 0); assert.strictEqual(wp.wrong, 1);
    const lr = (await K.get("/api/learning")).body; assert.ok(lr.words.dueForReview >= 1); assert.ok(lr.topErrors.some((t) => t.wrong >= 1));
    const rv = (await K.post("/api/rounds", { modality: "vocabulario", lessonId: "u5-repaso", review: true })).status;
    assert.strictEqual(rv, 403, "la unidad 5 sigue bloqueada");
    const rr = (await K.post("/api/rounds", { modality: "vocabulario", review: true })).body;
    assert.strictEqual(keyOf(rr.roundId, 0), wrongId, "la palabra fallada aparece primero en el repaso");
    await K.post("/api/rounds/" + rr.roundId + "/answer", { position: 0, optionId: wrongId });
    const wp2 = e.db.prepare("SELECT box, due_at d FROM word_progress WHERE user_id=? AND content_id=?").get(kId, wrongId); assert.strictEqual(wp2.box, 1); assert.ok(wp2.d > new Date().toISOString().slice(0, 10));
  });
  await test("diccionario personal y progreso: palabras estudiadas, aprendidas y porcentaje de avance", async () => {
    const g = (await K.get("/api/glossary")).body; assert.ok(g.entries.length >= 10); assert.ok(g.sources.some((x) => x.id === "dicc-unison-2016"));
    const lr = (await K.get("/api/learning")).body;
    assert.ok(lr.course.lessonsCompleted >= 5 && lr.course.percent > 0 && lr.course.percent < 1); assert.ok(lr.words.wordsLearned >= 0 && lr.words.wordsSeen >= 10);
    assert.ok(lr.history.length >= 5); assert.ok(lr.modalities.some((m) => m.modality === "vocabulario"));
    assert.ok(!("xp" in lr) && !("rating" in lr.course), "el progreso educativo no mezcla XP ni rating");
  });
  await test("revisión lingüística: solo revisores; exige nota; queda en bitácora; «no aprobado» desaparece del curso y los juegos", async () => {
    assert.strictEqual((await K.get("/api/review/entries")).status, 403);
    assert.strictEqual((await K.post("/api/review/entries/sal", { status: "no_aprobado", note: "x" })).status, 403);
    assert.strictEqual(e.server.services.setRole("user9@example.com", "reviewer"), true);
    const list = (await K.get("/api/review/entries?status=en_revision")).body; assert.strictEqual(list.entries.length, 4);
    assert.strictEqual((await K.post("/api/review/entries/sal", { status: "no_aprobado" })).status, 400, "nota obligatoria");
    assert.strictEqual((await K.post("/api/review/entries/sal", { status: "publicado", note: "x" })).status, 400);
    assert.strictEqual((await K.post("/api/review/entries/no-existe", { status: "no_aprobado", note: "x" })).status, 404);
    const ok = (await K.post("/api/review/entries/sal", { status: "no_aprobado", note: "Prueba automática" })).body; assert.strictEqual(ok.from, "verificado_documental");
    assert.strictEqual(e.db.prepare("SELECT COUNT(*) n FROM lexicon_reviews").get().n, 1);
    assert.throws(() => e.db.prepare("UPDATE lexicon_reviews SET note='x'").run(), /solo inserción/);
    const l = (await K.get("/api/course/lessons/u3-alimentos")).status; assert.strictEqual(l, 403, "u3 bloqueada para K");
    assert.ok(!(await K.get("/api/glossary")).body.entries.some((x) => x.key === "sal"));
    const ap = (await K.post("/api/review/entries/sal", { status: "validado_hablante", note: "Revisado por hablante (prueba)" })).body; assert.strictEqual(ap.to, "validado_hablante");
    e.server.services.setRole("user9@example.com", "learner");
  });
  await test("modalidades usan el banco central; auditivo sigue en demostración (no hay audios autorizados)", async () => {
    for (const mod of ["vocabulario", "memorama", "escritura", "expresiones"]) assert.strictEqual((await K.post("/api/rounds", { modality: mod })).body.content, "lexico", mod);
    const a = (await K.post("/api/rounds", { modality: "auditivo" })).body; assert.strictEqual(a.content, "demo"); assert.ok(a.challenges.every((c) => /^tones:/.test(c.media)));
    const enRev = e.db.prepare("SELECT id FROM content_items WHERE status='en_revision'").all().map((r) => r.id);
    assert.strictEqual(e.db.prepare("SELECT COUNT(*) n FROM round_challenges WHERE content_id IN (" + enRev.join(",") + ")").get().n, 0, "nunca se evalúan entradas en revisión");
  });
  await test("duelo auditivo: solo usa grabaciones autorizadas; con 4 o más pasa a contenido real con audio", async () => {
    const ids = e.db.prepare("SELECT id FROM content_items WHERE modality_id='lexico' AND status='verificado_documental' AND kind='palabra' LIMIT 4").all().map((r) => r.id);
    e.db.prepare("UPDATE content_items SET audio_url='/audio/prueba.mp3', audio_status='pendiente' WHERE id IN (" + ids.join(",") + ")").run();
    assert.strictEqual((await K.post("/api/rounds", { modality: "auditivo" })).body.content, "demo", "sin autorización no se usa");
    e.db.prepare("UPDATE content_items SET audio_status='autorizado' WHERE id IN (" + ids.join(",") + ")").run();
    const a = (await K.post("/api/rounds", { modality: "auditivo" })).body;
    assert.strictEqual(a.content, "lexico"); assert.ok(a.challenges.every((c) => c.media === "audio:/audio/prueba.mp3" && c.prompt === null));
    e.db.prepare("UPDATE content_items SET audio_url=NULL, audio_status=NULL WHERE id IN (" + ids.join(",") + ")").run();
  });
  await test("la siembra no sobrescribe decisiones de revisión ni duplica entradas al reiniciar", async () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "jn-seed-")), "s.db");
    let d1 = openDb(f); d1.prepare("UPDATE content_items SET status='no_aprobado' WHERE entry_key='sal'").run(); const n1 = d1.prepare("SELECT COUNT(*) n FROM content_items").get().n; d1.close();
    const d2 = openDb(f);
    assert.strictEqual(d2.prepare("SELECT status FROM content_items WHERE entry_key='sal'").get().status, "no_aprobado");
    assert.strictEqual(d2.prepare("SELECT COUNT(*) n FROM content_items").get().n, n1); d2.close();
  });

  console.log("Diccionario");
  const Dz = await reg(e, 10, "Lectora Dz"), dzId = uidOf(e, 10);
  const cid = (key) => e.db.prepare("SELECT id FROM content_items WHERE entry_key=?").get(key).id;
  await test("catálogo: accesible sin progreso previo; categorías; incluye las en revisión marcadas; nunca las no aprobadas", async () => {
    const d = (await Dz.get("/api/dictionary")).body;
    assert.ok(d.categories.some((c) => c.id === "verbos") && d.categories.some((c) => c.id === "numeros") && d.categories.some((c) => c.id === "saludos"));
    assert.strictEqual(d.entries.length, d.counts.total); assert.ok(d.entries.some((x) => x.status === "en_revision"));
    assert.ok(!d.entries.some((x) => x.status === "no_aprobado"));
    assert.strictEqual(d.counts.studied, 0); assert.strictEqual(d.counts.learned, 0); assert.strictEqual(d.counts.pending, d.counts.available);
    assert.ok(d.entries.every((x) => x.word && x.meaning && x.category && x.sources.length && x.progress === null));
  });
  await test("ficha: significado, categoría, fuente con cita, estado y relacionadas; abrirla la marca como estudiada", async () => {
    const f = (await Dz.get("/api/dictionary/entries/verde")).body;
    assert.strictEqual(f.word, "siari"); assert.strictEqual(f.categoryLabel, "Colores"); assert.ok(f.sourcesFull[0].cita);
    assert.ok(f.related.some((r) => r.key === "verde-obscuro"), "relaciones inversas");
    assert.strictEqual(f.audio, null); assert.strictEqual(f.example, null, "no hay ejemplos inventados");
    assert.ok(e.db.prepare("SELECT 1 FROM word_progress WHERE user_id=? AND content_id=?").get(dzId, cid("verde")));
    assert.strictEqual((await Dz.get("/api/dictionary/entries/no-existe")).status, 404);
    assert.strictEqual((await Dz.get("/api/dictionary/entries/" + encodeURIComponent("x'; DROP TABLE users;--"))).status, 400);
  });
  await test("favoritos y «marcar como aprendida»: estado PERSONAL; no cambia la validación lingüística", async () => {
    const st0 = e.db.prepare("SELECT status FROM content_items WHERE entry_key='verde'").get().status;
    const f = (await Dz.patch("/api/dictionary/entries/verde", { favorite: true, learned: true })).body;
    assert.strictEqual(f.progress.favorite, true); assert.strictEqual(f.progress.selfLearned, true); assert.strictEqual(f.progress.learned, true);
    assert.strictEqual(e.db.prepare("SELECT status FROM content_items WHERE entry_key='verde'").get().status, st0);
    assert.strictEqual((await Dz.patch("/api/dictionary/entries/padre", { learned: true })).status, 409, "las en revisión no se marcan como aprendidas");
    assert.strictEqual((await Dz.patch("/api/dictionary/entries/padre", { favorite: true })).status, 200, "pero sí pueden ser favoritas");
    assert.strictEqual((await Dz.patch("/api/dictionary/entries/verde", { status: "validado_hablante" })).status, 400, "no se puede validar desde aquí");
    const un = (await Dz.patch("/api/dictionary/entries/verde", { learned: false })).body; assert.strictEqual(un.progress.learned, false);
    const c = (await Dz.get("/api/dictionary")).body.counts; assert.strictEqual(c.favorites, 2);
  });
  await test("tarjetas: calificaciones programan el repaso; «no la recordé» vuelve ya; «ya la conozco» la espacia más", async () => {
    const g1 = (await Dz.post("/api/dictionary/entries/sol/grade", { grade: "again" })).body; assert.strictEqual(g1.box, 0);
    const g2 = (await Dz.post("/api/dictionary/entries/luna/grade", { grade: "easy" })).body; assert.strictEqual(g2.box, 2); assert.strictEqual(g2.learned, true);
    const g3 = (await Dz.post("/api/dictionary/entries/nube/grade", { grade: "hard" })).body; assert.strictEqual(g3.box, 1);
    assert.ok(g2.dueAt > g3.dueAt && g3.dueAt > g1.dueAt);
    assert.strictEqual((await Dz.post("/api/dictionary/entries/sol/grade", { grade: "perfecto" })).status, 400);
    assert.strictEqual((await Dz.post("/api/dictionary/entries/tortilla/grade", { grade: "good" })).status, 409);
  });
  await test("cola de estudio: primero las difíciles y vencidas; filtros por favoritas, repaso, pendientes y categoría; sin palabras en revisión", async () => {
    const q = (await Dz.get("/api/dictionary/study?set=srs&limit=10")).body;
    assert.strictEqual(q.entries[0].key, "sol", "la que no se recordó va primero");
    assert.ok(q.entries.every((x) => x.approved));
    assert.ok(!q.entries.some((x) => x.key === "luna"), "las dominadas no vuelven hasta su fecha");
    assert.deepStrictEqual((await Dz.get("/api/dictionary/study?set=review")).body.entries.map((x) => x.key), ["sol"]);
    assert.ok((await Dz.get("/api/dictionary/study?set=favorites")).body.entries.every((x) => x.progress.favorite && x.approved));
    const cat = (await Dz.get("/api/dictionary/study?set=category&category=animales&limit=50")).body; assert.ok(cat.entries.length >= 10 && cat.entries.every((x) => x.category === "animales"));
    assert.ok((await Dz.get("/api/dictionary/study?set=pending&limit=100")).body.entries.every((x) => !x.progress || !x.progress.learned));
    assert.strictEqual((await Dz.get("/api/dictionary/study?set=nada")).status, 400);
    assert.strictEqual((await Dz.get("/api/dictionary/study?set=category&category=x")).status, 400);
  });
  await test("conexión con los juegos: lo estudiado en el diccionario aparece al jugar y el juego actualiza su progreso", async () => {
    for (const k of ["gato", "caballo", "coyote", "conejo"]) await Dz.get("/api/dictionary/entries/" + k);
    let seen = false;
    for (let i = 0; i < 4 && !seen; i++) {
      const s = (await Dz.post("/api/rounds", { modality: "vocabulario" })).body;
      const keys = e.db.prepare("SELECT i.entry_key k FROM round_challenges c JOIN content_items i ON i.id=c.content_id WHERE c.round_id=?").all(s.roundId).map((r) => r.k);
      seen = keys.some((k) => ["gato", "caballo", "coyote", "conejo", "sol", "nube", "verde"].includes(k));
      if (seen) {
        const pos = keys.findIndex((k) => ["gato", "caballo", "coyote", "conejo", "sol", "nube", "verde"].includes(k)), id = keyOf(s.roundId, pos);
        const before = e.db.prepare("SELECT correct FROM word_progress WHERE user_id=? AND content_id=?").get(dzId, id).correct;
        const r = (await Dz.post("/api/rounds/" + s.roundId + "/answer", { position: pos, optionId: id })).body;
        assert.ok(r.info && r.info.key, "tras responder se puede abrir la ficha (key)");
        assert.strictEqual(e.db.prepare("SELECT correct FROM word_progress WHERE user_id=? AND content_id=?").get(dzId, id).correct, before + 1);
      }
    }
    assert.ok(seen, "alguna palabra estudiada en el diccionario apareció en el juego");
  });
  await test("progreso del diccionario en el perfil: totales, estudiadas, aprendidas, pendientes, %, favoritos y repaso; persiste", async () => {
    const lr = (await Dz.get("/api/learning")).body.dictionary;
    for (const k of ["total", "available", "studied", "learned", "pending", "favorites", "needReview", "percent"]) assert.ok(k in lr, k);
    assert.ok(lr.studied >= 8 && lr.learned >= 1 && lr.favorites === 2, JSON.stringify(lr));
    assert.strictEqual(lr.needReview, (await Dz.get("/api/dictionary/study?set=review&limit=100")).body.total, "el contador coincide con la cola de repaso");
    assert.strictEqual(lr.learned + lr.pending, lr.available);
    const other = (await A.get("/api/dictionary")).body; assert.ok(!other.entries.some((x) => x.progress && x.progress.favorite && x.key === "padre"), "los favoritos son de cada usuario");
  });

  console.log("Publicación en internet");
  await test("detrás de un proxy: el límite de registros es por IP real (X-Forwarded-For), no compartido", async () => {
    const db2 = openDb(":memory:"), srv = createApp(db2, { secureCookies: false, trustProxy: true });
    await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const b = "http://127.0.0.1:" + srv.address().port;
    const regAs = (ip, i) => fetch(b + "/api/auth/register", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip + ", 10.0.0.1" },
      body: JSON.stringify({ email: "p" + ip.replace(/\./g, "") + "x" + i + "@example.com", password: PW, displayName: "Alumno " + ip.split(".").pop() + "-" + i }) }).then((r) => r.status);
    for (let i = 0; i < 20; i++) assert.strictEqual(await regAs("203.0.113.5", i), 201);
    assert.strictEqual(await regAs("203.0.113.5", 20), 429, "la misma IP real se limita");
    assert.strictEqual(await regAs("198.51.100.7", 0), 201, "otra IP real no queda bloqueada");
    srv.closeAllConnections(); await new Promise((r) => srv.close(r)); db2.close();
  });
  await test("cuenta de demostración: se crea una vez con la contraseña de la variable de entorno", async () => {
    const db2 = openDb(":memory:"), srv = createApp(db2, { secureCookies: false });
    assert.strictEqual(await srv.services.ensureDemoAccount("demo@jiaknoki.app", "presentacion-escolar-2026"), true);
    assert.strictEqual(await srv.services.ensureDemoAccount("demo@jiaknoki.app", "presentacion-escolar-2026"), false);
    assert.strictEqual(await srv.services.ensureDemoAccount("demo@jiaknoki.app", ""), false);
    assert.ok((await srv.services.login({ email: "demo@jiaknoki.app", password: "presentacion-escolar-2026" }, "x")).token);
    db2.close();
  });
  await test("app instalable: manifiesto, íconos y service worker con tipos correctos", async () => {
    const m = await fetch(e.base + "/manifest.webmanifest"); assert.strictEqual(m.status, 200); assert.match(m.headers.get("content-type"), /manifest\+json/);
    const j = await m.json(); assert.strictEqual(j.display, "standalone"); assert.ok(j.icons.some((i) => i.purpose === "maskable"));
    for (const ic of j.icons) { const r = await fetch(e.base + ic.src); assert.strictEqual(r.status, 200, ic.src); assert.strictEqual(r.headers.get("content-type"), "image/png"); }
    const sw = await fetch(e.base + "/sw.js"); assert.strictEqual(sw.status, 200); assert.strictEqual(sw.headers.get("cache-control"), "no-cache");
    assert.match(await sw.text(), /pathname\.startsWith\("\/api\/"\)/, "el service worker excluye /api/");
  });
  await e.close();

  console.log("Persistencia real en disco");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "jn-")), "jiak-noki.db");
  await test("progreso, ratings, historial y logros sobreviven a cerrar sesión y reiniciar el servidor", async () => {
    let e1 = await env({ file }), c = await reg(e1, 1, "Persistente");
    const { result } = await play(e1, c, 7), before = (await c.get("/api/me")).body, hist1 = (await c.get("/api/me/history")).body;
    await c.post("/api/auth/logout"); assert.strictEqual((await c.get("/api/me")).status, 401);
    await e1.close();                                                      // el servidor y la BD se cierran por completo
    const e2 = await env({ file }), c2 = new Client(e2.base);
    assert.strictEqual((await c2.post("/api/auth/login", { email: "user1@example.com", password: PW })).status, 200);
    const after = (await c2.get("/api/me")).body, hist2 = (await c2.get("/api/me/history")).body;
    assert.deepStrictEqual(after.xp, before.xp); assert.deepStrictEqual(after.ratings, before.ratings); assert.deepStrictEqual(after.achievements, before.achievements);
    assert.deepStrictEqual(after.streak, before.streak); assert.deepStrictEqual(hist2, hist1); assert.strictEqual(after.ratings[0].rating, result.rating.after);
    const dup = await c2.post("/api/rounds/" + result.rounds /* sin uso */ + "x/complete"); assert.ok([404].includes(dup.status));
    await e2.close();
  });

  console.log("\n" + n + " pruebas correctas, " + failed + " fallidas");
  process.exit(failed ? 1 : 0);
})();
