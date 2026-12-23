// # Workout planner — exercise ranking, recovery and logging — tests
const test = require('node:test'),
  assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const coach = require('../backend/workouts/coach');
const p = {
  level: 'beginner',
  fatigue: 'fresh',
  place: 'home',
  gear: [],
};
const hour = 3600000,
  now = Date.now();
// # Test — Prepare squat for this test
const squat = coach.exercises.find((e) => e.name === 'Bodyweight Squat');
const session = {
  exercise: squat.id,
  feedback: 'easy',
  muscle: 'quadriceps',
  fatigue: 'fresh',
  sets: [
    {
      kg: 0,
      reps: 8,
      rpe: 6,
    },
  ],
  ms: now - 50 * hour,
};

// # Test — Verify Eligibility, reported fatigue and recent muscle recovery
test('Eligibility, reported fatigue and recent muscle recovery', () => {
  const base = coach.suggest(p, [], now);
  // # Test — Check the beginner exercise pool
  assert.ok(base.pool.length > 10 && base.pool.every((e) => e.level === 'beginner' && !e.gear.length));
  assert.ok(base.recommendations.length === 3);
  const heavy = coach.suggest(
    {
      ...p,
      fatigue: 'high',
    },
    [],
    now,
  );
  assert.equal(heavy.recommendations.length, 0);
  const fresh = coach.suggest(
    p,
    [
      {
        ...session,
        ms: now - hour,
      },
    ],
    now,
  );
  assert.ok(!fresh.recommendations.includes(squat.id));
  assert.ok(fresh.blocked.includes('quadriceps'));
  const gym = coach.suggest(
    {
      ...p,
      place: 'gym',
      gear: ['barbell', 'bench', 'rack'],
      level: 'intermediate',
    },
    [],
  );
  assert.ok(gym.pool.length > base.pool.length);
  assert.equal(
    coach.suggest(
      p,
      [
        {
          ...session,
          ms: now,
          sets: Array(18).fill(session.sets[0]),
        },
      ],
      now,
    ).rest,
    true,
  );
});

// # Test — Verify Only comparable easy sessions allow progressive overload
test('Only comparable easy sessions allow progressive overload', () => {
  const second = {
    ...session,
    ms: session.ms - 55 * hour,
  };
  assert.match(coach.progression([session, second], true), /9 reps/);
  assert.doesNotMatch(coach.progression([session, second], false), /9 reps/);
  assert.match(
    coach.progression(
      [
        {
          ...session,
          feedback: 'hard',
        },
        second,
      ],
      true,
    ),
    /Reduce/,
  );
  assert.doesNotMatch(coach.progression([session, session], true), /9 reps/);
  assert.doesNotMatch(
    coach.progression(
      [
        session,
        {
          ...second,
          sets: [
            {
              kg: 20,
              reps: 8,
              rpe: 6,
            },
          ],
        },
      ],
      true,
    ),
    /9 reps/,
  );
});

// # Test — Verify Predictor unlocks per exercise after three valid sets and isolates users
test('Predictor unlocks per exercise after three valid sets and isolates users', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY);INSERT INTO users VALUES(1),(2);
 CREATE TABLE workouts(id TEXT PRIMARY KEY,name TEXT,category TEXT,duration INTEGER,calories INTEGER,level TEXT,description TEXT,icon TEXT,query TEXT);
 CREATE TABLE workout_logs(id INTEGER PRIMARY KEY,user_id INTEGER,workout_id TEXT,completed_at TEXT DEFAULT CURRENT_TIMESTAMP);`);
  coach.setup(db);
  coach.route(db, 1, 'PUT', p);
  const payload = {
    exercise: squat.id,
    minutes: 10,
    kcal: 80,
    feedback: 'right',
    sets: [
      {
        kg: 0,
        reps: 12,
        rpe: 8,
      },
    ],
  };
  // # Test — Confirm that invalid input is rejected
  assert.throws(() =>
    coach.route(db, 1, 'POST', {
      ...payload,
      feedback: 'unknown',
    }),
  );
  coach.route(db, 1, 'POST', payload);
  assert.equal(coach.personalModel(db, 1).records, 0);
  coach.route(db, 1, 'POST', {
    ...payload,
    sets: [
      {
        kg: 0,
        reps: 10,
        rpe: 7,
      },
      {
        kg: 0,
        reps: 9,
        rpe: 6,
      },
    ],
  });
  const m = coach.personalModel(db, 1);
  assert.equal(m.records, 3);
  const estimate = m.predict(m.exercises[0].name, 0, 7);
  assert.equal(estimate.knn, 10);
  assert.equal(estimate.estimatedReps, 10.3); // One exact set blended with the 31/3 exercise mean.
  assert.equal(coach.personalModel(db, 2).records, 0);
  assert.equal(coach.route(db, 2, 'GET').history.length, 0);
  const a = require('../backend/workouts/activity').activityFor(db, 1);
  assert.equal(a.sessions, 1);
  assert.equal(a.strength, 160);
  db.close();
});
