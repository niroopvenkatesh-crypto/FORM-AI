// # Workout ranking — train the earlier logistic model
'use strict';

const fs = require('node:fs');
const previous = require('../../data/previous-ranking.json').weights;
const { features, predict, context } = require('../../backend/models/recurrence');
const [source, external] = require('../../data/training-days.json');

// # Workout ranking — build past-only examples
function examples(days) {
  const seen = new Set();
  // # Build one example group per workout date
  return days.map(([day, sets], i) => {
    const past = days.slice(0, i),
      ctx = context(past, day);
    // # Create candidates from previously seen exercises
    const candidates = [...seen].map((id) => ({
      id,
      x: features(past, day, id, ctx),
      y: Number(!!sets[id]),
      count: past.filter(([, s]) => s[id]).length,
    }));
    // # Update known movements after creating labels
    Object.keys(sets).forEach((id) => seen.add(id));
    return {
      candidates,
      actual: Object.keys(sets).length,
    };
  });
}
const rows = examples(source),
  split = Math.floor(rows.length * 0.8);
// # Combine the training days into individual examples
const train = rows.slice(0, split).flatMap((d) => d.candidates);

// # Training — fit the historical logistic baseline
const weights = train[0].x.map(() => 0);
for (let epoch = 0; epoch < 450; epoch++) {
  // # Reset the gradient at the start of each pass
  const grad = weights.map(() => 0);
  for (const { x, y } of train) {
    const err = y - predict(weights, x);
    for (let j = 0; j < x.length; j++) grad[j] += err * x[j];
  }
  // # Update coefficients with a regularisation penalty
  weights.forEach((v, j) => (weights[j] += 1.8 * (grad[j] / train.length - (j ? 0.0006 : 0) * v)));
}

// # Evaluation — measure top-five recommendations
function validate(days) {
  // # Use days with at least five possible recommendations
  const eligible = days.filter((d) => d.candidates.length >= 5);

  // # Evaluation — count matching exercises
  function score(fn) {
    let hits = 0,
      targets = 0,
      any = 0;
    for (const { candidates, actual } of eligible) {
      // # Compare the highest scores with observed labels
      const good = candidates
        .map((c) => [fn(c), c.y])
        .sort((a, b) => b[0] - a[0])
        .slice(0, 5)
        .filter((x) => x[1]).length;
      hits += good;
      targets += actual;
      any += Number(good > 0);
    }
    return {
      hits,
      targets,
      precision5: hits / (5 * eligible.length),
      recall5: hits / targets,
      daysWithHit: any,
    };
  }
  // # Collect performance across the evaluation logs
  return {
    days: eligible.length,
    trained: score((c) => predict(weights, c.x)),
    previous: score((c) => predict(previous, c.x)),
    frequency: score((c) => c.count),
  };
}
const report = {
  sourceDays: source.length,
  trainingDays: split,
  examples: train.length,
  holdout: validate(rows.slice(split)),
  secondLog: validate(examples(external)),
  thirdLog: validate(examples(require('../../data/check-days.json'))),
};
fs.writeFileSync(
  require('node:path').resolve(__dirname, '../../data/workout-model.json'),
  JSON.stringify(
    {
      weights,
      report,
    },
    null,
    2,
  ),
);
console.log(report);
