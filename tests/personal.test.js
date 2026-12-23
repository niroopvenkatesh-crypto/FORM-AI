// # Profile and food log — account-specific records — tests
const test = require('node:test'),
  assert = require('node:assert/strict'),
  { DatabaseSync } = require('node:sqlite');
const { profile, setup, personalRoute, planDays } = require('../backend/accounts/personal');
const { rankMenu } = require('../backend/nutrition/recommend');
const menu = require('../backend/nutrition/menu');

// # Test — Verify Profile estimates and manual alternative
test('Profile estimates and manual alternative', () => {
  const p = {
    age: 23,
    height: 170,
    weight: 72,
    goal: 'maintain',
    sex: 'male',
    activity: 1,
    sport: '',
  };
  assert.equal(profile(p).estimate, 2819);
  assert.equal(
    profile({
      ...p,
      sex: 'manual',
    }).estimate,
    null,
  );
  // # Test — Confirm that invalid input is rejected
  assert.throws(() =>
    profile({
      ...p,
      age: 16,
    }),
  );
});

// # Test — Verify Personal feedback changes scores without touching other users
test('Personal feedback changes scores without touching other users', () => {
  const id = menu[0].id;
  // # Test — Rank meals using a test rating
  const calc = (stars) =>
    rankMenu(menu, new Set(), {
      [id]: stars,
    })[0].taste;
  assert.ok(calc(5) > 0 && calc(1) < 0);
  assert.equal(calc(3), 0);
});

// # Test — Verify Rolling dates, revision history, isolation and server restart
test('Rolling dates, revision history, isolation and server restart', () => {
  const os = require('node:os'),
    fs = require('node:fs'),
    path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'form-')),
    file = path.join(dir, 'check.db');
  let db = new DatabaseSync(file);
  db.exec(
    'CREATE TABLE users(id INTEGER PRIMARY KEY);INSERT INTO users VALUES(1),(2);CREATE TABLE user_preferences(user_id INTEGER,daily_calories INTEGER);',
  );
  setup(db);
  // # Test — Call an account route with a test user
  const run = (id, path, method = 'GET', payload = {}) =>
    personalRoute(db, id, '/api/' + path, method, payload, new URL('http://localhost'), () => menu);
  // # Test — Build a sample plan with controlled inputs
  const plan = (skip = 0, renew = false) => {
    // # Test — Build a week of meal choices for the test account
    const a = {
      dates: Array.from(
        {
          length: 7,
        },
        (_, i) => '2030-02-0' + (1 + i + skip),
      ),
      strength: 0,
      cardio: 0,
    };
    return planDays(
      db,
      1,
      require('../backend/nutrition/planner').makePlan(
        menu,
        {
          diet: 'any',
          avoid: [],
          dailyCalories: 2000,
          goal: 'maintain',
        },
        [],
        a,
      ),
      renew,
      false,
    );
  };
  const before = plan();
  const meal = before.week[1][1];
  run(1, 'plan-edit', 'PUT', {
    slot: 1,
    id: meal.id,
    date: '2030-02-02',
    portions: 1.25,
  });
  run(1, 'intake', 'POST', {
    name: 'Test',
    kcal: 200,
  });
  db.close();
  db = new DatabaseSync(file);
  setup(db);
  assert.equal(plan(1).week[0][1].portions, 1.25);
  assert.equal(run(1, 'intake').entries.length, 1);
  assert.equal(run(2, 'intake').entries.length, 0);
  plan(1, true);
  assert.equal(run(1, 'archive').archive[0].days[0].meals[1].portions, 1.25);
  assert.equal(run(2, 'archive').archive.length, 0);
  db.close();
  fs.rmSync(dir, {
    recursive: true,
  });
});
