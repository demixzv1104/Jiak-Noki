"use strict";
const fs = require("fs"), path = require("path");
const { DatabaseSync } = require("node:sqlite");
// Migraciones aditivas: nunca borran datos. user_version registra la versión aplicada.
const MIGRATIONS = [() => { /* v1: schema.sql */ }];
function openDb(file) {
  if (file !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;");
  db.exec(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
  let v = db.prepare("PRAGMA user_version").get().user_version;
  for (; v < MIGRATIONS.length; v++) { db.exec("BEGIN"); try { MIGRATIONS[v](db); db.exec("PRAGMA user_version = " + (v + 1)); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; } }
  if (file !== ":memory:") try { fs.chmodSync(path.resolve(file), 0o600); } catch (_) {}
  return db;
}
function tx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; }
  catch (e) { try { db.exec("ROLLBACK"); } catch (_) {} throw e; }
}
module.exports = { openDb, tx };
