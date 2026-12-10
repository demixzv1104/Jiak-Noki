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
  // Siembra por banco solo si está vacío: no duplica ni reemplaza contenido existente.
  const ins = db.prepare("INSERT INTO content_items(modality_id,label,meaning,difficulty,is_demo,media) VALUES(?,?,?,?,1,?)");
  for (const [bank, items] of Object.entries(BANKS)) {
    if (!db.prepare("SELECT 1 FROM content_items WHERE modality_id=? LIMIT 1").get(bank)) items.forEach((it) => ins.run(bank, it.label, it.meaning, it.difficulty, it.media));
  }
  return db;
}
function tx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (e) { try { db.exec("ROLLBACK"); } catch (_) {} throw e; }
}
module.exports = { openDb, tx };
