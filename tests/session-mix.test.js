// # Session counts, skips and mixed meals — tests
'use strict';

const test = require('node:test'),
  assert = require('node:assert/strict');
const { groupSessions } = require('../backend/workouts/activity');
const { week, day } = require('../backend/workouts/schedule');
const { suggest } = require('../backend/workouts/coach');
const { makePlan } = require('../backend/nutrition/planner');
const menu = require('../backend/nutrition/menu');

// # Test — Verify Session grouping handles unordered entries, midnight and a 90-minute break
test('Session grouping handles unordered entries, midnight and a 90-minute break', () => {
  // # Test — Create logs on both sides of the session cutoff
  const rows = [0, 10, 60, 150, 151]
    .map((minute, i) => ({
      id: i + 1,
      atMs: minute * 60000,
      date: i === 4 ? 'Tue' : 'Mon',
    }))
    .reverse();
  assert.equal(groupSessions(rows), 3);
  // # Test — Check the session IDs after chronological grouping
  assert.deepEqual(
    rows.map((r) => r.sessionId),
    [5, 4, 1, 1, 1],
  );
  assert.equal(groupSessions([]), 0);
});
const now = +new Date(2026, 11, 14, 12);
const p = {
  level: 'beginner',
  place: 'home',
  gear: [],
  days: 4,
  minutes: 45,
  fatigue: 'fresh',
  anchor: day(now),
  checkDay: day(now),
};
// # Test — Simulate today's plan with selected skips
const today = (skips = [], rows = []) =>
  week(
    {
      ...p,
      skips: skips.map((exercise) => ({
        exercise,
        day: day(now),
      })),
    },
    rows,
    null,
    now,
    suggest,
  )[0];

// # Test — Verify Skipped strength and timed work subtract their minutes without adding replacements
test('Skipped strength and timed work subtract their minutes without adding replacements', () => {
  const full = today();
  const [warm, lift] = full.items;
  const changed = today([warm.id, lift.id]);
  assert.equal(changed.minutes, full.minutes - warm.minutes - lift.minutes);
  // # Test — Ensure a skip retains the original exercise list
  assert.deepEqual(
    changed.items.map((e) => e.id),
    full.items.map((e) => e.id),
  );
  // # Test — Check that skipping every activity leaves zero minutes
  assert.equal(today(full.items.map((e) => e.id)).minutes, 0);
  assert.equal(today().minutes, full.minutes);
});

// # Test — Verify Fatigue skips count neither work nor time, completed sets count actual minutes
test('Fatigue skips count neither work nor time, completed sets count actual minutes', () => {
  const e = today().items[1];
  const log = {
    ms: now - 60000,
    duration: 10,
    exercise: e.id,
    muscle: e.muscle,
    feedback: 'right',
    sets: Array(3).fill({
      kg: 0,
      reps: 9,
      rpe: 9,
    }),
  };
  const result = today([], [log]);
  // # Test — Count skipped entries after recalculating the plan
  assert.equal(result.items.filter((m) => m.skip).length, 2);
  assert.equal(result.remaining, 6);
  assert.equal(result.logged, 10);
  assert.equal(result.minutes, 16);
});
const opts = {
  dailyCalories: 2000,
  avoid: [],
  goal: 'maintain',
  diet: 'non-vegetarian',
};

// # Test — Verify A mixed week alternates non-veg mains with plant-based and vegetarian meals
test('A mixed week alternates non-veg mains with plant-based and vegetarian meals', () => {
  for (const prefs of [
    opts,
    {
      ...opts,
      goal: 'gain',
      targets: {
        protein: 120,
      },
      avoid: ['fish', 'peanuts'],
    },
  ]) {
    const w = makePlan(menu, prefs);
    for (const [i, d] of w.week.entries()) {
      // # Test — Check for a single non-vegetarian meal per day
      assert.equal(d.filter((m) => m.diet === 'non-vegetarian').length, 1);
      assert.equal(d[i % 2 ? 2 : 1].diet, 'non-vegetarian');
      // # Test — Check that the mixed menu respects exclusions
      assert.ok(d.every((m) => !JSON.parse(m.allergens).some((x) => prefs.avoid.includes(x))));
    }
  }
});

// # Test — Verify A missing meat option cannot override exclusions
test('A missing meat option cannot override exclusions', () => {
  // # Test — Prepare veg for this test
  const veg = menu.filter((m) => m.diet !== 'non-vegetarian');
  // # Test — Verify the fallback when only vegetarian choices exist
  assert.ok(
    makePlan(veg, opts)
      .week.flat()
      .every((m) => m.diet !== 'non-vegetarian'),
  );
});

// # Test — Verify Legacy mixed plans upgrade unlocked meals and preserve manual changes
test('Legacy mixed plans upgrade unlocked meals and preserve manual changes', () => {
  const { DatabaseSync } = require('node:sqlite');
  const { setup, planDays } = require('../backend/accounts/personal');
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY);INSERT INTO users VALUES(1)');
  setup(db);
  // # Test — Prepare dates for this test
  const dates = Array.from(
    {
      length: 7,
    },
    (_, i) => '2030-01-0' + (i + 1),
  );
  const activity = {
    dates,
    strength: 0,
    cardio: 0,
  };
  const data = makePlan(menu, opts, [], activity);
  // # Test — Prepare old for this test
  const old = data.options.map((pool, i) => ({
    id: pool.find((m) => m.diet !== 'non-vegetarian').id,
    locked: i === 0,
    portions: 1.5,
  }));
  db.prepare('INSERT INTO plan_days VALUES(?,?,?,?)').run(
    1,
    dates[0],
    JSON.stringify(['maintain', 'non-vegetarian', [], 2000, null]),
    JSON.stringify(old),
  );
  const result = planDays(db, 1, data, false, false);
  assert.equal(result.plan[0].id, old[0].id);
  assert.equal(result.plan[0].portions, 1.5);
  assert.equal(result.plan[1].diet, 'non-vegetarian');
  db.close();
});
