/* Ejecutar: node tests/progress-engine.test.js */
const assert = require("assert");
const E = require("../engine/progress-engine.js");
const C = E.mergeConfig();
let n = 0, failed = 0;
const test = (name, fn) => { try { fn(); n++; console.log("  ok  " + name); } catch (e) { failed++; console.log("FALLA " + name + "\n      " + e.message); } };

const mk = (id, correct, total, d, day, mod) => ({ id, modality: mod || "vocabulario", at: day + "T12:00:00Z", day,
  results: Array.from({ length: total }, (_, i) => ({ difficulty: d, correct: i < correct })) });
const run = (st, r, cfg) => E.processRound(st, r, cfg);

console.log("Rating");
test("rating esperado = 0.5 si rating = dificultad", () => assert.strictEqual(E.expectedScore(1000, 1000, C), 0.5));
test("ejemplos aprobados: R1000 vs D800 (K24): ganar +6, perder -18", () => {
  assert.strictEqual(E.ratingChange(1000, 30, 1, 800, C).delta, 6);
  assert.strictEqual(E.ratingChange(1000, 30, 0, 800, C).delta, -18);
});
test("R1000 vs D1250 (K24): ganar +19, perder -5", () => {
  assert.strictEqual(E.ratingChange(1000, 30, 1, 1250, C).delta, 19);
  assert.strictEqual(E.ratingChange(1000, 30, 0, 1250, C).delta, -5);
});
test("rating alto: poca recompensa en retos fáciles y gran penalización al perder", () => {
  const lo = E.ratingChange(1000, 30, 1, 800, C).delta, hi = E.ratingChange(1400, 30, 1, 800, C).delta;
  assert.ok(hi < lo);
  assert.ok(E.ratingChange(1400, 30, 0, 800, C).delta < E.ratingChange(1000, 30, 0, 800, C).delta);
});
test("retos difíciles dan más que retos fáciles al ganar", () => assert.ok(E.ratingChange(1000, 30, 1, 1400, C).delta > E.ratingChange(1000, 30, 1, 800, C).delta));
test("K: 40 al inicio, 24 después, 16 sobre 1600", () => {
  assert.strictEqual(E.kFactor(1000, 0, C), 40); assert.strictEqual(E.kFactor(1000, 19, C), 40);
  assert.strictEqual(E.kFactor(1000, 20, C), 24); assert.strictEqual(E.kFactor(1601, 5, C), 16); assert.strictEqual(E.kFactor(1600, 30, C), 24);
});
test("rating mínimo 100", () => { const r = E.ratingChange(105, 30, 0, 105, C); assert.strictEqual(r.after, 100); assert.strictEqual(r.delta, -5); });
test("score fuera de [0,1] se rechaza", () => assert.throws(() => E.ratingChange(1000, 0, 1.2, 1000, C)));
test("rendimiento del quiz: aciertos/preguntas y dificultad promedio", () => {
  const s = E.scoreRound({ modality: "vocabulario", results: [{ difficulty: 800, correct: true }, { difficulty: 1000, correct: false }, { difficulty: 1200, correct: true }, { difficulty: 1000, correct: true }] });
  assert.strictEqual(s.score, 0.75); assert.strictEqual(s.difficulty, 1000);
});
test("modalidad desconocida se rechaza", () => assert.throws(() => E.scoreRound({ modality: "ajedrez", results: [] }), /sin medida/));
test("auditivo, expresiones y escritura usan aciertos / retos", () => {
  for (const m of ["auditivo", "expresiones", "escritura"]) {
    const s = E.scoreRound({ modality: m, results: [{ difficulty: 900, correct: true }, { difficulty: 1100, correct: false }] });
    assert.strictEqual(s.score, 0.5); assert.strictEqual(s.difficulty, 1000);
  }
});
test("memorama: eficiencia = 1 − (intentos − parejas)/(máx − parejas)", () => {
  const b = (attempts, matched) => E.scoreRound({ modality: "memorama", board: { pairs: 6, matched: matched == null ? 6 : matched, attempts, maxAttempts: 18, difficulty: 1000 } });
  assert.strictEqual(b(6).score, 1); assert.strictEqual(b(12).score, 0.5); assert.strictEqual(b(18).score, 0);
  assert.strictEqual(b(18, 4).score, 0); assert.strictEqual(b(10, 4).correct, 4);
  assert.throws(() => E.scoreRound({ modality: "memorama", board: { pairs: 6, matched: 7, attempts: 6, maxAttempts: 18, difficulty: 1000 } }));
  assert.throws(() => E.scoreRound({ modality: "memorama", board: { pairs: 6, matched: 6, attempts: 6, maxAttempts: 6, difficulty: 1000 } }));
});
test("memorama perfecto solo sin intentos de más; todas las parejas con errores no es 'perfecta'", () => {
  const mk2 = (id, attempts) => ({ id, modality: "memorama", at: "2026-12-01T12:00:00Z", day: "2026-12-01", board: { pairs: 6, matched: 6, attempts, maxAttempts: 18, difficulty: 1000 } });
  assert.ok(!E.processRound(E.createState(), mk2("a", 9)).result.xp.events.some((e) => e.type === "perfect_round"));
  assert.ok(E.processRound(E.createState(), mk2("b", 6)).result.xp.events.some((e) => e.type === "perfect_round"));
});

