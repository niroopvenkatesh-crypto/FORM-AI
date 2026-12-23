// # Workout planner — strength and timed exercise catalogues — tests
'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const coach = require('../backend/workouts/coach');
const schedule = require('../backend/workouts/schedule');
const more = require('../backend/workouts/movement-options');
const now = +new Date(2026, 11, 15, 12);
const p = {
  place: 'home',
  gear: [],
  level: 'beginner',
  fatigue: 'fresh',
  days: 4,
  minutes: 30,
  anchor: schedule.day(now),
  checkDay: schedule.day(now),
};
// # Test — Generate a week from sample settings
const week = (options, history = []) =>
  schedule.week(
    {
      ...p,
      ...options,
    },
    history,
    null,
    now,
    coach.suggest,
  );

// # Tests — initialise a temporary database
function database(t) {
  const db = new DatabaseSync(':memory:');
  // # Test — Release test resources after the case finishes
  t.after(() => db.close());
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY); INSERT INTO users VALUES(1),(2);
 CREATE TABLE workouts(id TEXT PRIMARY KEY,name TEXT,category TEXT,duration INTEGER,calories INTEGER,level TEXT,description TEXT,icon TEXT,query TEXT);
 CREATE TABLE workout_logs(id INTEGER PRIMARY KEY,user_id INTEGER,workout_id TEXT,completed_at TEXT DEFAULT CURRENT_TIMESTAMP);`);
  coach.setup(db);
  return db;
}

// # Test — Verify Each new library movement is reachable in a real generated week
test('Each new library movement is reachable in a real generated week', () => {
  const all = [...coach.exercises, ...schedule.activityList];
  // # Test — Count unique exercise IDs across all types
  assert.equal(new Set(all.map((e) => e.id)).size, 619);
  for (const e of [...more.strength, ...more.timedOptions]) {
    const kind = e.kind || 'Strength';
    const days = week({
      gear: e.gear,
      level: e.level,
      preferred: {
        [kind]: e.id,
      },
    });
    // # Test — Locate the preferred movement in the generated week
    const item = days.flatMap((d) => d.items).find((x) => x.id === e.id);
    assert.ok(item, e.name);
    assert.equal(item.kind, kind);
    assert.ok((item.instructions || item.steps).length);
    // # Test — Check that each workout fits the time budget
    assert.ok(days.every((d) => d.minutes <= 30));
  }
});

// # Test — Verify Automatic rotation respects gear, experience, manual choices and rest
test('Automatic rotation respects gear, experience, manual choices and rest', () => {
  const ids = new Set();
  for (let offset = 0; offset < 12; offset++) {
    for (const d of week({
      anchor: p.anchor - offset * 7,
    }))
      for (const item of d.items) {
        if (item.kind === 'Strength') continue;
        const e = schedule.timedCatalog.get(item.id);
        assert.ok(!e.manual && !e.gear.length && e.level === 'beginner');
        ids.add(item.id);
      }
  }
  assert.ok(ids.size > 20);
  const preferred = {
    Strength: 'Push_Up_to_Side_Plank',
    Cardio: 'Jumping_Jacks',
  };
  assert.equal(
    week({
      preferred,
      fatigue: 'high',
    })[0].items.length,
    0,
  );
  // # Test — Check that recovery limits override a cardio preference
  assert.equal(
    week({
      preferred,
      fatigue: 'moderate',
      days: 2,
    })[0].items.some((x) => x.id === 'Jumping_Jacks'),
    false,
  );
  const recent = {
    ms: now - 3600000,
    exercise: 'Push_Up_to_Side_Plank',
    sets: [
      {
        rpe: 6,
      },
    ],
    feedback: 'right',
    muscle: 'chest',
    duration: 6,
  };
  // # Test — Keep a recently trained movement unavailable
  assert.ok(
    !coach
      .suggest(
        {
          ...p,
          preferred,
        },
        [recent],
        now,
      )
      .pool.find((e) => e.id === recent.exercise).available,
  );
});

// # Test — Verify Account preferences, equipment validation, timed logs and personal strength data
test('Account preferences, equipment validation, timed logs and personal strength data', (t) => {
  // # Test — Run a training request against the test database
  const db = database(t),
    call = (m, b) => coach.route(db, 1, m, b);
  const preferred = {
    Cardio: 'Walking_Treadmill',
    Strength: 'Dumbbell_Floor_Press',
    Mobility: 'Arm_Circles',
    Flexibility: 'Childs_Pose',
  };
  // # Test — Confirm that invalid input is rejected
  assert.throws(() =>
    call('PUT', {
      ...p,
      preferred,
    }),
  );
  // # Test — Confirm that invalid input is rejected
  assert.throws(() =>
    call('PUT', {
      ...p,
      preferred: {
        Cardio: 'Arm_Circles',
      },
    }),
  );
  const updated = call('PUT', {
    ...p,
    days: 2,
    level: 'intermediate',
    gear: ['treadmill', 'dumbbell'],
    preferred,
  });
  assert.equal(updated.choices.length, 619);
  assert.deepEqual(call('GET').settings.preferred, preferred);
  assert.equal(coach.route(db, 2, 'GET').settings, null);
  const day = updated.week[0];
  // # Test — Check that all eligible preferences appear in the plan
  assert.ok(Object.values(preferred).every((id) => day.items.some((e) => e.id === id)));
  // # Test — Confirm that invalid input is rejected
  assert.throws(() =>
    call('POST', {
      exercise: 'Rowing_Stationary',
      minutes: 4,
    }),
  );
  const skipped = call('POST', {
    action: 'skip',
    exercise: 'Childs_Pose',
  });
  assert.equal(skipped.week[0].minutes, day.minutes - 3);
  const timed = call('POST', {
    exercise: 'Arm_Circles',
    minutes: 2,
  });
  assert.equal(timed.week[0].logged, 2);
  assert.equal(timed.history[0].sets.length, 0);
  call('POST', {
    exercise: preferred.Strength,
    minutes: 7,
    kcal: 0,
    feedback: 'right',
    sets: Array(3).fill({
      kg: 10,
      reps: 8,
      rpe: 7,
    }),
  });
  assert.equal(coach.personalModel(db, 1).records, 3);
  assert.equal(call('GET').week[0].logged, 9);
});
