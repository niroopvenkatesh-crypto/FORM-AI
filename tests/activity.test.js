// # Dashboard — workout sessions and calorie totals — tests
const { openDatabase } = require('../backend/database');
const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { weekRange, activityFor, workoutScore } = require('../backend/workouts/activity');
const { makePlan } = require('../backend/nutrition/planner');
process.env.TZ = 'Asia/Kolkata';

// # Test — Verify Sunday stays in the correct local week and Monday starts the next
test('Sunday stays in the correct local week and Monday starts the next', () => {
  assert.deepEqual(weekRange(new Date('2026-12-13T18:29:00Z')), {
    start: '2026-12-07',
    end: '2026-12-14',
  });
  assert.deepEqual(weekRange(new Date('2026-12-13T18:30:00Z')), {
    start: '2026-12-14',
    end: '2026-12-21',
  });
});

// # Test — Verify Rolling seven local days exclude other accounts, future and older dates
test('Rolling seven local days exclude other accounts, future and older dates', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE workout_logs(id INTEGER PRIMARY KEY,user_id INTEGER,workout_id TEXT,completed_at TEXT);
 CREATE TABLE workouts(id TEXT,name TEXT,category TEXT,duration INTEGER,calories INTEGER);
 INSERT INTO workouts VALUES('a','A','Strength',12,65),('b','B','Cardio',10,90),('c','C','Mobility',10,25);
 INSERT INTO workout_logs(user_id,workout_id,completed_at) VALUES
 (1,'a','2026-12-13 18:30:00'),(2,'a','2026-12-13 18:30:01'),(1,'b','2026-12-13 19:00:00'),
 (1,'c','2026-12-07 18:30:00'),(1,'b','2026-12-07 18:29:59'),(1,'a','2026-12-14 18:30:00');`);
  // Exercise the same legacy-to-current upgrade as a real installation.
  db.exec(
    'CREATE TABLE users(id INTEGER PRIMARY KEY); INSERT INTO users VALUES (1),(2); CREATE UNIQUE INDEX workout_key ON workouts(id);',
  );
  require('../backend/workouts/coach').setup(db);
  const a = activityFor(db, 1, new Date('2026-12-14T05:00:00Z'));
  assert.equal(a.sessions, 2);
  assert.equal(a.calories, 180);
  assert.equal(a.days[6].calories, 155);
  assert.equal(a.strength, 65);
  assert.equal(a.cardio, 90);
  assert.equal(a.days[6].minutes, 22);
  assert.equal(activityFor(db, 3).sessions, 0);
  db.close();
});

// # Test — Verify Workout mix reranks meals without changing the chosen calorie target or filters
test('Workout mix reranks meals without changing the chosen calorie target or filters', () => {
  const db = openDatabase(':memory:');
  const menu = db.prepare('SELECT * FROM meals').all().concat(require('../backend/nutrition/menu'));
  db.close();
  const prefs = {
    diet: 'vegetarian',
    goal: 'maintain',
    dailyCalories: 2000,
    avoid: ['peanuts'],
  };
  // # Test — Build a sample plan with controlled inputs
  const plan = (strength, cardio) =>
    makePlan(menu, prefs, [], {
      strength,
      cardio,
    });
  const s = plan(65, 0),
    c = plan(0, 90),
    m = plan(65, 90);
  assert.ok(s.macros.protein > c.macros.protein);
  assert.ok(c.macros.carbs > s.macros.carbs);
  for (const day of [s, c, m]) {
    assert.equal(day.preferences.dailyCalories, 2000);
    assert.ok(Math.abs(day.totalCalories - 2000) < 12);
    // # Test — Check dietary exclusions across all alternatives
    assert.ok(
      day.todayOptions
        .flat()
        .every((x) => !x.review.flags.includes('peanuts') && x.diet !== 'non-vegetarian'),
    );
  }
  assert.deepEqual(plan(0, 0).plan, makePlan(menu, prefs).plan);
  assert.ok(
    workoutScore(
      {
        calories: 100,
        protein: 20,
        carbs: 2,
      },
      {
        strength: 90,
        cardio: 30,
      },
    ) >
      workoutScore(
        {
          calories: 100,
          protein: 20,
          carbs: 2,
        },
        {
          strength: 30,
          cardio: 90,
        },
      ),
  );
});
