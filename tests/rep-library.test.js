// # Rep predictor — verify public data coverage and isolation
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildModel } = require('../backend/models/model');
const { expandPredictor } = require('../backend/models/rep-library');
const logs = require('../data/rep-logs.json');

const name = 'Bicep Curl (Barbell)';
// # Test — Prepare base for this test
const base = buildModel(
  [30, 35, 40].map((weight_kg, i) => ({
    exercise_title: name,
    weight_kg,
    reps: 12 - i,
    rpe: 9,
  })),
);
const expanded = expandPredictor(base, logs);

// # Test — Verify Supplemental records have valid measurements and explicit missing effort
test('Supplemental records have valid measurements and explicit missing effort', () => {
  const rows = Object.values(logs).flat();
  assert.equal(rows.length, 9738);
  assert.equal(expanded.records, base.records + rows.length);
  for (const [day, exercise, kg, reps, rpe] of rows) {
    assert.ok(day >= 0 && exercise && kg > 0 && reps > 0 && Number.isInteger(reps));
    assert.ok(rpe === null || (rpe >= 1 && rpe <= 10));
  }
});

// # Test — Verify Original in-range estimates are unchanged
test('Original in-range estimates are unchanged', () => {
  assert.deepEqual(expanded.predict(name, 35, 9), base.predict(name, 35, 9));
});

// # Test — Verify Light curls use separate barbell and dumbbell histories without invented RPE
test('Light curls use separate barbell and dumbbell histories without invented RPE', () => {
  const barbell = expanded.predict(name, 5, 8);
  assert.equal(barbell.weightOnly, true);
  assert.equal(barbell.nearestGap, 0.44);
  const dumbbell = expanded.predict('Bicep Curl (Dumbbell)', 5, 8);
  assert.equal(dumbbell.source, 'Hevy');
  assert.equal(dumbbell.neighborsUsed, 3);
  assert.equal(dumbbell.estimatedReps, 10);
  assert.equal(dumbbell.nearestGap, 0);
  assert.equal(expanded.predict('Bicep Curl (Dumbbell)', 10, 9).weightOnly, undefined);
});

// # Test — Verify Weight-only exercises accept blank effort and retain validation
test('Weight-only exercises accept blank effort and retain validation', () => {
  const cable = 'Bicep Curl (Cable)';
  assert.equal(expanded.predict(cable, 10, null).weightOnly, true);
  // # Test — Confirm that invalid input is rejected
  assert.throws(() => expanded.predict(cable, 10, 11));
  // # Test — Confirm that invalid input is rejected
  // The barbell history has rated sets at 30–40 kg and weight-only sets at 10 kg.
  assert.equal(expanded.predict(name, 10, null).weightOnly, true);
  assert.throws(() => expanded.predict(name, 35, null), /RPE/);
  assert.throws(() => expanded.predict(name, 35), /RPE/);
  assert.equal(expanded.predict(cable, 10).weightOnly, true);
  // # Test — Confirm that invalid input is rejected
  assert.throws(() => expanded.predict(name, 1000, 8));
  // # Test — Confirm that invalid input is rejected
  assert.throws(() => expanded.predict(name, -1, 8));
});

// # Mixed histories — check omitted effort and explicit fallback explanations.
test('load-specific RPE coverage and ignored input are visible', () => {
  const curl = 'Bicep Curl (Dumbbell)';
  const light = expanded.predict(curl, 5);
  assert.equal(light.estimatedReps, 10);
  assert.equal(light.weightOnly, true);
  assert.throws(() => expanded.predict(curl, 5, ''), /RPE/);
  const ignored = expanded.predict(curl, 5, 8);
  assert.equal(ignored.rpeIgnored, true);
  assert.equal(ignored.fallbackReason, 'no-rated-load');
  assert.equal(ignored.estimatedReps, light.estimatedReps);
  assert.throws(() => expanded.predict(curl, 10), /RPE/);
  assert.equal(expanded.predict(curl, 10, 1).fallbackReason, 'effort-out-of-range');
});

// # The median resists an unusual set and handles even-sized ties symmetrically.
test('weight-only exact matches use a median and keep all tied sets', () => {
  const model = expandPredictor(buildModel([]), {
    Example: [8, 9, 10, 11, 12, 50].map((reps, i) => [i, 'Row', 10, reps, null]),
  });
  const result = model.predict('Row', 10);
  assert.equal(result.neighborsUsed, 6);
  assert.equal(result.estimatedReps, 10.5);
});
