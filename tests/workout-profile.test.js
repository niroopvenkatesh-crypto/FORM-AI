// # Workout planner — profile and sport preferences — tests
const test = require('node:test'),
  assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const coach = require('../backend/workouts/coach');
const { similarity } = require('../backend/workouts/workout-profile');
const p = {
  place: 'gym',
  level: 'beginner',
  gear: ['bench', 'barbell', 'dumbbell'],
  fatigue: 'fresh',
};
const profile = {
  age: 24,
  height: 170,
  weight: 70,
  goal: 'gain',
  sport: 'running',
};
// # Test — Build a sample plan with controlled inputs
const plan = (profile, settings = p) => coach.suggest(settings, [], Date.now(), profile);

// # Test — Verify Sport and goal rank eligible exercises without overriding rest
test('Sport and goal rank eligible exercises without overriding rest', () => {
  const run = plan(profile),
    swim = plan({
      ...profile,
      sport: 'Swimming',
    });
  assert.notDeepEqual(run.recommendations, swim.recommendations);
  assert.notDeepEqual(
    plan({
      ...profile,
      sport: '',
    }).recommendations,
    plan({
      ...profile,
      goal: 'lose',
      sport: '',
    }).recommendations,
  );
  assert.deepEqual(
    plan({
      ...profile,
      sport: 'unknown',
    }).recommendations,
    plan({
      ...profile,
      sport: '',
    }).recommendations,
  );
  assert.equal(
    plan(profile, {
      ...p,
      fatigue: 'high',
    }).recommendations.length,
    0,
  );
  // # Test — Confirm bodyweight choices when no gear is selected
  assert.ok(
    plan(profile, {
      ...p,
      gear: [],
    }).pool.every((e) => !e.gear.length),
  );
});

// # Test — Verify All three measurements affect similarity without fabricating missing history
test('All three measurements affect similarity without fabricating missing history', () => {
  assert.equal(similarity(profile, null), 1);
  for (const key of ['height', 'age', 'weight'])
    assert.ok(
      similarity(profile, {
        ...profile,
        [key]: profile[key] + 5,
      }) < 1,
    );
});

// # Test — Verify Old sessions migrate, snapshots stay private, personal predictions follow comparable sets
test('Old sessions migrate, snapshots stay private, personal predictions follow comparable sets', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY);INSERT INTO users VALUES(1),(2);
 CREATE TABLE workouts(id TEXT PRIMARY KEY,name TEXT,category TEXT,duration INTEGER,calories INTEGER,level TEXT,description TEXT,icon TEXT,query TEXT);
 CREATE TABLE workout_logs(id INTEGER PRIMARY KEY,user_id INTEGER,workout_id TEXT,completed_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE training_sessions(log_id INTEGER PRIMARY KEY,exercise TEXT,feedback TEXT,sets TEXT,fatigue TEXT);`);
  coach.setup(db);
  coach.setup(db);
  coach.route(db, 1, 'PUT', p);
  // # Test — Replace the test profile’s body weight
  const setWeight = (weight) =>
    db.prepare('INSERT OR REPLACE INTO fitness_profiles VALUES(1,?)').run(
      JSON.stringify({
        ...profile,
        weight,
      }),
    );
  for (const [weight, reps] of [
    [60, 15],
    [90, 6],
  ]) {
    setWeight(weight);
    const data = coach.route(db, 1, 'POST', {
      exercise: 'Pushups',
      minutes: 10,
      kcal: 0,
      feedback: 'right',
      sets: [
        {
          reps,
          kg: 0,
          rpe: 7,
        },
        {
          reps,
          kg: 0,
          rpe: 7,
        },
      ],
    });
    assert.ok(!JSON.stringify(data).includes('measurements'));
    assert.ok(!data.recommendations.includes('Pushups'));
  }
  // # Test — Estimate reps from the test member’s sets
  const estimate = () => coach.personalModel(db, 1).predict('Pushups · personal', 0, 7);
  const first = estimate();
  setWeight(60);
  assert.ok(estimate().estimatedReps > first.estimatedReps);
  assert.equal(coach.personalModel(db, 2).records, 0);
  assert.equal(coach.route(db, 2, 'GET').focus, null);
  db.close();
});