console.log("XP y niveles");
test("curva de niveles: 125 para pasar de 1 a 2, luego 150", () => {
  assert.strictEqual(E.levelInfo(0, C).level, 1); assert.strictEqual(E.levelInfo(124, C).level, 1);
  assert.strictEqual(E.levelInfo(125, C).level, 2); assert.strictEqual(E.levelInfo(274, C).level, 2); assert.strictEqual(E.levelInfo(275, C).level, 3);
});
test("perder una ronda completa también da XP y nunca resta", () => {
  const r = run(E.createState(), mk("a", 0, 8, 1000, "2026-12-01"));
  assert.ok(r.result.xp.gained > 0); assert.ok(r.state.xp.events.every((e) => e.amount >= 0));
});
test("la XP total nunca disminuye en una secuencia de rondas, rachas rotas incluidas", () => {
  let st = E.createState(), prev = 0;
  ["2026-12-01", "2026-12-02", "2026-12-09", "2026-12-09", "2026-12-20"].forEach((d, i) => {
    st = run(st, mk("r" + i, i % 2 ? 0 : 8, 8, 1000, d)).state; assert.ok(st.xp.total >= prev); prev = st.xp.total;
  });
});
test("romper la racha reinicia el contador pero conserva la XP", () => {
  let st = run(E.createState(), mk("a", 4, 8, 1000, "2026-12-01")).state;
  st = run(st, mk("b", 4, 8, 1000, "2026-12-02")).state; assert.strictEqual(st.streak.current, 2);
  const before = st.xp.total;
  st = run(st, mk("c", 4, 8, 1000, "2026-12-10")).state;
  assert.strictEqual(st.streak.current, 1); assert.strictEqual(st.streak.best, 2); assert.ok(st.xp.total > before);
});
test("bonus de racha solo en la primera ronda del día", () => {
  let st = run(E.createState(), mk("a", 4, 8, 1000, "2026-12-01")).state;
  const r2 = run(st, mk("b", 4, 8, 1000, "2026-12-02")); assert.ok(r2.result.xp.events.some((e) => e.type === "streak_bonus"));
  const r3 = run(r2.state, mk("c", 4, 8, 1000, "2026-12-02")); assert.ok(!r3.result.xp.events.some((e) => e.type === "streak_bonus"));
});
test("rendimientos decrecientes tras las rondas diarias completas", () => {
  let st = E.createState(), last;
  for (let i = 0; i < 6; i++) { last = run(st, mk("d" + i, 4, 8, 1000, "2026-12-01")); st = last.state; }
  const first = run(E.createState(), mk("x", 4, 8, 1000, "2026-12-01")).result.xp.events.find((e) => e.type === "round_complete").amount;
  assert.strictEqual(last.result.xp.events.find((e) => e.type === "round_complete").amount, Math.round(first * 0.5));
});
test("tope diario: desde la ronda 16 del día la XP por actividad es 0 y nunca negativa", () => {
  let st = E.createState(), last;
  for (let i = 0; i < 16; i++) { last = run(st, mk("t" + i, 8, 8, 1000, "2026-12-01")); st = last.state; }
  assert.strictEqual(last.result.xp.gained, 0); assert.ok(last.result.xp.events.every((e) => e.amount > 0));
  const next = run(st, mk("u", 8, 8, 1000, "2026-12-02")); assert.ok(next.result.xp.gained > 0);
});
test("logros por actividad: se otorgan una sola vez", () => {
  let st = run(E.createState(), mk("a", 8, 8, 1000, "2026-12-01")).state;
  assert.ok(st.achievements.first_round && st.achievements.perfect_round);
  const r = run(st, mk("b", 8, 8, 1000, "2026-12-01")); assert.deepStrictEqual(r.result.achievements, []);
});
test("configuración de XP con valores negativos se rechaza", () => {
  assert.throws(() => E.mergeConfig({ xp: { roundComplete: -1 } }));
  assert.throws(() => E.mergeConfig({ achievements: { first_round: { xp: -5, label: "x" } } }));
});

