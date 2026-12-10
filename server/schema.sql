PRAGMA foreign_keys = ON;

-- ===== Cuentas y perfiles =====
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,                       -- scrypt con sal propia; nunca la contraseña
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','disabled')),
  created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS profiles(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  avatar_key TEXT NOT NULL,                          -- clave de un conjunto cerrado de avatares
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,                   -- SHA-256 del token; el token solo vive en la cookie
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT);

-- ===== Catálogos =====
CREATE TABLE IF NOT EXISTS modalities(id TEXT PRIMARY KEY, label TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS seasons(id TEXT PRIMARY KEY, starts_on TEXT NOT NULL, ends_on TEXT NOT NULL, closed_at TEXT);
CREATE TABLE IF NOT EXISTS content_items(                -- el servidor es dueño de las respuestas correctas
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  modality_id TEXT NOT NULL REFERENCES modalities(id),
  label TEXT NOT NULL, meaning TEXT NOT NULL, difficulty INTEGER NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 1);                  -- 1 = contenido de demostración, no verificado

-- ===== Rondas y desafíos =====
CREATE TABLE IF NOT EXISTS rounds(
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  modality_id TEXT NOT NULL REFERENCES modalities(id),
  status TEXT NOT NULL CHECK(status IN ('in_progress','completed','abandoned','expired')),
  started_at TEXT NOT NULL, expires_at TEXT NOT NULL, completed_at TEXT,
  season_id TEXT, correct INTEGER, total INTEGER, result_json TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_round ON rounds(user_id, modality_id) WHERE status='in_progress';
CREATE TABLE IF NOT EXISTS round_challenges(
  round_id TEXT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  content_id INTEGER NOT NULL REFERENCES content_items(id),
  difficulty INTEGER NOT NULL, options_json TEXT NOT NULL,
  correct_content_id INTEGER NOT NULL, chosen_content_id INTEGER, is_correct INTEGER, answered_at TEXT,
  PRIMARY KEY(round_id, position));

-- ===== RATING (solo lo escribe ratingStore) =====
CREATE TABLE IF NOT EXISTS ratings(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  modality_id TEXT NOT NULL REFERENCES modalities(id),
  rating INTEGER NOT NULL CHECK(rating >= 100), rounds INTEGER NOT NULL CHECK(rounds >= 0),
  peak INTEGER NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY(user_id, modality_id));
CREATE TABLE IF NOT EXISTS rating_history(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  modality_id TEXT NOT NULL REFERENCES modalities(id),
  round_id TEXT NOT NULL UNIQUE REFERENCES rounds(id) ON DELETE CASCADE,   -- una ronda, un solo cambio de rating
  season_id TEXT NOT NULL, rating_before INTEGER NOT NULL, rating_after INTEGER NOT NULL, delta INTEGER NOT NULL,
  score REAL NOT NULL, expected REAL NOT NULL, difficulty REAL NOT NULL, k INTEGER NOT NULL,
  correct INTEGER NOT NULL, total INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS rh_board ON rating_history(modality_id, season_id, user_id, id);

-- ===== XP, nivel, rachas y logros (solo los escribe xpStore) =====
CREATE TABLE IF NOT EXISTS xp_accounts(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  total_xp INTEGER NOT NULL DEFAULT 0 CHECK(total_xp >= 0), level INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS xp_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  round_id TEXT REFERENCES rounds(id) ON DELETE CASCADE,
  type TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount >= 0), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS streaks(
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  current INTEGER NOT NULL DEFAULT 0, best INTEGER NOT NULL DEFAULT 0, last_day TEXT);
CREATE TABLE IF NOT EXISTS daily_activity(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, rounds INTEGER NOT NULL,
  PRIMARY KEY(user_id, day));
CREATE TABLE IF NOT EXISTS user_achievements(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, achievement_id TEXT NOT NULL,
  unlocked_at TEXT NOT NULL, round_id TEXT, PRIMARY KEY(user_id, achievement_id));

-- ===== Temporadas: resultados históricos (el rating NO se reinicia) =====
CREATE TABLE IF NOT EXISTS season_results(
  season_id TEXT NOT NULL REFERENCES seasons(id), modality_id TEXT NOT NULL REFERENCES modalities(id),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  final_rating INTEGER NOT NULL, rank INTEGER NOT NULL, rounds INTEGER NOT NULL,
  PRIMARY KEY(season_id, modality_id, user_id));

-- ===== Protecciones en la propia base de datos =====
CREATE TRIGGER IF NOT EXISTS xp_no_decrease BEFORE UPDATE OF total_xp ON xp_accounts
  WHEN NEW.total_xp < OLD.total_xp BEGIN SELECT RAISE(ABORT, 'La XP no puede disminuir'); END;
CREATE TRIGGER IF NOT EXISTS xp_events_append_only BEFORE UPDATE ON xp_events
  BEGIN SELECT RAISE(ABORT, 'xp_events es de solo inserción'); END;
CREATE TRIGGER IF NOT EXISTS rating_history_append_only BEFORE UPDATE ON rating_history
  BEGIN SELECT RAISE(ABORT, 'rating_history es de solo inserción'); END;
