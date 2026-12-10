"use strict";
const crypto = require("crypto");
const eng = require("../engine/progress-engine.js");
const { tx } = require("./db.js");
const S = require("./security.js");
const ratingStore = require("./ratingStore.js");
const xpStore = require("./xpStore.js");
const { HttpError } = S;
const { MODALITIES, APPROVED, STATUSES } = require("./modalities.js");
const learningStore = require("./learningStore.js");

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
      account: { email: u.email, createdAt: u.createdAt, role: (db.prepare("SELECT role FROM users WHERE id=?").get(userId) || {}).role || "learner" },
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
     Contenido: banco central 'lexico' (solo entradas aprobadas). Si no alcanza, contenido de demostración marcado.
     El servidor guarda las respuestas correctas; el navegador solo recibe lo necesario para jugar. */
  function modDef(m) {
    const def = MODALITIES[m], r = db.prepare("SELECT id FROM modalities WHERE id=? AND active=1").get(m);
    if (!def || !r) throw new HttpError(400, "Modalidad no disponible", "validation");
    return def;
  }
  const ITEM_COLS = "id, label, meaning, difficulty, media, modality_id AS bank, entry_key AS key, kind, lesson_id AS lesson, audio_url AS audioUrl, audio_status AS audioStatus, image_key AS image";
  const bankItems = (bank) => db.prepare("SELECT " + ITEM_COLS + " FROM content_items WHERE modality_id=?").all(bank);
  const approvedItems = () => db.prepare("SELECT " + ITEM_COLS + " FROM content_items WHERE modality_id='lexico' AND status IN (" + APPROVED.map(() => "?").join(",") + ")").all(...APPROVED);
  const nearest = (items, target) => items.slice().sort((a, b) => Math.abs(a.difficulty - target) - Math.abs(b.difficulty - target));
  // Dos significados «se traslapan» si comparten una palabra significativa (p. ej. «niño, hijo» y «bebé, niño»): no pueden ser opciones juntas.
  const tokens = (m) => new Set(String(m).toLocaleLowerCase("es").split(/[^a-záéíóúüñ]+/).filter((t) => t.length >= 4));
  const overlaps = (a, b) => { const tb = tokens(b.meaning); for (const t of tokens(a.meaning)) if (tb.has(t)) return true; return a.label === b.label; };
  // Elige n elementos distintos cercanos al rating (aleatorio entre los 3 más cercanos), sin significados que se traslapen.
  function pickItems(items, rating, n, already) {
    const out = (already || []).slice();
    while (out.length < n) {
      const pool = nearest(items.filter((x) => !out.some((o) => o.id === x.id || overlaps(o, x))), rating);
      if (!pool.length) break;
      out.push(rnd(pool.slice(0, 3)));
    }
    return out;
  }
  function poolFor(def, lexOnly) {
    let lex = approvedItems().filter((x) => (lexOnly ? true : def.kinds.includes(x.kind)));
    if (def.requiresAudio) lex = lex.filter((x) => x.audioUrl && x.audioStatus === "autorizado");     // solo grabaciones con autorización de uso
    return lex;
  }
  const loadChallenges = (id) => db.prepare(`SELECT c.position, c.options_json, c.correct_content_id, c.chosen_content_id, c.is_correct, c.difficulty, c.answered_at, c.answer_text,
      i.label, i.meaning, i.media, i.modality_id AS bank, i.entry_key AS key, i.variants_json, i.pos, i.context, i.notes, i.status, i.sources_json, i.audio_url, i.kind, i.image_key
      FROM round_challenges c JOIN content_items i ON i.id=c.content_id WHERE c.round_id=? ORDER BY c.position`).all(id);
  const roundState = (r) => (r.state_json ? JSON.parse(r.state_json) : {});
  const variantsOf = (c) => (c.variants_json ? JSON.parse(c.variants_json) : []);
  // Información que se muestra DESPUÉS de responder (escritura, significado, contexto, estado y fuente).
  const entryInfo = (c) => (c.bank !== "lexico" ? null : { key: c.key, word: c.label, variants: variantsOf(c), meaning: c.meaning, pos: c.pos, context: c.context, notes: c.notes,
    status: c.status, sources: c.sources_json ? JSON.parse(c.sources_json) : [], audio: c.audio_url ? { url: c.audio_url } : null });
  const cardText = (c) => (JSON.parse(c.options_json).side === "word" ? c.label : c.meaning);

  function publicRound(r, chs) {
    const def = MODALITIES[r.modality_id], lex = chs.length > 0 && chs[0].bank === "lexico";
    const base = { roundId: r.id, modality: r.modality_id, type: def.type, expiresAt: r.expires_at, demo: !lex, content: lex ? "lexico" : "demo", lessonId: r.lesson_id || null, review: !!r.review };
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
        if (def.requiresAudio) { out.media = lex ? "audio:" + c.audio_url : c.media; out.transcript = c.label; out.prompt = null; } else out.prompt = c.label;
        if (answered) { out.correctOptionId = c.correct_content_id; out.info = entryInfo(c); }
      } else if (lex) {                                     // escritura real: se muestra el significado y se escribe la palabra en Jiak noki
        out.prompt = c.meaning; out.answerText = c.answer_text; out.direction = "es-yaq";
        if (answered) { out.expected = c.label; out.accepted = [c.label, ...variantsOf(c)]; out.info = entryInfo(c); }
      } else {                                              // escritura demo: se escribe el significado de la palabra demo
        out.prompt = c.label; out.answerText = c.answer_text; out.direction = "demo";
        if (answered) out.expected = c.meaning;
      }
      return out;
    }) };
  }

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

  // Selección de retos: lección (sus palabras), repaso (las que toca repasar) o juego libre (repaso pendiente + dificultad adaptativa).
  function chooseTargets(def, userId, rating, { lesson, review }) {
    const want = def.type === "memory" ? def.pairs : (opts.roundLength || def.length), min = def.type === "memory" ? def.minPairs : def.minLength;
    const all = poolFor(def, !!lesson), byId = new Map(all.map((x) => [x.id, x]));
    if (all.length >= min) {
      let first = [];
      if (lesson) first = shuffle(all.filter((x) => x.lesson === lesson.id));
      const due = learningStore.dueIds(db, userId, iso(), 50).map((id) => byId.get(id)).filter(Boolean).filter((x) => !lesson || x.lesson === lesson.id);
      const dueTake = review ? due : due.slice(0, Math.ceil(want / 2));
      // Juego libre: también entran palabras que el usuario ya estudió (p. ej. en el Diccionario) y aún no domina.
      const studied = lesson || review ? [] : shuffle(learningStore.studiedIds(db, userId, 40).map((id) => byId.get(id)).filter(Boolean)).slice(0, Math.ceil(want / 3));
      const seed = [];
      for (const x of [...dueTake, ...studied, ...first]) if (seed.length < want && !seed.some((o) => o.id === x.id || overlaps(o, x))) seed.push(x);
      if (lesson && seed.length < min) throw new HttpError(409, "Esta lección todavía no tiene suficientes palabras aprobadas para evaluarse", "insufficient");
      if (review && !seed.length) throw new HttpError(409, "No tienes palabras pendientes de repaso por ahora", "nothing_due");
      const chosen = lesson ? seed : pickItems(all, rating, want, seed);
      if (chosen.length >= min) return { items: chosen, pool: lesson ? approvedItems() : all, source: "lexico" };
      if (lesson || review) throw new HttpError(409, "Contenido aprobado insuficiente", "insufficient");
    }
    if (lesson || review) throw new HttpError(409, "Contenido aprobado insuficiente para esta modalidad", "insufficient");
    const demo = bankItems(def.demoBank), chosen = pickItems(demo, rating, want);
    if (chosen.length < want) throw new HttpError(500, "Contenido insuficiente para esta modalidad", "server_error");
    return { items: chosen, pool: demo, source: "demo" };
  }

  // Partidas incompletas: iniciar otra ronda de la misma modalidad marca la anterior como 'abandoned';
  // si pasan 30 min queda 'expired'. Ninguna de las dos modifica rating ni XP. Una ronda abierta se puede reanudar.
  function startRound(userId, modality, extra) {
    const def = modDef(modality), x = extra || {};
    const lesson = x.lessonId ? lessonForRound(userId, x.lessonId, modality, !!x.review) : null;
    const rt = ratingStore.get(db, userId, modality), rating = rt ? rt.rating : cfg.rating.start;
    // Lecciones con palabras propias limitan los retos a esas palabras; las de práctica (Unidad 5) usan la selección normal o de repaso.
    const lessonSel = lesson && lesson.id ? lesson : null;
    const { items: chosen, pool } = chooseTargets(def, userId, rating, { lesson: lessonSel, review: !!x.review });
    const n = chosen.length;
    let rows, state = null;
    if (def.type === "choice") {
      rows = chosen.map((it) => {
        const near = nearest(pool.filter((o) => o.id !== it.id && !overlaps(o, it) && o.meaning !== it.meaning), it.difficulty).slice(0, 8);
        const opts3 = [];
        for (const o of shuffle(near)) if (opts3.length < 3 && !opts3.some((q) => overlaps(q, o))) opts3.push(o);
        return { it, options: shuffle([it, ...opts3]).map((o) => ({ id: o.id, text: o.meaning, image: o.image || null })) };
      });
    } else if (def.type === "writing") {
      rows = chosen.map((it) => ({ it, options: [] }));
    } else {
      rows = shuffle(chosen.flatMap((it) => [{ it, options: { side: "word" } }, { it, options: { side: "meaning" } }]));
      state = { pairs: n, attempts: 0, maxAttempts: n * def.maxAttemptsFactor, pending: null, wrong: [] };
    }
    const id = crypto.randomUUID(), at = now();
    return tx(db, () => {
      db.prepare("UPDATE rounds SET status='abandoned' WHERE user_id=? AND modality_id=? AND status='in_progress'").run(userId, modality);
      db.prepare("INSERT INTO rounds(id,user_id,modality_id,status,started_at,expires_at,state_json,lesson_id,review) VALUES(?,?,?,'in_progress',?,?,?,?,?)")
        .run(id, userId, modality, at.toISOString(), new Date(at.getTime() + ttlMs).toISOString(), state ? JSON.stringify(state) : null, lesson ? lesson.lessonId : null, x.review ? 1 : 0);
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
  // Escritura demo: mayúsculas y espacios extra no cuentan; acentos y letras sí. Sin puntos parciales.
  function checkWriting(input, expected) {
    const a = norm(input), b = norm(expected);
    if (a === b) return { ok: true, hint: null };
    if (stripAccents(a) === stripAccents(b)) return { ok: false, hint: "accents" };
    if (!a) return { ok: false, hint: "empty" };
    return { ok: false, hint: Math.abs(a.length - b.length) <= 1 && levenshtein(a, b) <= 2 ? "close" : "different" };
  }
  // Escritura en Jiak noki (norma INALI): el saltillo puede escribirse ' o ’ (mismo signo); mayúsculas y signos ¿? ¡! no cuentan.
  // Solo se aceptan las formas registradas en las fuentes. Pistas: saltillo, vocales largas o letras.
  const normYaq = (t) => norm(t).replace(/[’‘ʼ´`ʻ]/g, "'").replace(/[¿?¡!.,]/g, "").trim();
  const noGlottal = (t) => t.replace(/'/g, ""), shortV = (t) => t.replace(/([aeiou])\1+/g, "$1");
  function checkJiakNoki(input, accepted) {
    const a = normYaq(input), forms = accepted.map(normYaq);
    if (!a) return { ok: false, hint: "empty" };
    if (forms.includes(a)) return { ok: true, hint: null };
    if (forms.some((f) => noGlottal(f) === noGlottal(a))) return { ok: false, hint: "glottal" };
    if (forms.some((f) => shortV(f) === shortV(a))) return { ok: false, hint: "long_vowel" };
    return { ok: false, hint: forms.some((f) => levenshtein(a, f) <= 2) ? "close" : "different" };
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
      if (def.type === "memory") return answerMemory(userId, r, S.strict(input, { position: S.V.int(0, 99) }), at);
      const d = def.type === "choice" ? S.strict(input, { position: S.V.int(0, 99), optionId: S.V.int(1, 1e9) })
        : S.strict(input, { position: S.V.int(0, 99), text: S.V.answerText });
      if (d.position === undefined || (def.type === "choice" ? d.optionId === undefined : d.text === undefined)) throw S.bad("Faltan datos");
      const c = loadChallenges(roundId).find((x) => x.position === d.position);
      if (!c) throw S.bad("Posición inexistente");
      if (c.answered_at !== null) throw new HttpError(409, "Ese desafío ya fue respondido", "conflict");
      const lex = c.bank === "lexico";
      if (def.type === "choice") {
        if (!JSON.parse(c.options_json).some((o) => o.id === d.optionId)) throw S.bad("Opción inexistente");
        const ok = d.optionId === c.correct_content_id ? 1 : 0;
        db.prepare("UPDATE round_challenges SET chosen_content_id=?, is_correct=?, answered_at=? WHERE round_id=? AND position=?").run(d.optionId, ok, at, roundId, d.position);
        if (lex) learningStore.recordAnswer(db, userId, c.correct_content_id, !!ok, at);
        return { position: d.position, isCorrect: !!ok, correctOptionId: c.correct_content_id, info: entryInfo(c) };
      }
      const res = lex ? checkJiakNoki(d.text, [c.label, ...variantsOf(c)]) : checkWriting(d.text, c.meaning);
      db.prepare("UPDATE round_challenges SET answer_text=?, is_correct=?, answered_at=? WHERE round_id=? AND position=?").run(d.text, res.ok ? 1 : 0, at, roundId, d.position);
      if (lex) learningStore.recordAnswer(db, userId, c.correct_content_id, res.ok, at);
      return lex ? { position: d.position, isCorrect: res.ok, expected: c.label, accepted: [c.label, ...variantsOf(c)], hint: res.hint, info: entryInfo(c) }
        : { position: d.position, isCorrect: res.ok, expected: c.meaning, hint: res.hint };
    });
  }
  // Memorama: voltear una carta. Primera carta → se muestra; segunda → cuenta un intento y se compara.
  function answerMemory(userId, r, d, at) {
    if (d.position === undefined) throw S.bad("Faltan datos");
    const st = roundState(r), chs = loadChallenges(r.id), c = chs[d.position];
    if (!c) throw S.bad("Posición inexistente");
    if (c.is_correct === 1) throw new HttpError(409, "Esa carta ya está emparejada", "conflict");
    if (st.attempts >= st.maxAttempts) throw new HttpError(409, "Se agotaron los intentos", "conflict");
    st.wrong = st.wrong || [];
    const save = () => db.prepare("UPDATE rounds SET state_json=? WHERE id=?").run(JSON.stringify(st), r.id);
    if (st.pending === null) { st.pending = d.position; save(); return { position: d.position, text: cardText(c), first: true, attempts: st.attempts, maxAttempts: st.maxAttempts }; }
    if (st.pending === d.position) throw S.bad("Elige una carta distinta");
    const p = chs[st.pending], match = p.correct_content_id === c.correct_content_id, lex = c.bank === "lexico";
    st.attempts++; const prev = st.pending; st.pending = null;
    if (match) {
      db.prepare("UPDATE round_challenges SET is_correct=1, answered_at=? WHERE round_id=? AND position IN (?,?)").run(at, r.id, prev, d.position);
      if (lex) learningStore.recordAnswer(db, userId, c.correct_content_id, true, at);
    } else if (lex) {   // una confusión cuenta una sola vez por palabra y ronda
      for (const id of [p.correct_content_id, c.correct_content_id]) if (!st.wrong.includes(id)) { st.wrong.push(id); learningStore.recordAnswer(db, userId, id, false, at); }
    }
    save();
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
      const full = loadChallenges(roundId), chs = full;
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
      // Aprendizaje (independiente del rating): palabras para repasar y lección aprobada (≥ 60 %).
      const lexRound = full.length > 0 && full[0].bank === "lexico";
      if (lexRound) {
        const st = roundState(r), wrongIds = def.type === "memory" ? (st.wrong || []) : full.filter((c) => c.is_correct !== 1).map((c) => c.correct_content_id);
        const seen = new Set();
        res.toReview = full.filter((c) => wrongIds.includes(c.correct_content_id) && !seen.has(c.correct_content_id) && seen.add(c.correct_content_id))
          .map((c) => ({ key: c.key, word: c.label, meaning: c.meaning }));
      }
      if (r.lesson_id) {
        const passed = res.score.value >= LESSON_PASS;
        learningStore.recordLessonAttempt(db, userId, r.lesson_id, res.score.value, passed, roundId, atIso);
        res.lesson = { id: r.lesson_id, passed, threshold: LESSON_PASS };
      }
      res.content = lexRound ? "lexico" : "demo";
      db.prepare("UPDATE rounds SET status='completed', completed_at=?, season_id=?, correct=?, total=?, result_json=? WHERE id=?")
        .run(atIso, res.season, res.score.correct, res.score.total, JSON.stringify(res), roundId);
      return { ...res, duplicate: false };
    });
  }

  /* ===================== Curso «Aprender Jiak Noki» ===================== */
  const LESSON_PASS = 0.6;
  const COURSE = require("./content/curso.json");
  const SOURCES = Object.fromEntries(require("./content/lexico.json").fuentes.map((f) => [f.id, f]));
  const allLessons = () => COURSE.unidades.flatMap((u, ui) => u.lessons.map((l) => ({ ...l, unitId: u.id, unitIndex: ui })));
  const isAvailable = (l) => l.type !== "pendiente";
  function courseState(userId) {
    const prog = new Map(learningStore.lessonRows(db, userId).map((p) => [p.id, p]));
    const entryRows = db.prepare("SELECT lesson_id AS lesson, status FROM content_items WHERE modality_id='lexico' AND lesson_id IS NOT NULL").all();
    const units = COURSE.unidades.map((u, ui) => {
      const lessons = u.lessons.map((l) => {
        const ents = entryRows.filter((e) => e.lesson === l.id), p = prog.get(l.id) || null;
        return { id: l.id, title: l.title, type: l.type, intro: l.intro, available: isAvailable(l), pendingReason: l.pendingReason || null, evalModality: l.evalModality || null,
          words: ents.filter((e) => e.status !== "no_aprobado").length, approvedWords: ents.filter((e) => APPROVED.includes(e.status)).length,
          studied: !!(p && p.studiedAt), completed: !!(p && p.completedAt), bestScore: p ? p.bestScore : null, attempts: p ? p.attempts : 0 };
      });
      const avail = lessons.filter((l) => l.available);
      return { id: u.id, title: u.title, desc: u.desc, lessons, available: avail.length, completed: avail.filter((l) => l.completed).length };
    });
    // Unidad desbloqueada si es la primera o si se completaron todas las lecciones disponibles de la anterior.
    units.forEach((u, i) => { u.unlocked = i === 0 || (units[i - 1].unlocked && units[i - 1].completed >= units[i - 1].available); });
    const total = units.reduce((a, u) => a + u.available, 0), done = units.reduce((a, u) => a + u.completed, 0);
    return { units, lessonsAvailable: total, lessonsCompleted: done, percent: total ? done / total : 0 };
  }
  function findLesson(userId, lessonId) {
    if (typeof lessonId !== "string" || !/^[a-z0-9-]{2,40}$/.test(lessonId)) throw S.bad("Lección inválida");
    const l = allLessons().find((x) => x.id === lessonId);
    if (!l) throw new HttpError(404, "Lección no encontrada", "not_found");
    const st = courseState(userId), unit = st.units.find((u) => u.id === l.unitId);
    if (!unit.unlocked) throw new HttpError(403, "Completa la unidad anterior para desbloquear esta lección", "locked");
    return l;
  }
  function lessonForRound(userId, lessonId, modality, review) {
    const l = findLesson(userId, lessonId);
    if (!isAvailable(l)) throw new HttpError(409, "Esta lección está pendiente de contenido", "pending");
    const ok = l.evalModality === modality || (l.evalModality === "repaso" && modality === "vocabulario" && review);
    if (!ok) throw S.bad("Esta lección no se evalúa con esa modalidad");
    return { id: l.entries.length ? l.id : null, lessonId: l.id };
  }
  const entryPublic = (e, wp) => ({ key: e.entry_key, word: e.label, variants: e.variants_json ? JSON.parse(e.variants_json) : [], meaning: e.meaning, pos: e.pos, topic: e.topic,
    kind: e.kind, context: e.context, example: e.example ? { text: e.example, translation: e.example_translation } : null, notes: e.notes, status: e.status,
    sources: e.sources_json ? JSON.parse(e.sources_json) : [], audio: e.audio_url && e.audio_status === "autorizado" ? { url: e.audio_url } : null, image: e.image_key,
    related: e.related_json ? JSON.parse(e.related_json) : [], lesson: e.lesson_id || null, approved: APPROVED.includes(e.status),
    progress: wp ? { studied: true, box: wp.box, correct: wp.correct, wrong: wp.wrong, learned: !!wp.learned_at, selfLearned: !!wp.self_learned_at, favorite: !!wp.favorite,
      due: wp.correct + wp.wrong > 0 && wp.due_at <= iso(), dueAt: wp.due_at, lastGrade: wp.last_grade, reviews: wp.reviews } : null });
  function getLesson(userId, lessonId) {
    const l = findLesson(userId, lessonId), wp = learningStore.wordMap(db, userId);
    const rows = db.prepare("SELECT * FROM content_items WHERE modality_id='lexico' AND lesson_id=? AND status<>'no_aprobado' ORDER BY difficulty, id").all(l.id);
    const ex = (l.examples || []).map((w) => { const e = db.prepare("SELECT * FROM content_items WHERE modality_id='lexico' AND label=? AND status<>'no_aprobado'").get(w); return e ? entryPublic(e, wp.get(e.id)) : { word: w }; });
    const p = learningStore.lessonRows(db, userId).find((x) => x.id === l.id) || null;
    return { id: l.id, unitId: l.unitId, title: l.title, type: l.type, intro: l.intro, explanation: l.explanation, pendingReason: l.pendingReason || null,
      evalModality: l.evalModality || null, passThreshold: LESSON_PASS, refs: l.refs.map((r) => ({ ...r, cita: (SOURCES[r.source] || {}).cita })),
      entries: rows.map((e) => entryPublic(e, wp.get(e.id))), examples: ex, progress: p };
  }
  // Estudiar: marca la lección como vista y añade sus palabras al progreso. Las lecciones de lectura se completan al leerlas.
  function studyLesson(userId, lessonId) {
    const l = findLesson(userId, lessonId);
    if (!isAvailable(l)) throw new HttpError(409, "Esta lección está pendiente de contenido", "pending");
    return tx(db, () => {
      const at = iso(), ids = db.prepare("SELECT id FROM content_items WHERE modality_id='lexico' AND lesson_id=? AND status IN (" + APPROVED.map(() => "?").join(",") + ")").all(l.id, ...APPROVED).map((r) => r.id);
      learningStore.markStudied(db, userId, l.id, ids, at);
      if (l.type === "lectura") {
        const p = learningStore.lessonRows(db, userId).find((x) => x.id === l.id);
        if (!p || !p.completedAt) learningStore.recordLessonAttempt(db, userId, l.id, 1, true, null, at);
      }
      return { ok: true, completed: l.type === "lectura" };
    });
  }
  function learning(userId) {
    const st = courseState(userId), at = iso();
    return { course: { lessonsAvailable: st.lessonsAvailable, lessonsCompleted: st.lessonsCompleted, percent: st.percent,
        units: st.units.map((u) => ({ id: u.id, title: u.title, unlocked: u.unlocked, available: u.available, completed: u.completed })) },
      words: learningStore.summary(db, userId, at), topErrors: learningStore.topErrors(db, userId, 6),
      modalities: ratingStore.listStats(db, userId), history: learningStore.history(db, userId, 15),
      dictionary: dictCounts(userId, visibleRows(), learningStore.wordMap(db, userId)) };
  }
  // Diccionario personal: palabras estudiadas o practicadas (nunca las no aprobadas).
  function glossary(userId) {
    const wp = learningStore.wordMap(db, userId);
    const rows = db.prepare("SELECT c.* FROM word_progress w JOIN content_items c ON c.id=w.content_id WHERE w.user_id=? AND c.status<>'no_aprobado' ORDER BY c.label").all(userId);
    return { entries: rows.map((e) => entryPublic(e, wp.get(e.id))), sources: Object.values(SOURCES).map((f) => ({ id: f.id, cita: f.cita, url: f.url })) };
  }

  /* ===================== Diccionario (mismo banco central y mismo progreso por palabra) ===================== */
  const CATEGORIES = [["saludos", "Saludos y expresiones"], ["familia", "Familia y personas"], ["animales", "Animales"], ["naturaleza", "Naturaleza"],
    ["paisaje", "Agua, tierra y paisaje"], ["colores", "Colores"], ["objetos", "Objetos cotidianos"], ["alimentos", "Alimentos"], ["verbos", "Verbos"],
    ["numeros", "Números"], ["relacionadas", "Palabras relacionadas"]];
  const categoryOf = (e) => (e.pos === "verbo" ? "verbos" : e.topic || "otras");
  const visibleRows = () => db.prepare("SELECT * FROM content_items WHERE modality_id='lexico' AND status<>'no_aprobado' ORDER BY difficulty, label").all();
  function dictCounts(userId, rows, wp) {
    const approved = rows.filter((e) => APPROVED.includes(e.status)), now = iso();
    const p = (e) => wp.get(e.id);
    const learned = approved.filter((e) => p(e) && p(e).learned_at).length;
    return { total: rows.length, available: approved.length, inReview: rows.length - approved.length,
      studied: approved.filter((e) => p(e)).length, learned, pending: approved.length - learned,
      favorites: rows.filter((e) => p(e) && p(e).favorite).length,
      needReview: approved.filter((e) => p(e) && p(e).correct + p(e).wrong > 0 && p(e).due_at <= now).length,
      percent: approved.length ? learned / approved.length : 0 };
  }
  function dictionary(userId) {
    const rows = visibleRows(), wp = learningStore.wordMap(db, userId);
    const entries = rows.map((e) => ({ ...entryPublic(e, wp.get(e.id)), category: categoryOf(e) }));
    const cats = CATEGORIES.map(([id, label]) => ({ id, label, count: entries.filter((e) => e.category === id).length })).filter((c) => c.count > 0);
    return { categories: cats, entries, counts: dictCounts(userId, rows, wp), sources: Object.values(SOURCES).map((f) => ({ id: f.id, cita: f.cita, url: f.url })) };
  }
  function lexByKey(key) {
    if (typeof key !== "string" || !/^[a-z0-9'-]{1,40}$/.test(key)) throw S.bad("Palabra inválida");
    const e = db.prepare("SELECT * FROM content_items WHERE modality_id='lexico' AND entry_key=? AND status<>'no_aprobado'").get(key);
    if (!e) throw new HttpError(404, "Palabra no encontrada", "not_found");
    return e;
  }
  // Ficha: abrirla cuenta como «estudiada» (solo palabras aprobadas).
  function dictEntry(userId, key) {
    const e = lexByKey(key);
    if (APPROVED.includes(e.status)) learningStore.markSeen(db, userId, e.id, iso());
    const wp = learningStore.wordMap(db, userId), rel = e.related_json ? JSON.parse(e.related_json) : [];
    const related = rel.map((k) => db.prepare("SELECT * FROM content_items WHERE modality_id='lexico' AND entry_key=? AND status<>'no_aprobado'").get(k)).filter(Boolean)
      .map((r) => ({ key: r.entry_key, word: r.label, meaning: r.meaning }));
    const pointing = db.prepare("SELECT entry_key, label, meaning, related_json FROM content_items WHERE modality_id='lexico' AND status<>'no_aprobado' AND related_json LIKE ?").all('%"' + key + '"%')
      .filter((r) => JSON.parse(r.related_json || "[]").includes(key) && !rel.includes(r.entry_key)).map((r) => ({ key: r.entry_key, word: r.label, meaning: r.meaning }));
    const lesson = e.lesson_id ? allLessons().find((l) => l.id === e.lesson_id) : null;
    return { ...entryPublic(e, wp.get(e.id)), category: categoryOf(e), categoryLabel: (CATEGORIES.find((c) => c[0] === categoryOf(e)) || [0, "Otras"])[1],
      related: related.concat(pointing), lessonInfo: lesson ? { id: lesson.id, title: lesson.title } : null,
      sourcesFull: (e.sources_json ? JSON.parse(e.sources_json) : []).map((x) => ({ ...x, cita: (SOURCES[x.source] || {}).cita })) };
  }
  function dictUpdate(userId, key, input) {
    const e = lexByKey(key), d = S.strict(input, { favorite: (v) => { if (typeof v !== "boolean") throw S.bad("favorite debe ser verdadero o falso"); return v; },
      learned: (v) => { if (typeof v !== "boolean") throw S.bad("learned debe ser verdadero o falso"); return v; } });
    if (d.favorite === undefined && d.learned === undefined) throw S.bad("Nada que actualizar");
    if (d.learned !== undefined && !APPROVED.includes(e.status)) throw new HttpError(409, "Esta palabra está en revisión: aún no se puede marcar como aprendida", "not_approved");
    return tx(db, () => {
      const at = iso();
      if (d.favorite !== undefined) learningStore.setFavorite(db, userId, e.id, d.favorite, at);
      if (d.learned !== undefined) learningStore.setSelfLearned(db, userId, e.id, d.learned, at);
      return entryPublic(e, learningStore.wordMap(db, userId).get(e.id));
    });
  }
  function dictGrade(userId, key, input) {
    const e = lexByKey(key), d = S.strict(input, { grade: (v) => { if (!learningStore.GRADES.includes(v)) throw S.bad("Calificación inválida"); return v; } });
    if (!d.grade) throw S.bad("Falta la calificación");
    if (!APPROVED.includes(e.status)) throw new HttpError(409, "Esta palabra está en revisión y no se practica todavía", "not_approved");
    return tx(db, () => { const r = learningStore.recordGrade(db, userId, e.id, d.grade, iso()); return { key, grade: d.grade, box: r.box, dueAt: r.dueAt, learned: r.box >= learningStore.LEARNED_BOX }; });
  }
  // Cola de estudio / tarjetas. Solo palabras aprobadas. «srs»: primero las que tocan y las difíciles (caja baja, más errores), luego estudiadas, luego nuevas.
  function studyQueue(userId, q) {
    const set = q.set || "srs";
    if (!["srs", "all", "favorites", "review", "pending", "category"].includes(set)) throw S.bad("Conjunto inválido");
    if (set === "category" && !CATEGORIES.some((c) => c[0] === q.category)) throw S.bad("Categoría inválida");
    const limit = q.limit || 20, now = iso(), wp = learningStore.wordMap(db, userId);
    let rows = visibleRows().filter((e) => APPROVED.includes(e.status));
    const P = (e) => wp.get(e.id), isDue = (e) => P(e) && P(e).correct + P(e).wrong > 0 && P(e).due_at <= now;
    if (set === "favorites") rows = rows.filter((e) => P(e) && P(e).favorite);
    if (set === "review") rows = rows.filter(isDue);
    if (set === "pending") rows = rows.filter((e) => !(P(e) && P(e).learned_at));
    if (set === "category") rows = rows.filter((e) => categoryOf(e) === q.category);
    const rank = (e) => (isDue(e) ? 0 : P(e) && !P(e).learned_at ? 1 : !P(e) ? 2 : 3);
    if (set === "srs" || set === "review") rows.sort((a, b) => rank(a) - rank(b) || ((P(a) || {}).box || 0) - ((P(b) || {}).box || 0) || ((P(b) || {}).wrong || 0) - ((P(a) || {}).wrong || 0) || a.difficulty - b.difficulty);
    if (set === "srs") rows = rows.filter((e) => rank(e) < 3 || isDue(e));    // dominadas y no vencidas no entran hasta que toque
    return { set, total: rows.length, entries: rows.slice(0, limit).map((e) => ({ ...entryPublic(e, wp.get(e.id)), category: categoryOf(e) })) };
  }

  /* ===================== Revisión lingüística (docentes / hablantes) ===================== */
  const roleOf = (userId) => (db.prepare("SELECT role FROM users WHERE id=?").get(userId) || {}).role;
  function requireReviewer(userId) { if (!["reviewer", "admin"].includes(roleOf(userId))) throw new HttpError(403, "Solo revisores autorizados", "forbidden"); }
  function reviewList(userId, q) {
    requireReviewer(userId);
    const status = q.status ? (STATUSES.includes(q.status) ? q.status : (() => { throw S.bad("Estado inválido"); })()) : null;
    const rows = db.prepare("SELECT * FROM content_items WHERE modality_id='lexico' AND (? IS NULL OR status=?) ORDER BY lesson_id, label").all(status, status);
    return { statuses: STATUSES, entries: rows.map((e) => ({ ...entryPublic(e, null), lesson: e.lesson_id,
      reviews: db.prepare("SELECT r.from_status AS fromStatus, r.to_status AS toStatus, r.note, r.created_at AS at, p.display_name AS reviewer FROM lexicon_reviews r LEFT JOIN profiles p ON p.user_id=r.reviewer_id WHERE r.content_id=? ORDER BY r.id DESC LIMIT 5").all(e.id) })) };
  }
  function reviewEntry(userId, key, input) {
    requireReviewer(userId);
    if (typeof key !== "string" || !/^[a-z0-9'-]{1,40}$/.test(key)) throw S.bad("Entrada inválida");
    const d = S.strict(input, { status: (v) => { if (!STATUSES.includes(v)) throw S.bad("Estado inválido"); return v; },
      note: (v) => { if (typeof v !== "string" || v.length > 500) throw S.bad("Nota inválida (máximo 500 caracteres)"); return v.trim(); } });
    if (!d.status) throw S.bad("Falta el estado");
    if (["validado_hablante", "no_aprobado", "en_revision"].includes(d.status) && !d.note) throw S.bad("Escribe una nota que justifique la decisión");
    return tx(db, () => {
      const e = db.prepare("SELECT id, status FROM content_items WHERE modality_id='lexico' AND entry_key=?").get(key);
      if (!e) throw new HttpError(404, "Entrada no encontrada", "not_found");
      const at = iso();
      db.prepare("UPDATE content_items SET status=?, updated_at=? WHERE id=?").run(d.status, at, e.id);
      db.prepare("INSERT INTO lexicon_reviews(content_id,reviewer_id,from_status,to_status,note,created_at) VALUES(?,?,?,?,?,?)").run(e.id, userId, e.status, d.status, d.note || null, at);
      return { key, from: e.status, to: d.status };
    });
  }
  function setRole(email, role) {
    if (!["learner", "reviewer", "admin"].includes(role)) throw S.bad("Rol inválido");
    const r = db.prepare("UPDATE users SET role=? WHERE email=?").run(role, String(email).toLowerCase());
    return r.changes > 0;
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
  return { cfg, dictionary, dictEntry, dictUpdate, dictGrade, studyQueue, getCourse: (u) => courseState(u), getLesson, studyLesson, learning, glossary, reviewList, reviewEntry, setRole, ensureDemoAccount, register, login, logout, authenticate, getMe, updateProfile, getHistory, startRound, currentRound, answer, complete, leaderboard, seasons, stats, closeSeason, limiter, modalities: () => Object.entries(MODALITIES).map(([id, m]) => ({ id, label: m.label, type: m.type })) };
}
module.exports = { createServices };
