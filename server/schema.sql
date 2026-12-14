-- LinkGuard — esquema. Minimización de datos: no se guardan IP de clientes, ni tokens en claro, ni contraseñas.
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','disabled')),
  created_at TEXT NOT NULL,
  last_login_at TEXT);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS settings(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  save_history INTEGER NOT NULL DEFAULT 1,
  strip_query INTEGER NOT NULL DEFAULT 1,      -- por defecto NO se guardan parámetros (?…) ni fragmentos (#…) de las URL
  retention_days INTEGER NOT NULL DEFAULT 90 CHECK(retention_days IN (7,30,90,365)),
  updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS analyses(
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  url_display TEXT NOT NULL, host TEXT NOT NULL, registrable TEXT,
  score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 100),
  level TEXT NOT NULL CHECK(level IN ('bajo','moderado','elevado','alto','critico')),
  mode TEXT NOT NULL CHECK(mode IN ('pasivo','activo')),
  coverage_done INTEGER NOT NULL, coverage_total INTEGER NOT NULL,
  report_json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS analyses_user_date ON analyses(user_id, created_at DESC);
-- Estadísticas globales anónimas (sin usuario ni URL): lo único que ve la administración sobre análisis.
CREATE TABLE IF NOT EXISTS daily_stats(
  day TEXT NOT NULL, level TEXT NOT NULL, mode TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(day, level, mode));
CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL, target_user_id INTEGER, detail TEXT, created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS audit_append_only BEFORE UPDATE ON audit_log
  WHEN NOT (OLD.actor_id IS NOT NULL AND NEW.actor_id IS NULL AND OLD.action = NEW.action AND OLD.created_at = NEW.created_at)
  BEGIN SELECT RAISE(ABORT, 'audit_log es de solo inserción'); END;
