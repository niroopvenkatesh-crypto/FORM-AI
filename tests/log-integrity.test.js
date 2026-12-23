// # Upgrade original schema fixtures in memory. No access to member data.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { openDatabase } = require('../backend/database');
const coach = require('../backend/workouts/coach');
const personal = require('../backend/accounts/personal');
const { activityFor } = require('../backend/workouts/activity');

function legacy(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id INTEGER PRIMARY KEY);
    INSERT INTO users VALUES(1),(2);
    CREATE TABLE fitness_profiles(user_id INTEGER PRIMARY KEY REFERENCES users(id),data TEXT NOT NULL);
    CREATE TABLE training_preferences(user_id INTEGER PRIMARY KEY REFERENCES users(id),data TEXT);
    CREATE TABLE skipped_lifts(user_id INTEGER REFERENCES users(id),exercise TEXT,day INTEGER,PRIMARY KEY(user_id,exercise,day));
    CREATE TABLE ratings(user_id INTEGER REFERENCES users(id),meal TEXT,stars INTEGER,PRIMARY KEY(user_id,meal));
    CREATE TABLE plan_days(user_id INTEGER REFERENCES users(id),day TEXT,settings TEXT,meals TEXT,PRIMARY KEY(user_id,day));
    CREATE TABLE saved_weeks(id INTEGER PRIMARY KEY,user_id INTEGER REFERENCES users(id),day TEXT,created TEXT,data TEXT);
    CREATE TABLE food_log(id INTEGER PRIMARY KEY,user_id INTEGER REFERENCES users(id),day TEXT,name TEXT,kcal REAL,protein REAL,carbs REAL,fat REAL);
    CREATE INDEX intake_by_day ON food_log(user_id,day);
    CREATE INDEX saved_days ON saved_weeks(day);
    INSERT INTO fitness_profiles VALUES(1,'{}'),(2,'{}');
    INSERT INTO training_preferences VALUES(1,'{}');
    INSERT INTO skipped_lifts VALUES(1,'march',100);
    INSERT INTO ratings VALUES(1,'rice',5),(2,'rice',3);
    INSERT INTO plan_days VALUES(1,'2026-01-01','{}','[]');
    INSERT INTO saved_weeks VALUES(51,1,'2026-01-01','2025-12-31','[]');
    INSERT INTO food_log VALUES(15,1,'2026-01-01','Rice',123,2,25,1);
    CREATE TABLE workouts(id TEXT PRIMARY KEY,name TEXT,category TEXT,duration INTEGER,calories INTEGER);
    CREATE TABLE workout_logs(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      workout_id TEXT NOT NULL REFERENCES workouts(id),completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE training_sessions(log_id INTEGER PRIMARY KEY REFERENCES workout_logs(id) ON DELETE CASCADE,
      exercise TEXT,feedback TEXT,sets TEXT,fatigue TEXT,measurements TEXT);
    INSERT INTO workouts VALUES
      ('pushups','Pushups','Strength',15,80),
      ('session-12345678-1234-4321-8123-123456789abc','Squat','Strength',17,120),
      ('session-00000000-0000-4000-8000-000000000000','Orphan','Cardio',5,0);
    INSERT INTO workout_logs VALUES
      (80,1,'session-12345678-1234-4321-8123-123456789abc','2026-01-01 11:30:00'),
      (81,2,'pushups','2026-01-01 11:40:00');
    INSERT INTO training_sessions VALUES(80,'squat','easy','[{"kg":5}]','fresh','{"age":21}');`);
  return db;
}

test('migrations preserve logs, snapshots, custom indexes and other members across restarts', (t) => {
  const db = legacy(t);
  for (let i = 0; i < 2; i++) {
    coach.setup(db);
    personal.setup(db);
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db.prepare('SELECT count(*) n FROM workouts').get().n, 1);
    assert.equal(db.prepare('SELECT count(*) n FROM workout_history').get().n, 2);
    assert.equal(
      db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name IN ('intake_by_day','saved_days')").get().n,
      2,
    );
    assert.equal(db.prepare('SELECT name FROM food_log WHERE id=15').get().name, 'Rice');
    assert.deepEqual(
      { ...db.prepare('SELECT * FROM workout_history WHERE id=80').get() },
      {
        id: 80,
        user_id: 1,
        workout_id: null,
        completed_at: '2026-01-01 11:30:00',
        name: 'Squat',
        category: 'Strength',
        duration: 17,
        calories: 120,
      },
    );
    assert.equal(
      db.prepare('SELECT measurements FROM training_sessions WHERE log_id=80').get().measurements,
      '{"age":21}',
    );
  }
  db.exec('DELETE FROM users WHERE id=1');
  for (const table of [
    'fitness_profiles',
    'training_preferences',
    'skipped_lifts',
    'ratings',
    'plan_days',
    'saved_weeks',
    'food_log',
    'workout_logs',
  ]) {
    assert.equal(db.prepare('SELECT count(*) n FROM ' + table + ' WHERE user_id=1').get().n, 0, table);
  }
  assert.equal(db.prepare('SELECT count(*) n FROM training_sessions').get().n, 0);
  assert.equal(db.prepare('SELECT stars FROM ratings WHERE user_id=2').get().stars, 3);
  assert.equal(db.prepare('SELECT name FROM workout_history WHERE id=81').get().name, 'Pushups');
});

test('failed upgrades restore original rows, table definitions and foreign key enforcement', (t) => {
  const db = legacy(t);
  db.exec("PRAGMA foreign_keys=OFF; INSERT INTO ratings VALUES(99,'unknown',5); PRAGMA foreign_keys=ON;");
  assert.throws(() => coach.setup(db), /foreign key/);
  assert.throws(() => personal.setup(db), /foreign key/);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.equal(db.prepare('SELECT count(*) n FROM workouts').get().n, 3);
  assert.equal(db.prepare('SELECT count(*) n FROM training_sessions').get().n, 1);
  assert.equal(db.prepare('PRAGMA foreign_key_list(ratings)').get().on_delete, 'NO ACTION');
  assert.equal(db.prepare('SELECT count(*) n FROM ratings').get().n, 3);
  assert.equal(db.prepare('PRAGMA table_info(workout_logs)').all().length, 4);
});

test('strength and timed sessions never grow the catalogue, deletion recalculates history', (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  coach.setup(db);
  db.exec("INSERT INTO users(id,name,email,password_hash) VALUES(1,'Tester','test@example.org','unused')");
  const catalogue = () => db.prepare('SELECT count(*) n FROM workouts').get().n;
  const before = catalogue();
  coach.route(db, 1, 'PUT', { level: 'beginner', place: 'home', gear: [], fatigue: 'fresh' });
  const lift = {
    exercise: 'Pushups',
    feedback: 'right',
    minutes: 15,
    kcal: 80,
    sets: Array(3).fill({ kg: 0, reps: 10, rpe: 6 }),
  };
  const strength = coach.route(db, 1, 'POST', lift).history[0];
  const walk = coach.route(db, 1, 'POST', { exercise: 'easy-walk', minutes: 13 }).history[0];
  assert.equal(catalogue(), before);
  assert.equal(coach.personalModel(db, 1).records, 3);
  // Use the same current UTC instant for both rows across time zones.
  db.exec('UPDATE workout_logs SET completed_at=CURRENT_TIMESTAMP');
  assert.equal(activityFor(db, 1).days[6].minutes, 28);
  assert.equal(activityFor(db, 1).sessions, 1);
  db.prepare('DELETE FROM workout_logs WHERE id=?').run(strength.id);
  assert.equal(activityFor(db, 1).days[6].minutes, 13);
  assert.equal(activityFor(db, 1).calories, 0);
  assert.equal(coach.personalModel(db, 1).records, 0);
  assert.equal(db.prepare('SELECT log_id FROM training_sessions').get().log_id, walk.id);
  db.exec('DELETE FROM workout_logs');
  assert.equal(activityFor(db, 1).sessions, 0);
  assert.ok(coach.route(db, 1, 'POST', lift).history[0].id > walk.id);
  assert.equal(catalogue(), before);
});

// # Upgrade the already-cascading Step 6 schema without losing rows or indexes.
test('food IDs remain retired after migration, deletion and restart', (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY);
    INSERT INTO users VALUES(1);
    CREATE TABLE food_log(id INTEGER PRIMARY KEY,user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      day TEXT,name TEXT,kcal REAL,protein REAL,carbs REAL,fat REAL);
    CREATE INDEX food_day_test ON food_log(day);
    INSERT INTO food_log VALUES(42,1,'2026-01-01','Rice',123,2,25,1)`);
  const before = db.prepare('SELECT * FROM food_log').get();
  personal.setup(db);
  assert.deepEqual(db.prepare('SELECT * FROM food_log').get(), before);
  assert.ok(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='food_day_test'").get());
  db.exec('DELETE FROM food_log');
  personal.setup(db);
  const next = db.prepare('INSERT INTO food_log(user_id,name) VALUES(1,?)').run('Lunch');
  assert.ok(next.lastInsertRowid > 42);
  db.exec('DELETE FROM users');
  assert.equal(db.prepare('SELECT count(*) AS n FROM food_log').get().n, 0);
});
