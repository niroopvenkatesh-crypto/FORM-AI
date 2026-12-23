'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const coach = require('../backend/workouts/coach');
const personal = require('../backend/accounts/personal');
const { openDatabase } = require('../backend/database');
const { rankingFeatures, features } = require('../backend/models/recurrence');
const { makePlan } = require('../backend/nutrition/planner');
const { screen } = require('../backend/nutrition/allergens');
const settings = { level: 'beginner', place: 'home', gear: [], fatigue: 'fresh' };
const set = { kg: 0, reps: 9, rpe: 7 };
function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  coach.setup(db);
  personal.setup(db);
  db.exec(
    "INSERT INTO users(id,name,email,password_hash) VALUES(1,'First','a@example.org','x'),(2,'Second','b@example.org','x')",
  );
  return db;
}
test('expanded ranking vector is finite, retains legacy prefix, and ignores future labels', () => {
  const rows = [
    [1, { a: 3 }],
    [2, { b: 4 }],
    [3, { a: 2 }],
  ];
  const x = rankingFeatures(rows, 5, 'a');
  assert.equal(x.length, 58);
  assert.ok(x.every(Number.isFinite));
  assert.deepEqual(x.slice(0, 36), features(rows, 5, 'a'));
  assert.deepEqual(x, rankingFeatures([...rows, [5, { a: 10 }], [9, { a: 12 }]], 5, 'a'));
  assert.equal(rankingFeatures(rows, 5, 'c'), null);
});
test('meal checks use prior ratings only and stay private, edits do not inflate counts', (t) => {
  const db = setup(t);
  const menu = require('../backend/nutrition/menu');
  const rate = (i, stars) =>
    personal.personalRoute(db, 1, '/api/rating', 'PUT', { id: menu[i].id, stars }, null, () => menu);
  [4, 5, 3].forEach((v, i) => rate(i, v));
  assert.equal(personal.tasteCheck(db, 1).n, 0);
  rate(3, 1);
  const first = personal.tasteCheck(db, 1);
  assert.equal(first.n, 1);
  assert.equal(first.baseline, 3);
  assert.ok(first.mae >= 0 && first.mae <= 4);
  rate(3, 5);
  assert.deepEqual(personal.tasteCheck(db, 1), first);
  assert.equal(personal.tasteCheck(db, 2).n, 0);
  rate(3, 0);
  assert.equal(personal.tasteCheck(db, 1).n, 0);
});
test('personal cache invalidates on log insert and delete, same-day data never scores itself', (t) => {
  const db = setup(t);
  const model = () => coach.personalModel(db, 1);
  coach.route(db, 1, 'PUT', settings);
  const cold = model();
  assert.equal(cold, model());
  const log = (sets) =>
    coach.route(db, 1, 'POST', { exercise: 'Pushups', feedback: 'right', minutes: 5, kcal: 1, sets });
  log([set]);
  assert.equal(model().pending[0].needed, 2);
  log([set, set]);
  assert.equal(model().records, 3);
  assert.equal(model().checks.scored, 0);
  db.exec("UPDATE workout_logs SET completed_at=datetime('now','-2 days')");
  log([{ ...set, reps: 10 }]);
  assert.deepEqual({ ...model().checks }, { total: 4, scored: 1, hits: 1, mae: 1 });
  assert.equal(coach.personalModel(db, 2).checks.total, 0);
  db.exec('DELETE FROM workout_logs WHERE id=(SELECT max(id) FROM workout_logs)');
  assert.equal(model().checks.scored, 0);
  db.exec('DELETE FROM workout_logs');
  assert.equal(model().records, 0);
});
test('daily self-report is private, revisable and cannot override manual rest', (t) => {
  const db = setup(t);
  coach.route(db, 1, 'PUT', settings);
  const report = (value) => coach.route(db, 1, 'POST', { action: 'recovery', value });
  assert.throws(() => report('bad'));
  assert.equal(report('high').rest, true);
  assert.equal(report('moderate').lighter, true);
  assert.equal(report('fresh').agreement.days, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM recovery_checks').get().n, 1);
  assert.equal(coach.route(db, 2, 'GET').settings, null);
  coach.route(db, 1, 'PUT', { ...settings, fatigue: 'high' });
  assert.equal(report('fresh').rest, true);
  db.exec('UPDATE recovery_checks SET day=day-1');
  assert.equal(coach.route(db, 1, 'GET').settings.reported, undefined);
});
test('exclusion screening protects against unlisted ingredients, aliases and mixed sauces', () => {
  const base = { name: 'Dish', description: 'Recipe', allergens: '[]', diet: 'vegan' };
  for (const [text, key] of [
    ['Shengdana', 'peanuts'],
    ['Tahina', 'sesame'],
    ['hoisin', 'soy'],
    ['teriyaki', 'wheat'],
  ]) {
    assert.ok(screen({ ...base, name: text, parts: ['rice'] }).review.flags.includes(key));
  }
  for (const parts of [undefined, [], ['Unknown'], [null]])
    assert.equal(screen({ ...base, parts }).review.listed, false);
  const choices = ['Breakfast', 'Lunch', 'Dinner', 'Snack'].map((meal_type, i) => ({
    ...base,
    meal_type,
    calories: 300,
    id: 'test' + i,
    protein: 1,
    carbs: 1,
    fat: 1,
  }));
  const prefs = {
    diet: 'any',
    goal: 'maintain',
    dailyCalories: 2000,
    avoid: ['soy'],
    requireIngredients: true,
  };
  assert.ok(makePlan(choices, prefs).error);
  assert.ok(
    !makePlan(
      choices.map((m) => ({ ...m, parts: ['rice'] })),
      prefs,
    ).error,
  );
});
test('private imports are atomic, scoped, removable and counted separately', (t) => {
  const db = setup(t);
  const importer = require('../backend/models/private-history');
  const csv =
    'date,exercise,weight_kg,reps,rpe\n2020-01-01,Pushups,0,10,7\n2020-01-02,Pushups,0,10,7\n2020-01-03,Pushups,0,10,7';
  importer.replace(db, 1, csv);
  assert.equal(coach.personalModel(db, 1).records, 3);
  assert.equal(coach.personalModel(db, 2).records, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM workout_logs').get().n, 0);
  for (const bad of [
    '2020-02-30,Press,10,8,7',
    '2020-01-01,Row,10,8,',
    '2020-01-01,Row,15,12,11',
    '2999-10-12,Row,10,8,7',
  ]) {
    assert.throws(() => importer.replace(db, 1, csv + '\n' + bad));
  }
  assert.equal(coach.personalModel(db, 1).records, 3);
  coach.route(db, 1, 'PUT', settings);
  coach.route(db, 1, 'POST', { exercise: 'Pushups', minutes: 5, kcal: 1, feedback: 'right', sets: [set] });
  assert.deepEqual({ ...coach.personalModel(db, 1).checks }, { total: 1, scored: 1, hits: 1, mae: 1 });
  db.exec('DELETE FROM private_history WHERE user_id=1');
  assert.equal(coach.personalModel(db, 1).records, 0);
  assert.equal(coach.personalModel(db, 1).pending[0].needed, 2);
});
test('daily agreement counts an observed day once and retains its first workload snapshot', (t) => {
  const db = setup(t);
  coach.route(db, 1, 'PUT', settings);
  coach.route(db, 1, 'POST', { exercise: 'Pushups', minutes: 5, kcal: 1, feedback: 'hard', sets: [set] });
  const report = (value) => coach.route(db, 1, 'POST', { action: 'recovery', value });
  assert.deepEqual({ ...report('moderate').agreement }, { days: 1, same: 1 });
  assert.deepEqual({ ...report('fresh').agreement }, { days: 1, same: 0 });
  assert.equal(report('fresh').lighter, true);
  assert.deepEqual({ ...coach.route(db, 2, 'GET').agreement }, { days: 0, same: 0 });
});