console.log("Separación rating / XP");
test("la XP no depende del rating", () => {
  const a = run(E.createState(), mk("a", 6, 8, 1000, "2026-12-01"), { rating: { start: 500 } });
  const b = run(E.createState(), mk("a", 6, 8, 1000, "2026-12-01"), { rating: { start: 1500 } });
  assert.deepStrictEqual(a.result.xp.events, b.result.xp.events);
});
test("el rating no depende de la configuración de XP", () => {
  const a = run(E.createState(), mk("a", 6, 8, 1000, "2026-12-01"), { xp: { roundComplete: 1, perCorrect: 0 } });
  const b = run(E.createState(), mk("a", 6, 8, 1000, "2026-12-01"), { xp: { roundComplete: 999, perCorrect: 50 } });
  assert.deepStrictEqual(a.result.rating, b.result.rating);
});
test("la XP configurable se refleja sin tocar el rating", () => {
  const r = run(E.createState(), mk("a", 0, 8, 1000, "2026-12-01"), { xp: { roundComplete: 77 } });
  assert.strictEqual(r.result.xp.events.find((e) => e.type === "round_complete").amount, 77);
});
test("rating de una modalidad no modifica el de otra", () => {
  const st = { ...E.createState(), ratings: { auditivo: { rating: 1234, rounds: 7, peak: 1300, history: [] } } };
  const r = run(st, mk("a", 8, 8, 1000, "2026-12-01"));
  assert.strictEqual(r.state.ratings.auditivo.rating, 1234); assert.strictEqual(r.state.ratings.auditivo.rounds, 7);
  assert.ok(r.state.ratings.vocabulario);
});
test("no existe rating general en el estado ni en la consulta general", () => {
  const o = E.getOverview(run(E.createState(), mk("a", 8, 8, 1000, "2026-12-01")).state);
  assert.ok(!("rating" in o) && !("overallRating" in o));
});

console.log("Idempotencia y validación");
test("procesar dos veces la misma ronda no duplica rating ni XP", () => {
  const r = mk("same", 7, 8, 1000, "2026-12-01");
  const one = run(E.createState(), r), two = run(one.state, r), three = run(two.state, r);
  assert.strictEqual(two.duplicate, true);
  assert.deepStrictEqual(two.state, one.state); assert.deepStrictEqual(three.state, one.state);
  assert.deepStrictEqual(two.result, one.result);
});
test("el estado original no se muta", () => {
  const st = E.createState(), snap = JSON.stringify(st); run(st, mk("a", 5, 8, 1000, "2026-12-01")); assert.strictEqual(JSON.stringify(st), snap);
});
test("rondas inválidas se rechazan", () => {
  assert.throws(() => run(E.createState(), { modality: "vocabulario", at: "2026-12-01T00:00:00Z", results: [] }));
  assert.throws(() => run(E.createState(), mk("a", 0, 0, 1000, "2026-12-01")));
  assert.throws(() => run(E.createState(), { ...mk("a", 1, 2, 1000, "2026-12-01"), day: "01/12/2026" }));
});

console.log("Temporadas e historial");
test("el rating es continuo entre temporadas y el historial se conserva", () => {
  let st = run(E.createState(), mk("a", 8, 8, 1000, "2026-11-30")).state;
  const endNov = st.ratings.vocabulario.rating;
  const r = run(st, mk("b", 4, 8, 1000, "2026-12-01"));
  assert.strictEqual(r.result.rating.before, endNov);
  assert.strictEqual(r.state.ratings.vocabulario.history.length, 2);
});
test("resumen por temporada", () => {
  let st = run(E.createState(), mk("a", 8, 8, 1000, "2026-11-30")).state;
  st = run(st, mk("b", 8, 8, 1000, "2026-12-01")).state; st = run(st, mk("c", 0, 8, 1000, "2026-12-02")).state;
  const s = E.seasonSummary(st, "vocabulario", "2026-12");
  assert.strictEqual(s.rounds, 2); assert.strictEqual(s.endRating - s.startRating, s.delta);
  assert.strictEqual(E.seasonOf("2026-12-09", C), "2026-12"); assert.strictEqual(E.seasonOf("2026-12-09", E.mergeConfig({ season: { type: "quarter" } })), "2026-Q4");
});
test("consultas de progreso general y por modalidad", () => {
  const st = run(E.createState(), mk("a", 6, 8, 1000, "2026-12-01")).state;
  const o = E.getOverview(st), m = E.getModalityStats(st, "vocabulario");
  assert.strictEqual(o.xpTotal, st.xp.total); assert.strictEqual(m.rounds, 1); assert.strictEqual(m.accuracy, 0.75); assert.strictEqual(E.getModalityStats(st, "memorama"), null);
});

console.log("\n" + n + " pruebas correctas, " + failed + " fallidas");
process.exit(failed ? 1 : 0);
