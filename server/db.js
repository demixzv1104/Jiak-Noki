"use strict";
const fs = require("fs"), path = require("path");
const { DatabaseSync } = require("node:sqlite");
const { BANKS } = require("./content.js");
const { MODALITIES } = require("./modalities.js");

const hasCol = (db, t, c) => db.prepare("PRAGMA table_info(" + t + ")").all().some((r) => r.name === c);
// Migraciones aditivas: nunca borran datos. user_version registra la versión aplicada.
const MIGRATIONS = [
  (db) => { /* v1: schema.sql */ },
  (db) => {
    if (!hasCol(db, "rounds", "state_json")) db.exec("ALTER TABLE rounds ADD COLUMN state_json TEXT");
    if (!hasCol(db, "content_items", "media")) db.exec("ALTER TABLE content_items ADD COLUMN media TEXT");
    if (!hasCol(db, "round_challenges", "answer_text")) db.exec("ALTER TABLE round_challenges ADD COLUMN answer_text TEXT");
  },
  (db) => {   // v3: banco central de vocabulario, curso y repetición espaciada
    const add = (t, c, def) => { if (!hasCol(db, t, c)) db.exec("ALTER TABLE " + t + " ADD COLUMN " + c + " " + def); };
    [["entry_key", "TEXT"], ["kind", "TEXT"], ["pos", "TEXT"], ["topic", "TEXT"], ["lesson_id", "TEXT"], ["variants_json", "TEXT"], ["context", "TEXT"],
      ["example", "TEXT"], ["example_translation", "TEXT"], ["audio_url", "TEXT"], ["audio_status", "TEXT"], ["image_key", "TEXT"], ["sources_json", "TEXT"],
      ["status", "TEXT"], ["notes", "TEXT"], ["related_json", "TEXT"], ["updated_at", "TEXT"]].forEach(([c, d]) => add("content_items", c, d));
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS content_entry_key ON content_items(entry_key) WHERE entry_key IS NOT NULL");
    add("users", "role", "TEXT NOT NULL DEFAULT 'learner'");
    add("rounds", "lesson_id", "TEXT");
    add("rounds", "review", "INTEGER NOT NULL DEFAULT 0");
    db.exec(`
      CREATE TABLE IF NOT EXISTS lesson_progress(
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, lesson_id TEXT NOT NULL,
        studied_at TEXT, completed_at TEXT, best_score REAL, attempts INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(user_id, lesson_id));
      CREATE TABLE IF NOT EXISTS word_progress(            -- repetición espaciada (cajas de Leitner)
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content_id INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
        box INTEGER NOT NULL DEFAULT 0 CHECK(box BETWEEN 0 AND 5), correct INTEGER NOT NULL DEFAULT 0, wrong INTEGER NOT NULL DEFAULT 0,
        first_seen TEXT NOT NULL, last_seen TEXT, due_at TEXT NOT NULL, learned_at TEXT,
        PRIMARY KEY(user_id, content_id));
      CREATE INDEX IF NOT EXISTS wp_due ON word_progress(user_id, due_at);
      CREATE TABLE IF NOT EXISTS learning_events(
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL, lesson_id TEXT, round_id TEXT, detail TEXT, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS lexicon_reviews(           -- bitácora de revisiones lingüísticas (solo inserción)
        id INTEGER PRIMARY KEY AUTOINCREMENT, content_id INTEGER NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
        reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL, from_status TEXT, to_status TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS lexicon_reviews_append_only BEFORE UPDATE ON lexicon_reviews
        BEGIN SELECT RAISE(ABORT, 'lexicon_reviews es de solo inserción'); END;`);
  },
  (db) => {   // v4: diccionario (favoritos y autoevaluación personal; NO es validación lingüística)
    const add = (c, d) => { if (!hasCol(db, "word_progress", c)) db.exec("ALTER TABLE word_progress ADD COLUMN " + c + " " + d); };
    add("favorite", "INTEGER NOT NULL DEFAULT 0");
    add("self_learned_at", "TEXT");
    add("last_grade", "TEXT");
    add("reviews", "INTEGER NOT NULL DEFAULT 0");
  }
];

function openDb(file) {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
  let v = db.prepare("PRAGMA user_version").get().user_version;
  for (; v < MIGRATIONS.length; v++) { db.exec("BEGIN"); try { MIGRATIONS[v](db); db.exec("PRAGMA user_version = " + (v + 1)); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; } }
  const up = db.prepare("INSERT INTO modalities(id,label,active) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET label=excluded.label, active=1");
  Object.entries(MODALITIES).forEach(([id, m]) => up.run(id, m.label));
  seedLexicon(db);
  // Siembra por banco solo si está vacío: no duplica ni reemplaza contenido existente.
  const ins = db.prepare("INSERT INTO content_items(modality_id,label,meaning,difficulty,is_demo,media) VALUES(?,?,?,?,1,?)");
  for (const [bank, items] of Object.entries(BANKS)) {
    if (!db.prepare("SELECT 1 FROM content_items WHERE modality_id=? LIMIT 1").get(bank)) items.forEach((it) => ins.run(bank, it.label, it.meaning, it.difficulty, it.media));
  }
  return db;
}
// Banco central: inserta las entradas de content/lexico.json que aún no existen (por entry_key).
// NUNCA sobrescribe entradas existentes: el estado de revisión que fije un revisor se conserva.
function seedLexicon(db) {
  const { entradas } = require("./content/lexico.json");
  db.prepare("INSERT OR IGNORE INTO modalities(id,label,active) VALUES('lexico','Banco central de vocabulario',0)").run();
  const has = db.prepare("SELECT 1 FROM content_items WHERE entry_key=?");
  const ins = db.prepare(`INSERT INTO content_items(modality_id,label,meaning,difficulty,is_demo,media,entry_key,kind,pos,topic,lesson_id,variants_json,context,
    example,example_translation,audio_url,audio_status,image_key,sources_json,status,notes,related_json,updated_at) VALUES('lexico',?,?,?,0,NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const now = new Date().toISOString();
  db.exec("BEGIN");
  try {
    for (const e of entradas) {
      if (has.get(e.key)) continue;
      ins.run(e.word, e.meaning, e.difficulty, e.key, e.kind, e.pos, e.topic, e.lesson || null, JSON.stringify(e.variants || []), e.context || null,
        e.example || null, e.example_translation || null, e.audio ? e.audio.url : null, e.audio ? e.audio.status : null, e.image || null,
        JSON.stringify(e.sources || []), e.status, e.notes || null, JSON.stringify(e.related || []), now);
    }
    db.exec("COMMIT");
  } catch (err) { db.exec("ROLLBACK"); throw err; }
}
function tx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (e) { try { db.exec("ROLLBACK"); } catch (_) {} throw e; }
}
module.exports = { openDb, tx };
