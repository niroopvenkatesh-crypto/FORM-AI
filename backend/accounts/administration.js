// # Admin — permissions, statistics and account controls
'use strict';
const exerciseCount = require('../../data/exercises.json').length;

const { groupSessions } = require('../workouts/activity');

// # Database — create tables and apply migrations
function setup(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS account_access (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('admin','member','suspended'))
    );

    CREATE TABLE IF NOT EXISTS hidden_workouts (
      workout_id TEXT PRIMARY KEY REFERENCES workouts(id) ON DELETE CASCADE
    );
  `);
}

// # Admin — read account access
function status(db, id) {
  return db.prepare('SELECT status FROM account_access WHERE user_id=?').get(id)?.status || 'member';
}

// # Admin — persist an access change
function setStatus(db, id, next) {
  db.prepare(
    'INSERT INTO account_access(user_id,status) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET status=excluded.status',
  ).run(id, next);
}
const visible = "id NOT LIKE 'session-%' AND id NOT IN (SELECT workout_id FROM hidden_workouts)";

// # Admin — summarise platform activity
function report(db, predictor, menuCount) {
  const users = db
    .prepare(
      `SELECT u.id,u.name,u.email,date(u.created_at,'localtime') AS joined,
    coalesce(a.status,'member') AS status
    FROM users u LEFT JOIN account_access a ON u.id=a.user_id ORDER BY u.id DESC`,
    )
    .all();
  // # Generate dates including days without workouts
  const days = db
    .prepare(
      `WITH RECURSIVE calendar(day) AS (
    SELECT date('now','localtime','-6 days') UNION ALL SELECT date(day,'+1 day')
    FROM calendar WHERE day<date('now','localtime'))
    SELECT day FROM calendar`,
    )
    .all()
    .map((x) => ({
      ...x,
      count: 0,
    }));
  const rows = db
    .prepare(
      `SELECT id,user_id,unixepoch(completed_at)*1000 AS atMs,
    date(completed_at,'localtime') AS date FROM workout_logs
    WHERE date(completed_at,'localtime') BETWEEN ? AND ?`,
    )
    .all(days[0].day, days[6].day);
  const grouped = new Map();
  for (const r of rows) {
    if (!grouped.has(r.user_id)) grouped.set(r.user_id, []);
    grouped.get(r.user_id).push(r);
  }
  // # Admin activity — group each member separately to avoid merging simultaneous workouts
  for (const logs of grouped.values()) {
    groupSessions(logs);
    // # Count each session once on its starting day
    for (const r of logs) {
      if (r.id !== r.sessionId) continue;
      const day = days.find((d) => d.day === r.date);
      if (day) day.count++;
    }
  }
  const workouts = db
    .prepare(
      `SELECT id,name,category,duration,level,(${visible}) AS visible
    FROM workouts WHERE id NOT LIKE 'session-%' ORDER BY category,name`,
    )
    .all();
  const imported = db
    .prepare(
      `SELECT exercise_title AS name,count(*) AS sets FROM dataset_workout_sets
    GROUP BY exercise_title ORDER BY sets DESC,name`,
    )
    .all();
  // # Index usable sets by exercise name
  const counts = new Map(predictor.exercises.map((x) => [x.name, x.records]));
  // # Rep predictor — include supplementary sets without modifying account records
  for (const [name, histories] of predictor.extra || []) {
    // # Find the matching exercise across imports
    let item = imported.find((x) => x.name === name);
    if (!item) {
      item = { name, sets: 0 };
      imported.push(item);
    }
    // # Combine record counts across separate histories
    item.sets += histories.reduce((sum, log) => sum + log.sets.length, 0);
  }
  // # Show the most recorded movements first
  imported.sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name));
  for (const row of imported) row.usable = counts.get(row.name) || 0;
  return {
    users,
    days,
    workouts,
    imported,
    menuCount,
    librarySize: exerciseCount,
  };
}

// # Admin — update access or workout visibility
function change(db, body, sessions) {
  if (body?.action === 'account' && Number.isSafeInteger(body.id) && typeof body.suspended === 'boolean') {
    if (!db.prepare('SELECT id FROM users WHERE id=?').get(body.id) || status(db, body.id) === 'admin')
      return false;
    setStatus(db, body.id, body.suspended ? 'suspended' : 'member');
    if (body.suspended) {
      if (sessions.revoke) sessions.revoke(body.id);
      else for (const [key, value] of sessions) if (value.id === body.id) sessions.delete(key);
    }
    return true;
  }
  if (body?.action === 'workout' && typeof body.id === 'string' && typeof body.visible === 'boolean') {
    if (!db.prepare("SELECT id FROM workouts WHERE id=? AND id NOT LIKE 'session-%'").get(body.id))
      return false;
    db.prepare(
      body.visible
        ? 'DELETE FROM hidden_workouts WHERE workout_id=?'
        : 'INSERT OR IGNORE INTO hidden_workouts VALUES(?)',
    ).run(body.id);
    return true;
  }
  return false;
}

module.exports = {
  setup,
  status,
  setStatus,
  visible,
  report,
  change,
};
