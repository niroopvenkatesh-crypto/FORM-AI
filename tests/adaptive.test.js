// # Workout ranking — run the trained XGBoost trees — tests
const { workload, day, week } = require('../backend/workouts/schedule');
const { suggest } = require('../backend/workouts/coach');
const test = require('node:test'),
  assert = require('node:assert/strict');
const now = Date.UTC(2026, 11, 14, 12),
  hour = 3600000;
// # Test — Create a timed session with a chosen effort
const row = (age, n, rpe = 7) => ({
  ms: now - age * hour,
  sets: Array.from(
    {
      length: n,
    },
    () => ({
      rpe,
    }),
  ),
  duration: 5,
  feedback: 'right',
});
const setting = {
  place: 'home',
  level: 'beginner',
  gear: [],
  minutes: 45,
  days: 4,
  fatigue: 'fresh',
  anchor: day(now),
  checkDay: day(now),
};

// # Test — Verify Usual-load check requires five older active days and cannot weaken rest
test('Usual-load check requires five older active days and cannot weaken rest', () => {
  // # Test — Prepare prior for this test
  const prior = [4, 5, 6, 7, 8].map((d) => row(d * 24, 3));
  const rows = [row(1, 6), ...prior];
  assert.equal(workload(rows.slice(0, -1), now).automatic, 'fresh');
  assert.equal(workload(rows, now).automatic, 'moderate');
  assert.equal(week(setting, rows, null, now, suggest)[0].minutes <= 20, true);
  assert.equal(workload([row(1, 18), ...prior], now).automatic, 'high');
  assert.equal(workload([row(-1, 18), row(31 * 24, 5)], now).observed, 0);
});

// # Test — Verify Repeated high effort automatically triggers lighter plan and expires
test('Repeated high effort automatically triggers lighter plan and expires', () => {
  const rows = [row(1, 3, 9)];
  assert.equal(workload(rows, now).automatic, 'moderate');
  assert.equal(workload(rows, now + 25 * hour).automatic, 'fresh');
});

// # Test — Verify A skipped lift is unavailable today and regains normal priority after two weeks
test('A skipped lift is unavailable today and regains normal priority after two weeks', () => {
  const base = suggest(setting, [], now),
    id = base.recommendations[0];
  const settings = {
    ...setting,
    skips: [
      {
        exercise: id,
        day: day(now),
      },
    ],
  };
  // # Test — Locate a suggestion for the test date
  const find = (t) => suggest(settings, [], t).pool.find((e) => e.id === id);
  assert.ok(!find(now).available);
  assert.ok(find(now + 24 * hour).available);
  // # Test — Check that the skip penalty expires after two weeks
  assert.equal(find(now + 14 * 24 * hour).priority, base.pool.find((e) => e.id === id).priority);
});
