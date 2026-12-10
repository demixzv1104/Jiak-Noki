"use strict";
/* ÚNICO módulo que escribe XP, nivel, rachas, actividad diaria y logros. No toca tablas de rating. */
const getAccount = (db, u) => db.prepare("SELECT total_xp AS total, level FROM xp_accounts WHERE user_id=?").get(u);
const getStreak = (db, u) => { const s = db.prepare("SELECT current, best, last_day AS lastDay FROM streaks WHERE user_id=?").get(u); return s || { current: 0, best: 0, lastDay: null }; };
const getDailyRounds = (db, u, day) => (db.prepare("SELECT rounds FROM daily_activity WHERE user_id=? AND day=?").get(u, day) || { rounds: 0 }).rounds;
const getAchievements = (db, u) => db.prepare("SELECT achievement_id id, unlocked_at at FROM user_achievements WHERE user_id=? ORDER BY unlocked_at").all(u);
const countCompletedRounds = (db, u) => db.prepare("SELECT COUNT(*) n FROM rounds WHERE user_id=? AND status='completed'").get(u).n;

function applyRound(db, p) { // p: { userId, roundId, at, day, events, level, streak, achievements }
  const ins = db.prepare("INSERT INTO xp_events(user_id,round_id,type,amount,created_at) VALUES(?,?,?,?,?)");
  let gained = 0;
  for (const e of p.events) { ins.run(p.userId, p.roundId, e.type, e.amount, p.at); gained += e.amount; }
  db.prepare("UPDATE xp_accounts SET total_xp=total_xp+?, level=?, updated_at=? WHERE user_id=?").run(gained, p.level, p.at, p.userId);
  db.prepare(`INSERT INTO streaks(user_id,current,best,last_day) VALUES(?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET current=excluded.current, best=excluded.best, last_day=excluded.last_day`).run(p.userId, p.streak.current, p.streak.best, p.streak.lastDay);
  db.prepare(`INSERT INTO daily_activity(user_id,day,rounds) VALUES(?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET rounds=rounds+1`).run(p.userId, p.day);
  const ach = db.prepare("INSERT OR IGNORE INTO user_achievements(user_id,achievement_id,unlocked_at,round_id) VALUES(?,?,?,?)");
  p.achievements.forEach((id) => ach.run(p.userId, id, p.at, p.roundId));
  return gained;
}
const recentEvents = (db, u, limit) => db.prepare("SELECT type, amount, round_id AS roundId, created_at AS at FROM xp_events WHERE user_id=? ORDER BY id DESC LIMIT ?").all(u, limit);
module.exports = { getAccount, getStreak, getDailyRounds, getAchievements, countCompletedRounds, applyRound, recentEvents };
