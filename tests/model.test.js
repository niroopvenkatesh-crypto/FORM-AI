// # Rep predictor — KNN regression — tests
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPredictor, buildModel } = require('../backend/models/model');

// # Test — Verify demo fallback is explicit and predicts
test('demo fallback is explicit and predicts', () => {
  const m = createPredictor([]);
  assert.match(m.source, /Synthetic/);
  assert.equal(m.records, 45);
  assert.ok(Number.isFinite(m.predict(m.exercises[0].name, 40, 8).estimatedReps));
});

// # Test — Verify real records are used and exact match is correct
test('real records are used and exact match is correct', () => {
  // # Test — Build three real-format examples to bypass the synthetic fallback
  const m = createPredictor(
    [1, 2, 3].map((i) => ({
      exercise_title: 'Press',
      weight_kg: i * 10,
      rpe: 8,
      reps: 12 - i,
    })),
  );
  assert.equal(m.source, 'Imported workout records');
  assert.equal(m.predict('Press', 20, 8).estimatedReps, 10);
  // # Test — Confirm that invalid input is rejected
  assert.throws(() => m.predict('Press', 100, 8));
  // # Test — Confirm that invalid input is rejected
  assert.throws(() => m.predict('Unknown', 20, 8));
});

// # Test — Verify missing values are excluded
test('missing values are excluded', () => {
  assert.equal(
    buildModel([
      {
        exercise_title: 'Press',
        weight_kg: null,
        rpe: 8,
        reps: 10,
      },
    ]).records,
    0,
  );
});

// # Rep predictor — lighter weights for beginners
test('Curls below the lightest set return a flagged estimate', () => {
  // # Test — Simulate sets above a beginner’s requested weight
  const model = buildModel(
    [30, 32, 35].map((kg, i) => ({
      exercise_title: 'Biceps curl',
      weight_kg: kg,
      rpe: 8,
      reps: 12 - i,
    })),
  );
  for (const kg of [0, 2.5, 5, 29.9]) {
    const result = model.predict('Biceps curl', kg, 8);
    assert.ok(Number.isFinite(result.estimatedReps));
    assert.equal(result.belowRecordedWeight, true);
    assert.equal(result.lowestRecordedKg, 30);
  }
  assert.equal(model.predict('Biceps curl', 30, 8).belowRecordedWeight, false);
  for (const kg of [-1, 36, null, NaN]) {
    // # Test — Confirm that invalid input is rejected
    assert.throws(() => model.predict('Biceps curl', kg, 8));
  }
  assert.equal(model.predict('Biceps curl', 5, 7).outsideRecordedRpe, true);
  assert.equal(model.predict('Biceps curl', 30, 10).outsideRecordedRpe, true);
});

// # Rep predictor — effort limits are independent of the training sample
test('A curl history at RPE 9–10 permits the full effort scale', () => {
  // # Test — Simulate a narrow effort history
  const model = buildModel(
    [9, 10, 10].map((rpe, i) => ({
      exercise_title: 'Curl',
      weight_kg: 30 + i,
      rpe,
      reps: 12 - i,
    })),
  );
  for (const rpe of [1, 5, 7.5, 8, 9, 9.5, 10]) {
    const result = model.predict('Curl', 5, rpe);
    assert.ok(Number.isFinite(result.estimatedReps));
    assert.equal(result.outsideRecordedRpe, rpe < 9);
    assert.deepEqual(result.recordedRpe, [9, 10]);
  }
  for (const rpe of [0, 0.9, 10.1, null, NaN]) {
    // # Test — Confirm that invalid input is rejected
    assert.throws(() => model.predict('Curl', 5, rpe));
  }
});

// # KNN — the order of tied rows must not decide the result.
test('all exact matches contribute even when more than five are available', () => {
  const rows = [4, 6, 8, 10, 12, 14, 16].map((reps) => ({
    exercise_title: 'Press',
    weight_kg: 20,
    rpe: 8,
    reps,
  }));
  rows.push({ ...rows[0], weight_kg: 21, reps: 25 });
  for (const data of [rows, rows.slice().reverse()]) {
    const result = buildModel(data).predict('Press', 20, 8);
    assert.equal(result.neighborsUsed, 7);
    assert.equal(result.knn, 10);
  }
});

test('all ties at the fifth distance count and farther sets stay outside', () => {
  const rows = [19, 21, 18, 22, 17, 23, 17, 30].map((weight_kg, i) => ({
    exercise_title: 'Press',
    weight_kg,
    rpe: 8,
    reps: 5 + i,
  }));
  const result = buildModel(rows).predict('Press', 20, 8);
  assert.equal(result.neighborsUsed, 7);
  assert.equal(result.estimatedReps, buildModel(rows.reverse()).predict('Press', 20, 8).estimatedReps);
});

// # Recent training days matter independently of the file's row order.
test('dated sets use recency while preserving all exact ties', () => {
  const rows = [6, 12, 12].map((reps, i) => ({
    exercise_title: 'Press',
    weight_kg: 20,
    rpe: 8,
    reps,
    day: i === 0 ? 2 : 10,
  }));
  const estimate = (data) => buildModel(data).predict('Press', 20, 8);
  const result = estimate(rows);
  assert.equal(result.estimatedReps, 10.8);
  assert.equal(result.neighborsUsed, 3);
  assert.equal(result.recencyWeighted, true);
  assert.equal(estimate(rows.slice().reverse()).estimatedReps, 10.8);
  assert.equal(estimate(rows.map((r) => ({ ...r, day: 1 }))).estimatedReps, 10);
  assert.equal(estimate([{ ...rows[0], day: undefined }, ...rows.slice(1)]).recencyWeighted, false);
});
