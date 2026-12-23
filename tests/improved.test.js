// # Model comparisons — tests
const test = require('node:test'),
  assert = require('node:assert/strict');
const { features, context, predict } = require('../backend/models/recurrence');
const { weights } = require('../data/workout-model.json');
const { buildModel } = require('../backend/models/model');

// # Test — Verify No target day or future information enters ranking
test('No target day or future information enters ranking', () => {
  const earlier = [
    [
      1,
      {
        a: 2,
        b: 3,
      },
    ],
    [
      2,
      {
        c: 2,
      },
    ],
    [
      4,
      {
        a: 1,
      },
    ],
  ];
  const x = features(earlier, 5, 'a');
  assert.deepEqual(
    features(
      [
        ...earlier,
        [
          5,
          {
            a: 8,
          },
        ],
        [
          6,
          {
            b: 1,
          },
        ],
      ],
      5,
      'a',
    ),
    x,
  );
  assert.equal(x.length, weights.length);
  assert.equal(features(earlier, 5, 'unseen'), null);
  assert.ok(Number.isFinite(predict(weights, x)));
});

// # Test — Verify Historical transitions distinguish equal-frequency exercises
test('Historical transitions distinguish equal-frequency exercises', () => {
  const past = [
    [
      1,
      {
        a: 1,
      },
    ],
    [
      2,
      {
        x: 1,
      },
    ],
    [
      3,
      {
        b: 1,
      },
    ],
    [
      4,
      {
        y: 1,
      },
    ],
    [
      5,
      {
        a: 1,
      },
    ],
  ];
  const c = context(past, 6);
  assert.ok(c.votes.get('x') > c.votes.get('y'));
});

// # Test — Verify A single exact match does not dictate the entire rep forecast
test('A single exact match does not dictate the entire rep forecast', () => {
  // # Test — Prepare records for this test
  const records = [6, 9, 12].map((reps, i) => ({
    exercise_title: 'Press',
    rpe: 7,
    weight_kg: 30 - i * 5,
    reps,
  }));
  const model = buildModel(records);
  const x = model.predict('Press', 30, 7);
  assert.equal(x.knn, 6);
  assert.equal(x.mean, 9);
  assert.equal(x.estimatedReps, 8.3);
  // # Test — Confirm that invalid input is rejected
  assert.throws(() => model.predict('Press', 31, 7));
});
