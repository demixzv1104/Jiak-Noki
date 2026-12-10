"use strict";
const crypto = require("crypto");
const eng = require("../engine/progress-engine.js");
const { tx } = require("./db.js");
const S = require("./security.js");
const ratingStore = require("./ratingStore.js");
const xpStore = require("./xpStore.js");
const { HttpError } = S;
const { MODALITIES } = require("./modalities.js");

const band = (d) => (d < 1000 ? "Básica" : d < 1200 ? "Media" : "Alta");
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rnd = (a) => a[Math.floor(Math.random() * a.length)];
const isUnique = (e) => /UNIQUE/i.test(String(e && e.message));

function seasonBounds(id) {
  let m = /^(\d{4})-(\d{2})$/.exec(id), q = /^(\d{4})-Q([1-4])$/.exec(id), y, a, b;
  if (m) { y = +m[1]; a = +m[2]; b = a; } else if (q) { y = +q[1]; a = (+q[2] - 1) * 3 + 1; b = a + 2; } else throw new Error("Temporada inválida");
  return { startsOn: new Date(Date.UTC(y, a - 1, 1)).toISOString().slice(0, 10), endsOn: new Date(Date.UTC(y, b, 0)).toISOString().slice(0, 10) };
}

function createServices(db, opts = {}) {
  const cfg = eng.mergeConfig(opts.config);
  const now = opts.now || (() => new Date());
  const iso = () => now().toISOString();
  const roundLen = opts.roundLength || 8, ttlMs = opts.roundTtlMs || 30 * 60e3, sessionMs = opts.sessionTtlMs || 7 * 864e5;
  const limiter = opts.limiter || new S.RateLimiter(() => now().getTime());

  /* ===================== Cuentas ===================== */
  async function register(input) {
    const d = S.strict(input, { email: S.V.email, password: S.V.password, displayName: S.V.displayName, avatarKey: S.V.avatar });
    if (!d.email || !d.password || !d.displayName) throw S.bad("Faltan datos");
    if (d.password.toLowerCase().includes(d.email.split("@")[0]) && d.email.split("@")[0].length >= 4) throw S.bad("La contraseña no debe contener tu correo");
    const hash = await S.hashPassword(d.password), at = iso();
    try {
      return tx(db, () => {
        const id = Number(db.prepare("INSERT INTO users(email,password_hash,created_at) VALUES(?,?,?)").run(d.email, hash, at).lastInsertRowid);
        db.prepare("INSERT INTO profiles(user_id,display_name,avatar_key,created_at,updated_at) VALUES(?,?,?,?,?)").run(id, d.displayName, d.avatarKey || "venado", at, at);
        db.prepare("INSERT INTO xp_accounts(user_id,total_xp,level,updated_at) VALUES(?,0,1,?)").run(id, at);
        db.prepare("INSERT INTO streaks(user_id,current,best,last_day) VALUES(?,0,0,NULL)").run(id);
        return { userId: id };
      });
    } catch (e) { if (isUnique(e)) throw new HttpError(409, "Ese correo o nombre no está disponible", "conflict"); throw e; }
  }

  async function login(input, ip) {
    const d = S.strict(input, { email: S.V.email, password: S.V.loginPassword });
    if (!d.email || !d.password) throw S.bad("Credenciales inválidas");
    const key = (ip || "?") + ":" + d.email;
    if (limiter.blocked(key, 5)) throw new HttpError(429, "Demasiados intentos. Intenta más tarde", "rate_limited");
    const u = db.prepare("SELECT id, password_hash, status FROM users WHERE email=?").get(d.email);
    const ok = await S.verifyPassword(d.password, u ? u.password_hash : await S.dummyHash());
    if (!u || !ok || u.status !== "active") { limiter.hit(key, 5, 15 * 60e3); throw new HttpError(401, "Credenciales inválidas", "unauthorized"); }
    limiter.clear(key);
    const token = S.newToken(), at = now(), exp = new Date(at.getTime() + sessionMs).toISOString();
    db.prepare("INSERT INTO sessions(user_id,token_hash,created_at,expires_at) VALUES(?,?,?,?)").run(u.id, S.hashToken(token), at.toISOString(), exp);
    return { token, expiresAt: exp, userId: u.id };
  }
  const logout = (token) => { if (token) db.prepare("UPDATE sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL").run(iso(), S.hashToken(token)); };
  function authenticate(token) {
    if (!token || typeof token !== "string" || token.length > 100) return null;
    const r = db.prepare(`SELECT s.user_id AS userId FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND u.status='active'`).get(S.hashToken(token), iso());
    return r || null;
  }

  // Cuenta de demostración opcional (para presentaciones). La contraseña llega por variable de entorno, nunca en el código.
  async function ensureDemoAccount(email, password) {
    if (!email || !password) return false;
    if (db.prepare("SELECT 1 FROM users WHERE email=?").get(String(email).toLowerCase())) return false;
    await register({ email, password, displayName: "Cuenta demo", avatarKey: "venado" });
    return true;
  }

  /* ===================== Perfil y progreso ===================== */
  function updateProfile(userId, input) {
    const d = S.strict(input, { displayName: S.V.displayName, avatarKey: S.V.avatar });
    if (!Object.keys(d).length) throw S.bad("Nada que actualizar");
    try {
      db.prepare("UPDATE profiles SET display_name=COALESCE(?,display_name), avatar_key=COALESCE(?,avatar_key), updated_at=? WHERE user_id=?")
        .run(d.displayName || null, d.avatarKey || null, iso(), userId);
    } catch (e) { if (isUnique(e)) throw new HttpError(409, "Ese nombre no está disponible", "conflict"); throw e; }
    return getMe(userId).profile;
  }
  function getMe(userId) {
    const u = db.prepare("SELECT u.email, p.display_name AS displayName, p.avatar_key AS avatarKey, u.created_at AS createdAt FROM users u JOIN profiles p ON p.user_id=u.id WHERE u.id=?").get(userId);
    const acc = xpStore.getAccount(db, userId), lv = eng.levelInfo(acc.total, cfg), st = xpStore.getStreak(db, userId);
    return {
      account: { email: u.email, createdAt: u.createdAt },
      profile: { displayName: u.displayName, avatarKey: u.avatarKey },
      xp: { total: acc.total, level: lv.level, xpIntoLevel: lv.xpIntoLevel, xpForNext: lv.xpForNext },
      streak: st,
      achievements: xpStore.getAchievements(db, userId).map((a) => ({ id: a.id, label: (cfg.achievements[a.id] || {}).label || a.id, at: a.at })),
      achievementCatalog: Object.entries(cfg.achievements).map(([id, a]) => ({ id, label: a.label, xp: a.xp })),
      ratings: ratingStore.listStats(db, userId),   // un rating independiente por modalidad
      seasons: db.prepare("SELECT season_id AS season, modality_id AS modality, final_rating AS finalRating, rank, rounds FROM season_results WHERE user_id=? ORDER BY season_id DESC").all(userId)
    };
  }
  const getHistory = (userId, q) => ({
    rounds: ratingStore.history(db, userId, q.modality, q.limit || 20),
    xpEvents: xpStore.recentEvents(db, userId, q.limit || 20)
  });

  /* ===================== Rondas (autoridad del servidor) =====================
     Tipos: 'choice' (vocabulario, auditivo, expresiones), 'memory' (memorama), 'writing' (escritura).
     El servidor guarda las respuestas correctas; el navegador solo recibe lo necesario para jugar. */
  function modDef(m) {
    const def = MODALITIES[m], r = db.prepare("SELECT id FROM modalities WHERE id=? AND active=1").get(m);
    if (!def || !r) throw new HttpError(400, "Modalidad no disponible", "validation");
    return def;
  }
  const bankItems = (bank) => db.prepare("SELECT id, label, meaning, difficulty, media FROM content_items WHERE modality_id=?").all(bank);
  const nearest = (items, target) => items.slice().sort((a, b) => Math.abs(a.difficulty - target) - Math.abs(b.difficulty - target));
  // Elige n elementos distintos cercanos al rating (aleatorio entre los 3 más cercanos en cada paso).
  function pickItems(items, rating, n) {
    const used = new Set(), out = [];
    for (let i = 0; i < n; i++) {
      const pool = nearest(items.filter((x) => !used.has(x.id)), rating);
      if (!pool.length) break;
      const it = rnd(pool.slice(0, 3)); used.add(it.id); out.push(it);
    }
    return out;
  }
  const loadChallenges = (id) => db.prepare(`SELECT c.position, c.options_json, c.correct_content_id, c.chosen_content_id, c.is_correct, c.difficulty, c.answered_at, c.answer_text,
      i.label, i.meaning, i.media FROM round_challenges c JOIN content_items i ON i.id=c.content_id WHERE c.round_id=? ORDER BY c.position`).all(id);
  const roundState = (r) => (r.state_json ? JSON.parse(r.state_json) : {});

  function publicRound(r, chs) {
    const def = MODALITIES[r.modality_id], base = { roundId: r.id, modality: r.modality_id, type: def.type, expiresAt: r.expires_at, demo: true };
    if (def.type === "memory") {
      const st = roundState(r);
      return { ...base, pairs: st.pairs, attempts: st.attempts, maxAttempts: st.maxAttempts, total: st.pairs,
        matched: chs.filter((c) => c.is_correct === 1).length / 2,
        pending: st.pending === null || st.pending === undefined ? null : { position: st.pending, text: cardText(chs[st.pending]) },
        cards: chs.map((c) => ({ position: c.position, matched: c.is_correct === 1, text: c.is_correct === 1 ? cardText(c) : null })) };
    }
    return { ...base, total: chs.length, challenges: chs.map((c) => {
      const answered = c.answered_at !== null, out = { position: c.position, band: band(c.difficulty), answered, isCorrect: answered ? !!c.is_correct : null };
      if (def.type === "choice") {
        out.options = JSON.parse(c.options_json); out.chosen = c.chosen_content_id;
        if (def.bank === "auditivo") { out.media = c.media; out.transcript = c.label; out.prompt = null; } else out.prompt = c.label;
        if (answered) out.correctOptionId = c.correct_content_id;
      } else {                                              // writing (demo: se escribe el significado de la palabra demo)
        out.prompt = c.label; out.answerText = c.answer_text;
        if (answered) out.expected = c.meaning;
      }
      return out;
    }) };
  }
  const cardText = (c) => (JSON.parse(c.options_json).side === "word" ? c.label : c.meaning);

  function ownRound(userId, roundId) {     // la ronda de otro usuario responde igual que una inexistente
    const r = db.prepare("SELECT * FROM rounds WHERE id=? AND user_id=?").get(roundId, userId);
    if (!r) throw new HttpError(404, "Ronda no encontrada", "not_found");
    return r;
  }
  function expireIfNeeded(r) {
    if (r.status === "in_progress" && r.expires_at <= iso()) { db.prepare("UPDATE rounds SET status='expired' WHERE id=? AND status='in_progress'").run(r.id); r.status = "expired"; }
    return r;
  }
  // El vencimiento se guarda FUERA de la transacción de la operación: si esta falla (410), el estado 'expired' no se revierte.
  const expireStale = (userId, roundId) => db.prepare("UPDATE rounds SET status='expired' WHERE id=? AND user_id=? AND status='in_progress' AND expires_at<=?").run(roundId, userId, iso());
  function openForAnswers(r) {
    expireIfNeeded(r);
    if (r.status === "expired") throw new HttpError(410, "La ronda venció", "expired");
    if (r.status !== "in_progress") throw new HttpError(409, "La ronda ya no admite respuestas", "conflict");
  }

  // Partidas incompletas: iniciar otra ronda de la misma modalidad marca la anterior como 'abandoned';
  // si pasan 30 min queda 'expired'. Ninguna de las dos modifica rating ni XP. Una ronda abierta se puede reanudar.
  function startRound(userId, modality) {
    const def = modDef(modality);
    const rt = ratingStore.get(db, userId, modality), rating = rt ? rt.rating : cfg.rating.start;
    const items = bankItems(def.bank), n = def.type === "memory" ? def.pairs : (opts.roundLength || def.length);
    const chosen = pickItems(items, rating, n);
    if (chosen.length < n) throw new HttpError(500, "Contenido insuficiente para esta modalidad", "server_error");
    let rows, state = null;
    if (def.type === "choice") {
      rows = chosen.map((it) => {
        const near = nearest(items.filter((x) => x.id !== it.id && x.meaning !== it.meaning), it.difficulty).slice(0, 8);
        return { it, options: shuffle([it, ...shuffle(near).slice(0, 3)]).map((o) => ({ id: o.id, text: o.meaning })) };
      });
    } else if (def.type === "writing") {
      rows = chosen.map((it) => ({ it, options: [] }));
    } else {
      rows = shuffle(chosen.flatMap((it) => [{ it, options: { side: "word" } }, { it, options: { side: "meaning" } }]));
      state = { pairs: n, attempts: 0, maxAttempts: n * def.maxAttemptsFactor, pending: null };
    }
    const id = crypto.randomUUID(), at = now();
    return tx(db, () => {
      db.prepare("UPDATE rounds SET status='abandoned' WHERE user_id=? AND modality_id=? AND status='in_progress'").run(userId, modality);
      db.prepare("INSERT INTO rounds(id,user_id,modality_id,status,started_at,expires_at,state_json) VALUES(?,?,?,'in_progress',?,?,?)")
        .run(id, userId, modality, at.toISOString(), new Date(at.getTime() + ttlMs).toISOString(), state ? JSON.stringify(state) : null);
      const ins = db.prepare("INSERT INTO round_challenges(round_id,position,content_id,difficulty,options_json,correct_content_id) VALUES(?,?,?,?,?,?)");
      rows.forEach((r, i) => ins.run(id, i, r.it.id, r.it.difficulty, JSON.stringify(r.options), r.it.id));
      return publicRound(db.prepare("SELECT * FROM rounds WHERE id=?").get(id), loadChallenges(id));
    });
  }
  function currentRound(userId, modality) {
    modDef(modality);
    const r = db.prepare("SELECT * FROM rounds WHERE user_id=? AND modality_id=? AND status='in_progress'").get(userId, modality);
    if (!r || expireIfNeeded(r).status !== "in_progress") return null;
    return publicRound(r, loadChallenges(r.id));
  }

  const norm = (t) => String(t).normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
  const stripAccents = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");
  // Escritura: mayúsculas y espacios extra no cuentan; acentos y letras sí. Sin puntos parciales.
  function checkWriting(input, expected) {
    const a = norm(input), b = norm(expected);
    if (a === b) return { ok: true, hint: null };
    if (stripAccents(a) === stripAccents(b)) return { ok: false, hint: "accents" };
    if (!a) return { ok: false, hint: "empty" };
    return { ok: false, hint: Math.abs(a.length - b.length) <= 1 && levenshtein(a, b) <= 2 ? "close" : "different" };
  }
  function levenshtein(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }

  function answer(userId, roundId, input) {
    expireStale(userId, roundId);
    return tx(db, () => {
      const r = ownRound(userId, roundId), def = MODALITIES[r.modality_id];
      openForAnswers(r);
      const at = iso();
      if (def.type === "memory") return answerMemory(r, S.strict(input, { position: S.V.int(0, 99) }), at);
      const d = def.type === "choice" ? S.strict(input, { position: S.V.int(0, 99), optionId: S.V.int(1, 1e9) })
        : S.strict(input, { position: S.V.int(0, 99), text: S.V.answerText });
      if (d.position === undefined || (def.type === "choice" ? d.optionId === undefined : d.text === undefined)) throw S.bad("Faltan datos");
      const c = db.prepare("SELECT c.*, i.meaning FROM round_challenges c JOIN content_items i ON i.id=c.content_id WHERE c.round_id=? AND c.position=?").get(roundId, d.position);
      if (!c) throw S.bad("Posición inexistente");
      if (c.answered_at !== null) throw new HttpError(409, "Ese desafío ya fue respondido", "conflict");
      if (def.type === "choice") {
        if (!JSON.parse(c.options_json).some((o) => o.id === d.optionId)) throw S.bad("Opción inexistente");
        const ok = d.optionId === c.correct_content_id ? 1 : 0;
        db.prepare("UPDATE round_challenges SET chosen_content_id=?, is_correct=?, answered_at=? WHERE round_id=? AND position=?").run(d.optionId, ok, at, roundId, d.position);
        return { position: d.position, isCorrect: !!ok, correctOptionId: c.correct_content_id };
      }
      const res = checkWriting(d.text, c.meaning);
      db.prepare("UPDATE round_challenges SET answer_text=?, is_correct=?, answered_at=? WHERE round_id=? AND position=?").run(d.text, res.ok ? 1 : 0, at, roundId, d.position);
      return { position: d.position, isCorrect: res.ok, expected: c.meaning, hint: res.hint };
    });
  }
  // Memorama: voltear una carta. Primera carta → se muestra; segunda → cuenta un intento y se compara.
  function answerMemory(r, d, at) {
    if (d.position === undefined) throw S.bad("Faltan datos");
    const st = roundState(r), chs = loadChallenges(r.id), c = chs[d.position];
    if (!c) throw S.bad("Posición inexistente");
    if (c.is_correct === 1) throw new HttpError(409, "Esa carta ya está emparejada", "conflict");
    if (st.attempts >= st.maxAttempts) throw new HttpError(409, "Se agotaron los intentos", "conflict");
    const save = () => db.prepare("UPDATE rounds SET state_json=? WHERE id=?").run(JSON.stringify(st), r.id);
    if (st.pending === null) { st.pending = d.position; save(); return { position: d.position, text: cardText(c), first: true, attempts: st.attempts, maxAttempts: st.maxAttempts }; }
    if (st.pending === d.position) throw S.bad("Elige una carta distinta");
    const p = chs[st.pending], match = p.correct_content_id === c.correct_content_id;
    st.attempts++; const prev = st.pending; st.pending = null; save();
    if (match) db.prepare("UPDATE round_challenges SET is_correct=1, answered_at=? WHERE round_id=? AND position IN (?,?)").run(at, r.id, prev, d.position);
    const matched = chs.filter((x) => x.is_correct === 1).length / 2 + (match ? 1 : 0);
    return { position: d.position, text: cardText(c), first: false, previous: { position: prev, text: cardText(p) }, match, attempts: st.attempts, maxAttempts: st.maxAttempts,
      matched, finished: matched === st.pairs || st.attempts >= st.maxAttempts };
  }

  // El servidor calcula todo con SUS datos; el cuerpo de la petición se ignora.
  function complete(userId, roundId) {
    expireStale(userId, roundId);
    return tx(db, () => {
      const r = expireIfNeeded(ownRound(userId, roundId)), def = MODALITIES[r.modality_id];
      if (r.status === "completed") return { ...JSON.parse(r.result_json), duplicate: true };     // idempotente
      if (r.status === "expired") throw new HttpError(410, "La ronda venció y no modifica rating ni XP", "expired");
      if (r.status !== "in_progress") throw new HttpError(409, "La ronda fue abandonada y no modifica rating ni XP", "conflict");
      const chs = db.prepare("SELECT difficulty, is_correct, answered_at FROM round_challenges WHERE round_id=? ORDER BY position").all(roundId);
      const at = now(), atIso = at.toISOString(), day = atIso.slice(0, 10), m = r.modality_id;
      const round = { id: roundId, modality: m, at: atIso, day };
      if (def.type === "memory") {
        const st = roundState(r), matched = chs.filter((c) => c.is_correct === 1).length / 2;
        if (matched < st.pairs && st.attempts < st.maxAttempts) throw new HttpError(409, "Faltan parejas por encontrar", "incomplete");
        round.board = { pairs: st.pairs, matched, attempts: st.attempts, maxAttempts: st.maxAttempts, difficulty: chs.reduce((a, c) => a + c.difficulty, 0) / chs.length };
      } else {
        const pending = chs.filter((c) => c.answered_at === null).length;
        if (pending) throw new HttpError(409, "Faltan " + pending + " respuestas", "incomplete");
        round.results = chs.map((c) => ({ difficulty: c.difficulty, correct: c.is_correct === 1 }));
      }
      const state = eng.createState(String(userId));                // estado reconstruido desde la BD
      const rt = ratingStore.get(db, userId, m);
      if (rt) state.ratings[m] = { rating: rt.rating, rounds: rt.rounds, peak: rt.peak, history: [] };
      state.xp.total = xpStore.getAccount(db, userId).total;
      state.streak = xpStore.getStreak(db, userId);
      state.daily = { day, rounds: xpStore.getDailyRounds(db, userId, day) };
      xpStore.getAchievements(db, userId).forEach((a) => { state.achievements[a.id] = a.at; });
      state.stats.rounds = xpStore.countCompletedRounds(db, userId);
      const res = eng.processRound(state, round, opts.config).result;
      // Escrituras separadas: cada módulo toca solo sus tablas.
      ratingStore.applyRound(db, { userId, modality: m, roundId, seasonId: res.season, at: atIso, rating: res.rating, score: res.score });
      xpStore.applyRound(db, { userId, roundId, at: atIso, day, events: res.xp.events, level: res.xp.level.level, streak: res.streak, achievements: res.achievements });
      const b = seasonBounds(res.season);
      db.prepare("INSERT OR IGNORE INTO seasons(id,starts_on,ends_on) VALUES(?,?,?)").run(res.season, b.startsOn, b.endsOn);
      if (def.type === "memory") res.board = { attempts: round.board.attempts, maxAttempts: round.board.maxAttempts };
      db.prepare("UPDATE rounds SET status='completed', completed_at=?, season_id=?, correct=?, total=?, result_json=? WHERE id=?")
        .run(atIso, res.season, res.score.correct, res.score.total, JSON.stringify(res), roundId);
      return { ...res, duplicate: false };
    });
  }

  /* ===================== Clasificaciones y temporadas ===================== */
  // Si hay menos de 'demoMin' jugadores reales, se añaden filas de demostración marcadas (demo: true), nunca guardadas en la BD.
  const DEMO_NAMES = ["Jugador demo 1", "Jugador demo 2", "Jugador demo 3", "Jugador demo 4", "Jugador demo 5"];
  const DEMO_RATINGS = [1180, 1090, 1010, 940, 860];
  function leaderboard(userId, { modality, season }) {
    modDef(modality);
    const sid = season || eng.seasonOf(iso().slice(0, 10), cfg);
    if (!/^\d{4}-(\d{2}|Q[1-4])$/.test(sid)) throw S.bad("Temporada inválida");
    const all = ratingStore.standings(db, modality, sid), mine = userId ? db.prepare("SELECT display_name d FROM profiles WHERE user_id=?").get(userId) : null;
    const strip = ({ _uid, ...r }) => r;                      // sin ids internos ni correos
    let rows = all.map((r) => ({ ...strip(r), demo: false, me: !!mine && r.displayName === mine.d }));
    const demoMin = opts.demoLeaderboard === false ? 0 : (opts.demoMin || 5), realCount = rows.length;
    if (realCount < demoMin) {
      DEMO_NAMES.slice(0, demoMin - realCount).forEach((name, i) => rows.push({ displayName: name, avatarKey: "demo", rating: DEMO_RATINGS[i], rounds: 0, demo: true, me: false }));
      rows.sort((a, b) => b.rating - a.rating || Number(a.demo) - Number(b.demo));
    }
    rows = rows.map((r, i) => ({ ...r, rank: i + 1 }));
    return { modality, season: sid, realCount, demoCount: rows.length - realCount, entries: rows.slice(0, 20), me: rows.find((r) => r.me) || null };
  }
  // Temporadas con actividad en una modalidad + resultados históricos del usuario.
  function seasons(userId, modality) {
    modDef(modality);
    const current = eng.seasonOf(iso().slice(0, 10), cfg);
    const ids = db.prepare("SELECT DISTINCT season_id s FROM rating_history WHERE modality_id=? UNION SELECT id FROM seasons WHERE closed_at IS NOT NULL ORDER BY 1 DESC").all(modality).map((x) => x.s);
    if (!ids.includes(current)) ids.unshift(current);
    const mine = db.prepare("SELECT season_id AS season, final_rating AS finalRating, rank, rounds FROM season_results WHERE user_id=? AND modality_id=?").all(userId, modality);
    return { modality, current, seasons: ids.map((id) => {
      const closed = db.prepare("SELECT closed_at FROM seasons WHERE id=?").get(id), my = mine.find((x) => x.season === id) || null;
      const live = !my ? ratingStore.seasonSummary(db, userId, modality, id) : null;
      return { id, closed: !!(closed && closed.closed_at), mine: my || live };
    }) };
  }
  // Estadísticas de rating de una modalidad (separadas de XP y nivel).
  function stats(userId, modality) {
    modDef(modality);
    return { modality, ...(ratingStore.stats(db, userId, modality) || { rating: cfg.rating.start, rounds: 0, peak: cfg.rating.start, accuracy: 0, wins: 0, losses: 0, draws: 0, unplayed: true }),
      evolution: ratingStore.evolution(db, userId, modality, 30) };
  }
  // Cierra una temporada guardando su clasificación final. NO reinicia ratings. Idempotente. No se expone por HTTP.
  function closeSeason(seasonId) {
    const b = seasonBounds(seasonId);
    return tx(db, () => {
      db.prepare("INSERT OR IGNORE INTO seasons(id,starts_on,ends_on) VALUES(?,?,?)").run(seasonId, b.startsOn, b.endsOn);
      if (db.prepare("SELECT closed_at FROM seasons WHERE id=?").get(seasonId).closed_at) return false;
      const ins = db.prepare("INSERT INTO season_results(season_id,modality_id,user_id,final_rating,rank,rounds) VALUES(?,?,?,?,?,?)");
      db.prepare("SELECT id FROM modalities").all().forEach((m) => ratingStore.standings(db, m.id, seasonId).forEach((r) => ins.run(seasonId, m.id, r._uid, r.rating, r.rank, r.rounds)));
      db.prepare("UPDATE seasons SET closed_at=? WHERE id=?").run(iso(), seasonId);
      return true;
    });
  }
  return { cfg, ensureDemoAccount, register, login, logout, authenticate, getMe, updateProfile, getHistory, startRound, currentRound, answer, complete, leaderboard, seasons, stats, closeSeason, limiter, modalities: () => Object.entries(MODALITIES).map(([id, m]) => ({ id, label: m.label, type: m.type })) };
}
module.exports = { createServices };
