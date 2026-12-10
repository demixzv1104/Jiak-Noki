"use strict";
/* ÚNICO módulo que escribe el progreso de aprendizaje: lecciones, palabras (repetición espaciada) e historial.
   No toca rating ni XP: esos siguen en ratingStore y xpStore. */

// Repetición espaciada con cajas de Leitner. Caja 0 = repasar ya; caja 5 = dominada (vuelve cada 30 días, nunca desaparece).
const INTERVAL_DAYS = [0, 1, 3, 7, 14, 30];
const LEARNED_BOX = 2;               // una palabra cuenta como «aprendida» desde la caja 2 (dos aciertos seguidos)
const addDays = (iso, d) => new Date(new Date(iso).getTime() + d * 864e5).toISOString();

function ensureWord(db, userId, contentId, at) {
  db.prepare("INSERT OR IGNORE INTO word_progress(user_id,content_id,box,correct,wrong,first_seen,due_at) VALUES(?,?,0,0,0,?,?)").run(userId, contentId, at, at);
}
// Registra una respuesta: acierto → sube de caja y se espacia; error → vuelve a la caja 0 y se repasa pronto.
function recordAnswer(db, userId, contentId, ok, at) {
  ensureWord(db, userId, contentId, at);
  const w = db.prepare("SELECT box, learned_at FROM word_progress WHERE user_id=? AND content_id=?").get(userId, contentId);
  const box = ok ? Math.min(5, w.box + 1) : 0;
  const due = ok ? addDays(at, INTERVAL_DAYS[box]) : at;
  db.prepare(`UPDATE word_progress SET box=?, correct=correct+?, wrong=wrong+?, last_seen=?, due_at=?, learned_at=COALESCE(learned_at, ?)
    WHERE user_id=? AND content_id=?`).run(box, ok ? 1 : 0, ok ? 0 : 1, at, due, box >= LEARNED_BOX ? at : null, userId, contentId);
  return { box, due };
}
function markStudied(db, userId, lessonId, contentIds, at) {
  db.prepare(`INSERT INTO lesson_progress(user_id,lesson_id,studied_at) VALUES(?,?,?)
    ON CONFLICT(user_id,lesson_id) DO UPDATE SET studied_at=COALESCE(studied_at, excluded.studied_at)`).run(userId, lessonId, at);
  contentIds.forEach((id) => ensureWord(db, userId, id, at));
  event(db, userId, "lesson_studied", lessonId, null, null, at);
}
// Completa una lección (lectura o evaluación aprobada). Guarda el mejor resultado y los intentos.
function recordLessonAttempt(db, userId, lessonId, score, passed, roundId, at) {
  db.prepare(`INSERT INTO lesson_progress(user_id,lesson_id,studied_at,completed_at,best_score,attempts) VALUES(?,?,?,?,?,1)
    ON CONFLICT(user_id,lesson_id) DO UPDATE SET attempts=attempts+1, best_score=MAX(COALESCE(best_score,0), excluded.best_score),
      completed_at=COALESCE(completed_at, excluded.completed_at)`).run(userId, lessonId, at, passed ? at : null, score);
  event(db, userId, passed ? "lesson_completed" : "lesson_attempt", lessonId, roundId, JSON.stringify({ score }), at);
}
function event(db, userId, type, lessonId, roundId, detail, at) {
  db.prepare("INSERT INTO learning_events(user_id,type,lesson_id,round_id,detail,created_at) VALUES(?,?,?,?,?,?)").run(userId, type, lessonId, roundId, detail, at);
}
const lessonRows = (db, userId) => db.prepare("SELECT lesson_id AS id, studied_at AS studiedAt, completed_at AS completedAt, best_score AS bestScore, attempts FROM lesson_progress WHERE user_id=?").all(userId);
// Palabras practicadas cuyo repaso ya venció (primero las de caja más baja).
const dueIds = (db, userId, now, limit) => db.prepare(`SELECT content_id AS id FROM word_progress WHERE user_id=? AND due_at<=? AND (correct+wrong)>0
  ORDER BY box ASC, due_at ASC LIMIT ?`).all(userId, now, limit).map((r) => r.id);
const wordMap = (db, userId) => new Map(db.prepare("SELECT content_id, box, correct, wrong, due_at, learned_at FROM word_progress WHERE user_id=?").all(userId).map((r) => [r.content_id, r]));
function summary(db, userId, now) {
  const w = db.prepare(`SELECT COUNT(*) seen, SUM(box>=?) learned, SUM(due_at<=? AND (correct+wrong)>0) due, SUM(correct) c, SUM(wrong) x FROM word_progress WHERE user_id=?`).get(LEARNED_BOX, now, userId);
  return { wordsSeen: w.seen || 0, wordsLearned: w.learned || 0, dueForReview: w.due || 0, answersCorrect: w.c || 0, answersWrong: w.x || 0 };
}
const topErrors = (db, userId, limit) => db.prepare(`SELECT c.entry_key AS key, c.label AS word, c.meaning, w.wrong, w.correct, w.box FROM word_progress w JOIN content_items c ON c.id=w.content_id
  WHERE w.user_id=? AND w.wrong>0 ORDER BY w.wrong DESC, w.box ASC LIMIT ?`).all(userId, limit);
const history = (db, userId, limit) => db.prepare("SELECT type, lesson_id AS lessonId, detail, created_at AS at FROM learning_events WHERE user_id=? ORDER BY id DESC LIMIT ?").all(userId, limit)
  .map((e) => ({ ...e, detail: e.detail ? JSON.parse(e.detail) : null }));
module.exports = { INTERVAL_DAYS, LEARNED_BOX, recordAnswer, markStudied, recordLessonAttempt, lessonRows, dueIds, wordMap, summary, topErrors, history };
