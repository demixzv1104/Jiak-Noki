"use strict";
/* ÚNICO módulo que escribe en ratings y rating_history. No toca ninguna tabla de XP. */
const get = (db, userId, modality) =>
  db.prepare("SELECT rating, rounds, peak FROM ratings WHERE user_id=? AND modality_id=?").get(userId, modality) || null;

function applyRound(db, p) {
  const r = p.rating; // { before, after, delta, expected, k }
  db.prepare(`INSERT INTO ratings(user_id,modality_id,rating,rounds,peak,updated_at) VALUES(?,?,?,1,?,?)
    ON CONFLICT(user_id,modality_id) DO UPDATE SET rating=excluded.rating, rounds=rounds+1, peak=MAX(peak,excluded.peak), updated_at=excluded.updated_at`)
    .run(p.userId, p.modality, r.after, Math.max(r.before, r.after), p.at);
  db.prepare(`INSERT INTO rating_history(user_id,modality_id,round_id,season_id,rating_before,rating_after,delta,score,expected,difficulty,k,correct,total,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(p.userId, p.modality, p.roundId, p.seasonId, r.before, r.after, r.delta, p.score.value, r.expected, p.score.difficulty, r.k, p.score.correct, p.score.total, p.at);
}
function stats(db, userId, modality) {
  const r = get(db, userId, modality); if (!r) return null;
  // Victoria = la ronda subió el rating (rendimiento mayor que el esperado); derrota = lo bajó; empate = sin cambio.
  const a = db.prepare(`SELECT SUM(correct) c, SUM(total) t, SUM(delta>0) w, SUM(delta<0) l, SUM(delta=0) d FROM rating_history WHERE user_id=? AND modality_id=?`).get(userId, modality);
  return { modality, rating: r.rating, rounds: r.rounds, peak: r.peak, accuracy: a.t ? a.c / a.t : 0, wins: a.w || 0, losses: a.l || 0, draws: a.d || 0 };
}
const listStats = (db, userId) => db.prepare("SELECT modality_id m FROM ratings WHERE user_id=? ORDER BY modality_id").all(userId).map((x) => stats(db, userId, x.m));
const history = (db, userId, modality, limit) => db.prepare(
  `SELECT round_id AS roundId, modality_id AS modality, season_id AS season, rating_before AS before, rating_after AS after, delta, score, expected, difficulty, k, correct, total, created_at AS at
   FROM rating_history WHERE user_id=? AND (? IS NULL OR modality_id=?) ORDER BY id DESC LIMIT ?`).all(userId, modality || null, modality || null, limit);

// Clasificación de una temporada: último rating de cada usuario dentro de la temporada. Solo datos públicos.
function standings(db, modality, season) {
  return db.prepare(`SELECT p.display_name AS displayName, p.avatar_key AS avatarKey, h.rating_after AS rating, c.rounds AS rounds, h.user_id AS _uid
    FROM (SELECT user_id, MAX(id) last_id, COUNT(*) rounds FROM rating_history WHERE modality_id=? AND season_id=? GROUP BY user_id) c
    JOIN rating_history h ON h.id=c.last_id JOIN profiles p ON p.user_id=h.user_id JOIN users u ON u.id=h.user_id AND u.status='active'
    ORDER BY h.rating_after DESC, c.rounds DESC, h.user_id ASC`).all(modality, season).map((r, i) => ({ rank: i + 1, ...r }));
}
const evolution = (db, userId, modality, limit) => db.prepare(`SELECT * FROM (SELECT id, created_at AS at, rating_after AS rating, delta FROM rating_history
  WHERE user_id=? AND modality_id=? ORDER BY id DESC LIMIT ?) ORDER BY id`).all(userId, modality, limit).map(({ id, ...r }) => r);
function seasonSummary(db, userId, modality, season) {
  const h = db.prepare("SELECT rating_before b, rating_after a FROM rating_history WHERE user_id=? AND modality_id=? AND season_id=? ORDER BY id").all(userId, modality, season);
  return h.length ? { rounds: h.length, startRating: h[0].b, finalRating: h[h.length - 1].a, rank: null } : null;
}
module.exports = { get, applyRound, stats, listStats, history, standings, evolution, seasonSummary };
