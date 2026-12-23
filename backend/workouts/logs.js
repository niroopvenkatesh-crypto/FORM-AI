// # Workout log storage — quick entries use the catalogue, custom entries own their details.
'use strict';
const { rebuild } = require('../migrations');

// Never recycle a deleted ID, even if another browser tab still shows that entry.
const logColumns = `
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workout_id TEXT REFERENCES workouts(id),
  completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  name TEXT, category TEXT, duration INTEGER, calories INTEGER,
  CHECK (workout_id IS NOT NULL OR
    (name IS NOT NULL AND category IS NOT NULL AND duration IS NOT NULL AND calories IS NOT NULL))`;

// # Convert the old, reserved session IDs in place, keeping log IDs and set history.
function upgradeLogs(db) {
  const fields = db.prepare('PRAGMA table_info(workout_logs)').all();
  if (!fields.some((f) => f.name === 'duration')) {
    rebuild(db, 'workout_logs', logColumns);
    // Identify the reserved UUIDs, including orphaned rows left by older versions.
    db.exec(`CREATE TEMP TABLE generated_workouts(id TEXT PRIMARY KEY)`);
    const remember = db.prepare('INSERT INTO generated_workouts VALUES (?)');
    for (const { id } of db.prepare("SELECT id FROM workouts WHERE id LIKE 'session-%'").iterate()) {
      if (/^session-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) remember.run(id);
    }
    db.exec(`UPDATE workout_logs AS log SET
      (name,category,duration,calories) = (
        SELECT name,category,duration,calories FROM workouts WHERE id=log.workout_id
      ), workout_id=NULL
      WHERE workout_id IN (SELECT id FROM generated_workouts);`);
    if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='hidden_workouts'").get()) {
      db.exec('DELETE FROM hidden_workouts WHERE workout_id IN (SELECT id FROM generated_workouts)');
    }
    db.exec(`DELETE FROM workouts WHERE id IN (SELECT id FROM generated_workouts);
      DROP TABLE temp.generated_workouts;`);
  }

  // # Common history for the dashboard, the coach and the meal planner.
  db.exec(`CREATE INDEX IF NOT EXISTS log_user_date ON workout_logs(user_id,completed_at);
    CREATE VIEW IF NOT EXISTS workout_history AS
    SELECT l.id,l.user_id,l.workout_id,l.completed_at,
      coalesce(l.name,w.name) AS name,coalesce(l.category,w.category) AS category,
      coalesce(l.duration,w.duration) AS duration,coalesce(l.calories,w.calories) AS calories
    FROM workout_logs l LEFT JOIN workouts w ON w.id=l.workout_id`);
}

// # Save the activity and its exercise details atomically.
function recordTraining(db, userId, entry) {
  db.exec('BEGIN');
  try {
    const log = db
      .prepare(
        `INSERT INTO workout_logs(user_id,name,category,duration,calories)
      VALUES(?,?,?,?,?)`,
      )
      .run(userId, entry.name, entry.category, entry.minutes, entry.kcal);
    db.prepare(
      `INSERT INTO training_sessions(log_id,exercise,feedback,sets,fatigue,measurements)
      VALUES(?,?,?,?,?,?)`,
    ).run(
      log.lastInsertRowid,
      entry.exercise,
      entry.feedback,
      JSON.stringify(entry.sets),
      entry.fatigue,
      entry.measurements ?? null,
    );
    if (entry.assessment) {
      const a = entry.assessment;
      db.prepare('INSERT INTO rep_checks(log_id,attempted,scored,hits,absolute_error) VALUES(?,?,?,?,?)').run(
        log.lastInsertRowid,
        a.attempted,
        a.scored,
        a.hits,
        a.error,
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

module.exports = { logColumns, upgradeLogs, recordTraining };
