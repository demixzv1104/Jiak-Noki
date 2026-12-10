/* Jiak Noki – Motor de progreso (rating + XP). Fuente única de todos los cálculos.
   Reglas de diseño:
   - Rating (por modalidad) y XP (global) viven en módulos separados; ninguno lee ni escribe los datos del otro.
   - El rating se actualiza UNA vez por ronda completa. La XP solo suma.
   - processRound es idempotente: procesar dos veces el mismo round.id no cambia nada.
   - Todos los valores ajustables están en DEFAULT_CONFIG. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JNProgress = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ================= CONFIGURACIÓN (valores provisionales, ajustables) ================= */
  const DEFAULT_CONFIG = {
    rating: { start: 1000, floor: 100, scale: 400, kNew: 40, newRounds: 20, kBase: 24, kHigh: 16, highThreshold: 1600 },
    xp: {
      roundComplete: 20,          // por terminar una ronda, se gane o se pierda
      perCorrect: 2,              // por respuesta correcta
      perfectRound: 10,           // bonus por ronda sin errores
      streakBonusPerDay: 5,       // bonus por cada día de racha adicional (primera ronda del día)
      streakBonusCap: 30,
      dailyFullRounds: 5,         // rondas del día con XP completa; después se aplica el multiplicador
      reducedMultiplier: 0.5,
      dailyReducedRounds: 15,     // a partir de esta ronda del día, la XP por actividad es 0 (logros y racha siguen)
      modalityRoundComplete: {}   // ej. { memorama: 25 }
    },
    levels: { base: 100, step: 25 },   // XP para pasar del nivel n al n+1 = base + step * n
    achievements: {
      first_round: { xp: 30, label: "Primera ronda" },
      rounds_10: { xp: 50, label: "10 rondas completadas" },
      perfect_round: { xp: 40, label: "Ronda perfecta" },
      streak_3: { xp: 30, label: "3 días seguidos" },
      streak_7: { xp: 80, label: "7 días seguidos" }
    },
    season: { type: "month" }          // "month" | "quarter": solo organiza tablas, no reinicia nada
  };

  const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
  function mergeConfig(over) {
    const merge = (a, b) => {
      const out = Object.assign({}, a);
      for (const k of Object.keys(b || {})) out[k] = isObj(a[k]) && isObj(b[k]) ? merge(a[k], b[k]) : b[k];
      return out;
    };
    const cfg = merge(DEFAULT_CONFIG, over || {});
    validateConfig(cfg);
    return cfg;
  }
  function validateConfig(c) {
    const nonNeg = (v, n) => { if (typeof v !== "number" || !isFinite(v) || v < 0) throw new Error("Configuración inválida: " + n); };
    ["roundComplete", "perCorrect", "perfectRound", "streakBonusPerDay", "streakBonusCap", "dailyFullRounds", "reducedMultiplier", "dailyReducedRounds"].forEach((k) => nonNeg(c.xp[k], "xp." + k));
    Object.keys(c.xp.modalityRoundComplete).forEach((k) => nonNeg(c.xp.modalityRoundComplete[k], "xp.modalityRoundComplete." + k));
    Object.keys(c.achievements).forEach((k) => nonNeg(c.achievements[k].xp, "achievements." + k + ".xp"));
    if (c.rating.floor < 0 || c.rating.scale <= 0) throw new Error("Configuración inválida: rating");
    if (c.levels.base <= 0) throw new Error("Configuración inválida: levels.base");
  }

  /* ================= MÓDULO DE RATING (no conoce la XP) ================= */
  const expectedScore = (rating, difficulty, cfg) => 1 / (1 + Math.pow(10, (difficulty - rating) / cfg.rating.scale));

  // Prioridad: rating alto (K=16) > ronda nueva (K=40) > habitual (K=24).
  function kFactor(rating, roundsPlayed, cfg) {
    const c = cfg.rating;
    if (rating > c.highThreshold) return c.kHigh;
    if (roundsPlayed < c.newRounds) return c.kNew;
    return c.kBase;
  }

  // score en [0,1] = rendimiento de la ronda; difficulty = dificultad global de la ronda.
  function ratingChange(rating, roundsPlayed, score, difficulty, cfg) {
    if (!(score >= 0 && score <= 1)) throw new Error("score fuera de [0,1]");
    const expected = expectedScore(rating, difficulty, cfg);
    const k = kFactor(rating, roundsPlayed, cfg);
    let delta = Math.round(k * (score - expected)) + 0;
    const after = Math.max(cfg.rating.floor, rating + delta);
    delta = after - rating;
    return { before: rating, after, delta, expected, k };
  }

  /* ================= RENDIMIENTO GLOBAL DE LA RONDA, POR MODALIDAD =================
     Solo las modalidades con medida aprobada tienen función aquí. Memorama y escritura
     están documentadas como propuesta pendiente y NO se calculan todavía. */
  // Opción múltiple y escritura: score = aciertos / retos; difficulty = promedio de la dificultad de los retos.
  function accuracyScorer(round) {
    const r = round.results;
    if (!Array.isArray(r) || r.length === 0) throw new Error("La ronda no tiene resultados");
    let correct = 0, sum = 0;
    for (const x of r) {
      if (typeof x.correct !== "boolean" || typeof x.difficulty !== "number" || !isFinite(x.difficulty)) throw new Error("Resultado de reto inválido");
      if (x.correct) correct++;
      sum += x.difficulty;
    }
    return { score: correct / r.length, difficulty: sum / r.length, correct, total: r.length };
  }
  const SCORERS = {
    vocabulario: accuracyScorer,
    auditivo: accuracyScorer,
    expresiones: accuracyScorer,
    escritura: accuracyScorer,   // cada palabra vale 1 si es exacta (acentos incluidos) y 0 si no; sin puntos parciales
    // Memorama: eficiencia de intentos. Mínimo teórico = parejas; máximo permitido = maxAttempts.
    // score = 1 − (intentos − parejas) / (maxAttempts − parejas), limitado a [0,1]; tablero sin terminar → 0.
    memorama(round) {
      const b = round.board || {};
      const ok = (v) => Number.isInteger(v) && v >= 0;
      if (!ok(b.pairs) || b.pairs < 1 || !ok(b.matched) || b.matched > b.pairs || !ok(b.attempts) || !ok(b.maxAttempts) || b.maxAttempts <= b.pairs
        || typeof b.difficulty !== "number" || !isFinite(b.difficulty)) throw new Error("Tablero de memorama inválido");
      const done = b.matched === b.pairs && b.attempts >= b.pairs;
      const eff = done ? 1 - (b.attempts - b.pairs) / (b.maxAttempts - b.pairs) : 0;
      return { score: Math.max(0, Math.min(1, eff)), difficulty: b.difficulty, correct: b.matched, total: b.pairs };
    }
  };
  function scoreRound(round) {
    const f = SCORERS[round.modality];
    if (!f) throw new Error("Modalidad sin medida de rendimiento aprobada: " + round.modality);
    return f(round);
  }

  /* ================= MÓDULO DE XP (no conoce el rating) ================= */
  function levelInfo(totalXp, cfg) {
    let level = 1, floorXp = 0, need = cfg.levels.base + cfg.levels.step * level;
    while (totalXp >= floorXp + need) { floorXp += need; level++; need = cfg.levels.base + cfg.levels.step * level; }
    return { level, xpIntoLevel: totalXp - floorXp, xpForNext: need, progress: (totalXp - floorXp) / need };
  }

  const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  function prevDay(day) {
    const [y, m, d] = day.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  }
  // Romper la racha reinicia el contador, nunca quita XP.
  function updateStreak(streak, day) {
    if (streak.lastDay === day) return Object.assign({}, streak);
    const current = streak.lastDay && prevDay(day) === streak.lastDay ? streak.current + 1 : 1;
    return { current, best: Math.max(streak.best, current), lastDay: day };
  }

  // Ronda perfecta: rendimiento 1 (todo correcto; en memorama, sin intentos de más).
  const isPerfect = (ctx) => (typeof ctx.score === "number" ? ctx.score === 1 : ctx.correct === ctx.total);
  // ctx: { modality, correct, total, score, streakCurrent, firstRoundToday, roundsTodayBefore }
  function computeRoundXP(ctx, cfg) {
    const x = cfg.xp, ev = [];
    const mult = ctx.roundsTodayBefore >= x.dailyReducedRounds ? 0 : ctx.roundsTodayBefore >= x.dailyFullRounds ? x.reducedMultiplier : 1;
    const add = (type, amount) => {
      amount = Math.round(amount);
      if (!Number.isInteger(amount) || amount < 0) throw new Error("La XP no puede ser negativa");
      if (amount > 0) ev.push({ type, amount });
    };
    add("round_complete", (x.modalityRoundComplete[ctx.modality] != null ? x.modalityRoundComplete[ctx.modality] : x.roundComplete) * mult);
    add("correct_answers", ctx.correct * x.perCorrect * mult);
    if (isPerfect(ctx)) add("perfect_round", x.perfectRound * mult);
    if (ctx.firstRoundToday && ctx.streakCurrent >= 2) add("streak_bonus", Math.min(x.streakBonusCap, x.streakBonusPerDay * (ctx.streakCurrent - 1)));
    return ev;
  }

  // Los logros dependen solo de actividad, nunca del rating.
  function newAchievements(state, ctx, cfg) {
    const out = [], has = (id) => !!state.achievements[id];
    const check = (id, cond) => { if (cfg.achievements[id] && !has(id) && cond) out.push(id); };
    check("first_round", state.stats.rounds >= 1);
    check("rounds_10", state.stats.rounds >= 10);
    check("perfect_round", isPerfect(ctx));
    check("streak_3", state.streak.current >= 3);
    check("streak_7", state.streak.current >= 7);
    return out;
  }

  /* ================= TEMPORADAS (solo organizan tablas) ================= */
  function seasonOf(day, cfg) {
    const y = day.slice(0, 4), m = Number(day.slice(5, 7));
    return cfg.season.type === "quarter" ? y + "-Q" + Math.ceil(m / 3) : y + "-" + day.slice(5, 7);
  }

  /* ================= SERVICIO: orquesta rating y XP sin mezclarlos ================= */
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const CAP = { history: 200, events: 300, processed: 500 };
  const cap = (arr, n) => { while (arr.length > n) arr.shift(); };

  function createState(userId) {
    return { version: 1, userId: userId || "local", xp: { total: 0, events: [] }, ratings: {}, streak: { current: 0, best: 0, lastDay: null },
      daily: { day: null, rounds: 0 }, achievements: {}, stats: { rounds: 0 }, processed: [] };
  }

  // round: { id, modality, at (ISO), day? (YYYY-MM-DD local), results: [...] }
  function processRound(state, round, overrides) {
    const cfg = mergeConfig(overrides);
    if (!round || typeof round.id !== "string" || !round.id) throw new Error("La ronda necesita un id");
    if (typeof round.at !== "string" || isNaN(Date.parse(round.at))) throw new Error("La ronda necesita una fecha válida");
    const dup = state.processed.find((p) => p.id === round.id);
    if (dup) return { state, duplicate: true, result: dup.result };

    const sc = scoreRound(round);
    const day = round.day || round.at.slice(0, 10);
    if (!DAY_RE.test(day)) throw new Error("Día inválido");
    const s = clone(state), m = round.modality;

    /* 1) RATING: solo usa el rendimiento de la ronda y el rating de ESA modalidad */
    const entry = s.ratings[m] || { rating: cfg.rating.start, rounds: 0, peak: cfg.rating.start, history: [] };
    const rc = ratingChange(entry.rating, entry.rounds, sc.score, sc.difficulty, cfg);
    const season = seasonOf(day, cfg);
    entry.rating = rc.after; entry.rounds++; entry.peak = Math.max(entry.peak, rc.after);
    entry.history.push({ roundId: round.id, at: round.at, day, season, before: rc.before, after: rc.after, delta: rc.delta,
      score: sc.score, expected: rc.expected, difficulty: sc.difficulty, k: rc.k, correct: sc.correct, total: sc.total });
    cap(entry.history, CAP.history);
    s.ratings[m] = entry;

    /* 2) XP: solo usa actividad (aciertos, racha, rondas del día); nunca lee el rating */
    const levelBefore = levelInfo(s.xp.total, cfg).level;
    s.streak = updateStreak(s.streak, day);
    if (s.daily.day !== day) s.daily = { day, rounds: 0 };
    const roundsTodayBefore = s.daily.rounds;
    s.daily.rounds++; s.stats.rounds++;
    const events = computeRoundXP({ modality: m, correct: sc.correct, total: sc.total, score: sc.score, streakCurrent: s.streak.current,
      firstRoundToday: roundsTodayBefore === 0, roundsTodayBefore }, cfg);
    const unlocked = newAchievements(s, { correct: sc.correct, total: sc.total, score: sc.score }, cfg);
    unlocked.forEach((id) => { s.achievements[id] = round.at; events.push({ type: "achievement:" + id, amount: cfg.achievements[id].xp }); });
    let gained = 0;
    events.forEach((e) => { gained += e.amount; s.xp.events.push({ type: e.type, amount: e.amount, roundId: round.id, at: round.at }); });
    s.xp.total += gained; cap(s.xp.events, CAP.events);

    const result = {
      modality: m, season, score: { value: sc.score, correct: sc.correct, total: sc.total, difficulty: sc.difficulty },
      rating: { before: rc.before, after: rc.after, delta: rc.delta, expected: rc.expected, k: rc.k },
      xp: { gained, events, levelBefore, level: levelInfo(s.xp.total, cfg), total: s.xp.total },
      streak: s.streak, achievements: unlocked
    };
    s.processed.push({ id: round.id, at: round.at, result }); cap(s.processed, CAP.processed);
    return { state: s, duplicate: false, result };
  }

  /* ================= CONSULTAS ================= */
  function getModalityStats(state, modality) {
    const e = state.ratings[modality];
    if (!e) return null;
    const c = e.history.reduce((a, h) => a + h.correct, 0), t = e.history.reduce((a, h) => a + h.total, 0);
    return { modality, rating: e.rating, rounds: e.rounds, peak: e.peak, accuracy: t ? c / t : 0, recent: e.history.slice(-5).reverse() };
  }
  function seasonSummary(state, modality, season) {
    const e = state.ratings[modality];
    const h = e ? e.history.filter((x) => x.season === season) : [];
    if (!h.length) return null;
    return { modality, season, rounds: h.length, startRating: h[0].before, endRating: h[h.length - 1].after, delta: h[h.length - 1].after - h[0].before };
  }
  function getOverview(state, overrides) {
    const cfg = mergeConfig(overrides);
    return { xpTotal: state.xp.total, level: levelInfo(state.xp.total, cfg), streak: state.streak, rounds: state.stats.rounds,
      achievements: Object.keys(state.achievements).map((id) => ({ id, label: (cfg.achievements[id] || {}).label || id, at: state.achievements[id] })),
      modalities: Object.keys(state.ratings).map((m) => getModalityStats(state, m)) };
  }

  return { DEFAULT_CONFIG, mergeConfig, expectedScore, kFactor, ratingChange, SCORERS, scoreRound, levelInfo, updateStreak, computeRoundXP,
    seasonOf, createState, processRound, getModalityStats, seasonSummary, getOverview };
});
