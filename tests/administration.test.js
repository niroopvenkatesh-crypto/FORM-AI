// # Admin — permissions, statistics and account controls — tests
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const admin = require('../backend/accounts/administration');

// # Tests — prepare sample accounts
function setup(t) {
  const db = new DatabaseSync(':memory:');
  // # Test — Release test resources after the case finishes
  t.after(() => db.close());
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,name,email,created_at DEFAULT CURRENT_TIMESTAMP);
   INSERT INTO users(id,name) VALUES (1,'Owner'),(2,'Member');
   CREATE TABLE workouts(id TEXT PRIMARY KEY,name,category,duration,level);
   INSERT INTO workouts(id) VALUES ('pushups'),('session-test');
   CREATE TABLE workout_logs(id INTEGER PRIMARY KEY,user_id,completed_at DEFAULT CURRENT_TIMESTAMP);
   INSERT INTO workout_logs(user_id) VALUES (1),(2),(2);
   CREATE TABLE dataset_workout_sets(exercise_title);`);
  admin.setup(db);
  admin.setup(db);
  admin.setStatus(db, 1, 'admin');
  return db;
}

// # Test — Verify Roles default to member and suspension clears all matching sessions only
test('Roles default to member and suspension clears all matching sessions only', (t) => {
  const db = setup(t);
  const sessions = new Map([
    [
      'a',
      {
        id: 1,
      },
    ],
    [
      'b',
      {
        id: 2,
      },
    ],
    [
      'c',
      {
        id: 2,
      },
    ],
  ]);
  assert.equal(admin.status(db, 2), 'member');
  const suspend = {
    action: 'account',
    id: 2,
    suspended: true,
  };
  assert.equal(
    admin.change(
      db,
      {
        ...suspend,
        id: 1,
      },
      sessions,
    ),
    false,
  );
  assert.equal(
    admin.change(
      db,
      {
        ...suspend,
        id: 4,
      },
      sessions,
    ),
    false,
  );
  assert.equal(
    admin.change(
      db,
      {
        ...suspend,
        suspended: 'false',
      },
      sessions,
    ),
    false,
  );
  assert.ok(admin.change(db, suspend, sessions));
  assert.deepEqual([...sessions.keys()], ['a']);
  assert.equal(admin.status(db, 2), 'suspended');
  assert.ok(
    admin.change(
      db,
      {
        ...suspend,
        suspended: false,
      },
      sessions,
    ),
  );
  assert.equal(admin.status(db, 2), 'member');
});

// # Test — Verify Quick Log hides and restores exercises without modifying recorded sessions
test('Quick Log hides and restores exercises without modifying recorded sessions', (t) => {
  const db = setup(t);
  const hide = {
    action: 'workout',
    id: 'pushups',
    visible: false,
  };
  // # Test — Count exercises visible to members
  const count = () => db.prepare('SELECT count(*) AS n FROM workouts WHERE ' + admin.visible).get().n;
  assert.equal(count(), 1);
  assert.equal(
    admin.change(db, {
      ...hide,
      id: 'session-test',
    }),
    false,
  );
  assert.ok(admin.change(db, hide));
  assert.equal(count(), 0);
  assert.ok(
    admin.change(db, {
      ...hide,
      visible: true,
    }),
  );
  assert.equal(count(), 1);
  const report = admin.report(
    db,
    {
      exercises: [],
    },
    550,
  );
  assert.equal(report.workouts.length, 1);
  assert.equal(report.days.at(-1).count, 2);
  assert.equal(report.users.length, 2);
});

// # Midnight boundary — ignore a row that no longer belongs to the displayed dates.
test('a date outside the seven-day calendar cannot break the admin report', (t) => {
  const db = setup(t);
  const original = db.prepare.bind(db);
  t.mock.method(db, 'prepare', (sql) => {
    if (sql.includes('FROM workout_logs')) {
      return { all: () => [{ user_id: 1, id: 1, atMs: 0, date: '1970-01-01' }] };
    }
    return original(sql);
  });
  const report = admin.report(db, { exercises: [] }, 0);
  assert.equal(report.days.length, 7);
  assert.ok(report.days.every((d) => d.count === 0));
});
