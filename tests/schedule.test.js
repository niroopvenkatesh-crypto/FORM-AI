// # Workout split — weekly schedules and recovery — tests
'use strict';

const assert = require('node:assert/strict'),
  test = require('node:test');
const { workload, ranker, day, week } = require('../backend/workouts/schedule');
const { suggest } = require('../backend/workouts/coach');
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
const profile = {
  goal: 'gain',
  age: 27,
  height: 172,
  weight: 66,
  sport: '',
};
// # Test — Generate a schedule at a fixed time
const generate = (settings, person = profile, t = now, rows = []) => week(settings, rows, person, t, suggest);

// # Test — Verify Each frequency and duration yields a complete capped seven-day schedule
test('Each frequency and duration yields a complete capped seven-day schedule', () => {
  for (const days of [2, 3, 4, 5, 6])
    for (const minutes of [15, 20, 30, 45, 60]) {
      // # Test — Generate a week for each frequency and time limit
      const w = generate({
          ...p,
          days,
          minutes,
        }),
        active = w.filter((d) => d.minutes);
      assert.equal(w.length, 7);
      assert.equal(active.length, days);
      // # Test — Collect the movement types used across the week
      const types = new Set(w.flatMap((d) => d.items.map((e) => e.kind)));
      for (const kind of ['Flexibility', 'Strength', 'Mobility', 'Cardio']) assert.ok(types.has(kind));
      for (const d of active) {
        assert.ok(d.minutes <= minutes && d.items.length >= 3 && d.items.length <= 5);
        // # Test — Check for duplicate movements within a day
        assert.equal(new Set(d.items.map((x) => x.id)).size, d.items.length);
        // # Test — Verify total minutes equal the sum of activity durations
        assert.equal(
          d.minutes,
          d.items.reduce((s, e) => s + e.minutes, 0),
        );
      }
    }
});

// # Test — Verify Rolling dates preserve the saved cycle and manual fatigue expires
test('Rolling dates preserve the saved cycle and manual fatigue expires', () => {
  const w = generate({
    ...p,
    fatigue: 'high',
  });
  assert.equal(w[0].minutes, 0);
  const next = generate(
    {
      ...p,
      fatigue: 'high',
    },
    profile,
    now + 86400000,
  );
  assert.deepEqual(next.slice(0, 6), w.slice(1));
});

// # Test — Verify Recent effort, minutes and difficult sessions reduce activity without user input
test('Recent effort, minutes and difficult sessions reduce activity without user input', () => {
  const entry = {
    ms: now - 3600000,
    duration: 15,
    sets: Array(8).fill({
      rpe: 9,
    }),
    feedback: 'right',
  };
  assert.equal(workload([entry], now).automatic, 'moderate');
  assert.equal(generate(p, profile, now, [entry])[0].items.length, 3);
  assert.equal(
    generate(p, profile, now, [
      {
        ...entry,
        duration: 120,
      },
    ])[0].minutes,
    0,
  );
  assert.equal(
    workload(
      [
        {
          ...entry,
          sets: [],
          feedback: 'hard',
        },
      ],
      now,
    ).automatic,
    'moderate',
  );
  assert.equal(workload([entry], now + 49 * 3600000).automatic, 'fresh');
});

// # Test — Verify New profiles affect setup and ranking without workout history
test('New profiles affect setup and ranking without workout history', () => {
  assert.equal(
    generate(p, {
      ...profile,
      age: 69,
    })[0].items[0].id,
    'balance',
  );
  // # Test — Compare ranking for different body measurements
  const score = (height, weight) =>
    suggest(
      {
        ...p,
        gear: ['dumbbell'],
      },
      [],
      now,
      {
        ...profile,
        height,
        weight,
      },
    ).pool.find((e) => e.name === 'Dumbbell Squat').priority;
  assert.ok(score(170, 86) > score(180, 86));
  assert.ok(score(170, 86) > score(170, 72));
});

// # Test — Verify Learned recurrence uses completed prior days only
test('Learned recurrence uses completed prior days only', () => {
  // # Test — Create an earlier workout example
  const sample = (d) => ({
    ms: now - d * 86400000,
    exercise: 'x',
    sets: [
      {
        rpe: 6,
      },
    ],
  });
  assert.equal(ranker([sample(0)], now)('x'), null);
  const a = ranker([sample(2)], now)('x'),
    b = ranker([sample(7)], now)('x');
  assert.ok(a > 0 && a < 1 && a !== b);
});
