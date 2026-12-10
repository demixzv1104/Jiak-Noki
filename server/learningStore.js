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
// Autoevaluación con tarjetas o modo de estudio (diccionario). Misma escala de cajas que los juegos:
//   again («no la recordé») → caja 0, repasar ya · hard («necesito practicarla») → misma caja (mín. 1), mañana
//   good → sube 1 caja · easy («ya la conozco») → sube 2 cajas.
const GRADES = ["again", "hard", "good", "easy"];
function recordGrade(db, userId, contentId, grade, at) {
  ensureWord(db, userId, contentId, at);
  const w = db.prepare("SELECT box FROM word_progress WHERE user_id=? AND content_id=?").get(userId, contentId);
  const box = grade === "again" ? 0 : grade === "hard" ? Math.max(1, w.box) : Math.min(5, w.box + (grade === "easy" ? 2 : 1));
  const due = grade === "again" ? at : addDays(at, grade === "hard" ? 1 : INTERVAL_DAYS[box]);
  db.prepare(`UPDATE word_progress SET box=?, correct=correct+?, wrong=wrong+?, last_seen=?, due_at=?, last_grade=?, reviews=reviews+1,
    learned_at=CASE WHEN ?>=? THEN COALESCE(learned_at, ?) ELSE learned_at END WHERE user_id=? AND content_id=?`)
    .run(box, grade === "again" ? 0 : 1, grade === "again" ? 1 : 0, at, due, grade, box, LEARNED_BOX, at, userId, contentId);
  return { box, dueAt: due };
}
function setFavorite(db, userId, contentId, fav, at) { ensureWord(db, userId, contentId, at); db.prepare("UPDATE word_progress SET favorite=? WHERE user_id=? AND content_id=?").run(fav ? 1 : 0, userId, contentId); }
// «Marcar como aprendida» es una decisión PERSONAL del usuario; no cambia el estado de validación lingüística de la palabra.
function setSelfLearned(db, userId, contentId, learned, at) {
  ensureWord(db, userId, contentId, at);
  if (learned) db.prepare(`UPDATE word_progress SET self_learned_at=COALESCE(self_learned_at, ?), box=MAX(box, ?), due_at=CASE WHEN box < ? THEN ? ELSE due_at END,
      learned_at=COALESCE(learned_at, ?) WHERE user_id=? AND content_id=?`).run(at, LEARNED_BOX, LEARNED_BOX, addDays(at, INTERVAL_DAYS[LEARNED_BOX]), at, userId, contentId);
  else db.prepare("UPDATE word_progress SET self_learned_at=NULL, learned_at=NULL, box=MIN(box, 1), due_at=? WHERE user_id=? AND content_id=?").run(at, userId, contentId);
}
const markSeen = (db, userId, contentId, at) => ensureWord(db, userId, contentId, at);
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
// Palabras ya estudiadas que aún no se dominan (para que aparezcan en los juegos tras verlas en el diccionario).
const studiedIds = (db, userId, limit) => db.prepare("SELECT content_id AS id FROM word_progress WHERE user_id=? AND box<3 ORDER BY COALESCE(last_seen, first_seen) DESC LIMIT ?").all(userId, limit).map((r) => r.id);
const wordMap = (db, userId) => new Map(db.prepare("SELECT content_id, box, correct, wrong, due_at, learned_at, favorite, self_learned_at, last_grade, reviews, first_seen FROM word_progress WHERE user_id=?").all(userId).map((r) => [r.content_id, r]));
function summary(db, userId, now) {
  const w = db.prepare(`SELECT COUNT(*) seen, SUM(box>=?) learned, SUM(due_at<=? AND (correct+wrong)>0) due, SUM(correct) c, SUM(wrong) x FROM word_progress WHERE user_id=?`).get(LEARNED_BOX, now, userId);
  return { wordsSeen: w.seen || 0, wordsLearned: w.learned || 0, dueForReview: w.due || 0, answersCorrect: w.c || 0, answersWrong: w.x || 0 };
}
const topErrors = (db, userId, limit) => db.prepare(`SELECT c.entry_key AS key, c.label AS word, c.meaning, w.wrong, w.correct, w.box FROM word_progress w JOIN content_items c ON c.id=w.content_id
  WHERE w.user_id=? AND w.wrong>0 ORDER BY w.wrong DESC, w.box ASC LIMIT ?`).all(userId, limit);
const history = (db, userId, limit) => db.prepare("SELECT type, lesson_id AS lessonId, detail, created_at AS at FROM learning_events WHERE user_id=? ORDER BY id DESC LIMIT ?").all(userId, limit)
  .map((e) => ({ ...e, detail: e.detail ? JSON.parse(e.detail) : null }));
module.exports = { INTERVAL_DAYS, LEARNED_BOX, GRADES, studiedIds, recordGrade, setFavorite, setSelfLearned, markSeen, recordAnswer, markStudied, recordLessonAttempt, lessonRows, dueIds, wordMap, summary, topErrors, history };
