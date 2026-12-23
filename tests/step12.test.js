'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { analyse, screen } = require('../backend/nutrition/allergens');
const { buildModel } = require('../backend/models/model');
const { expandPredictor, indexLogs, byWeight } = require('../backend/models/rep-library');
const { publicLogs } = require('../backend/models/history-file');
const { evaluate } = require('../ml/evaluation/coverage');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
test('separators, joined words, mixed case, and alias warnings', () => {
  for (const [text, key] of [
    ['shoyu', 'soy'],
    ['Tamari', 'soy'],
    ['ＳＯＹ_protein', 'soy'],
    ['soyprotein', 'soy'],
    ['milkpowder', 'dairy'],
    ['skimmedmilkpowder', 'dairy'],
    ['groundnut_oil', 'peanuts'],
    ['shrimp_paste', 'shellfish'],
    ['eggWhite', 'eggs'],
    ['wheatflour', 'wheat'],
    ['peanutbutter', 'peanuts'],
    ['sesame‑seeds', 'sesame'],
    ['milk\u200bpowder', 'dairy'],
  ])
    assert.ok(analyse([text]).matched[key], text);
  const title = screen({ name: 'Shoyu dressing', allergens: '[]', parts: ['rice'] }).review;
  assert.ok(title.matched.soy && title.check.wheat && title.check.gluten);
  assert.ok(
    screen({ name: 'Shake', parts: [], description: 'milkpowder', allergens: '[]' }).review.matched.dairy,
  );
});
test('plant milk does not hide a separate dairy ingredient', () => {
  for (const text of ['peanutbutter', 'almondmilk', 'oatmilk', 'coconut_cream', 'soymilkpowder'])
    assert.ok(!analyse([text]).matched.dairy, text);
  assert.ok(analyse(['almondmilk, milkpowder']).matched.dairy);
  assert.deepEqual(analyse(['eggplant', 'nutmeg']).flags, []);
});
test('personal rolling KNN resists a one-set outlier without changing frozen results', () => {
  const rows = [9, 9, 9, 9, 9, 30].map((reps, i) => ({
    exercise_title: 'Row',
    weight_kg: 10,
    reps,
    day: i < 3 ? 1 : 2,
    rpe: 7,
  }));
  const get = (a, rolling) => buildModel(a, null, { rolling }).predict('Row', 10, 7);
  assert.equal(get(rows, true).estimatedReps, 9);
  assert.ok(get(rows, false).estimatedReps > 9);
  assert.deepEqual(get(rows, true), get([...rows].reverse(), true));
});
test('latest matching day includes all matching sets and respects source', () => {
  const rows = [
    [1, 'Row', 10, 20],
    [2, 'Row', 10, 8],
    [2, 'Row', 10, 10],
    [3, 'Row', 11, 30],
  ];
  const pred = (k) => byWeight(indexLogs({ [k]: rows }).get('Row'), 10);
  assert.equal(pred('Fitness App').estimatedReps, 9);
  assert.equal(pred('Hevy').estimatedReps, 10);
});
test('no same-day labels, no unseen lifts, no extrapolation above maximum', () => {
  const row = (day, reps, kg = 10) => ({ day, exercise_title: 'Row', weight_kg: kg, reps, rpe: 7 });
  const data = [row(1, 8), row(2, 8), row(2, 8), row(2, 8), row(3, 8), row(3, 30), row(3, 10, 15)];
  const result = evaluate(data, 0.5);
  assert.equal(result.insufficientHistory, 3);
  assert.equal(result.aboveMax, 1);
  assert.deepEqual(result.allPredictions, { sets: 2, hits: 1, mae: 11 });
  assert.equal(result.rollingRanking.precision5, null);
});
test('additional histories remain isolated and reject missing RPE and duplicates', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'form-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'sets.json');
  fs.writeFileSync(file, JSON.stringify([1, 2, 3].map((i) => [i, 'Row', 10, 8, 7])));
  const logs = publicLogs({}, JSON.stringify([file]));
  const m = expandPredictor(buildModel([]), logs);
  assert.equal(m.predict('Row', 10, 7).estimatedReps, 8);
  assert.throws(() => publicLogs({}, JSON.stringify([file, file])), /Duplicate/);
  fs.writeFileSync(file, '[[0,"Row",10,8,null]]');
  assert.throws(() => publicLogs({}, JSON.stringify([file])), /Invalid/);
});
