// # Rep predictor — evaluate KNN on later workout dates
'use strict';

// Evaluate production KNN on the final fifth of dates with no same-day labels.
const fs = require('node:fs');
const { buildModel } = require('../../backend/models/model');
// # Read recorded sets from the original CSV
const rows = fs
  .readFileSync(require('node:path').resolve(__dirname, '../../data/kaggle/cleaned_workouts.csv'), 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => {
    // # Split fields without breaking quoted dates
    const cells = line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.replace(/^"|"$/g, ''));
    const [_, start, end, exercise_title, a, b, c, kg, reps, rpe] = cells;
    return {
      day: Date.parse(start.split(', ').slice(0, 2).join(', ') + ' UTC'),
      exercise_title,
      weight_kg: kg ? +kg : null,
      reps: +reps,
      rpe: +rpe,
    };
  })
  .filter((r) => Number.isFinite(r.day) && r.weight_kg !== null && r.reps > 0 && r.rpe >= 1 && r.rpe <= 10);

// # Validation — reserve the latest dates for testing
const dates = [...new Set(rows.map((r) => r.day))].sort((a, b) => a - b);
const cutoff = dates[Math.floor(dates.length * 0.8)];
// # Reserve later dates for the test set
const train = rows.filter((r) => r.day < cutoff),
  test = rows.filter((r) => r.day >= cutoff);
const model = buildModel(train);
// Removing dates invokes the original Step 9 distance-weighted estimator.
const prior = buildModel(train.map(({ day, ...r }) => r));
let oldError = 0,
  oldNear = 0,
  rollingNear = 0,
  oldRolling = 0;
let original = 0,
  rolling = 0,
  rollingOld = 0,
  rollingMean = 0;
let wholeError = 0,
  wholeHits = 0;
let n = 0,
  err = 0,
  base = 0,
  near = 0;

// # KNN — compare fixed and refreshed history on eligible sets
// Keep the original in-range evaluation group for comparable scores.
for (const r of test) {
  // # Check the exercise against the frozen model
  const e = model.exercises.find((e) => e.name === r.exercise_title);
  if (!e || r.weight_kg < e.minWeight || r.weight_kg > e.maxWeight || r.rpe < e.minRpe || r.rpe > e.maxRpe)
    continue;
  const pred = model.predict(e.name, r.weight_kg, r.rpe);
  // # Refresh the predictor using strictly earlier sets
  const refreshed = buildModel(
    rows.filter((t) => t.day < r.day),
    null,
    { rolling: true },
  ).predict(e.name, r.weight_kg, r.rpe);
  const previousRolling = buildModel(rows.filter((t) => t.day < r.day).map(({ day, ...x }) => x));
  oldRolling += Math.abs(previousRolling.predict(e.name, r.weight_kg, r.rpe).estimatedReps - r.reps);
  const oldDelta = Math.abs(prior.predict(e.name, r.weight_kg, r.rpe).estimatedReps - r.reps);
  oldError += oldDelta;
  oldNear += Number(oldDelta <= 2);
  rollingNear += Number(Math.abs(refreshed.estimatedReps - r.reps) <= 2);
  rolling += Math.abs(refreshed.estimatedReps - r.reps);
  rollingOld += Math.abs(Math.round(refreshed.knn * 10) / 10 - r.reps);
  rollingMean += Math.abs(refreshed.mean - r.reps);
  wholeError += Math.abs(pred.wholeReps - r.reps);
  wholeHits += Number(Math.abs(pred.wholeReps - r.reps) <= 2);
  const delta = Math.abs(pred.estimatedReps - r.reps);
  original += Math.abs(Math.round(pred.knn * 10) / 10 - r.reps);
  err += delta;
  near += Number(delta <= 2);
  n++;
  // # Select the same exercise for the average baseline
  const same = train.filter((t) => t.exercise_title === e.name);
  // # Accumulate absolute error for the baseline
  base += Math.abs(same.reduce((s, t) => s + t.reps, 0) / same.length - r.reps);
}
// Convert CSV milliseconds to day units for the ranking features.
const { evaluate } = require('./coverage');
const history = rows.map((r) => ({ ...r, day: r.day / 86400000 }));
const coverage = {
  fixed: evaluate(history, 0.8, false),
  rolling: evaluate(history),
  historicalWalkForward: evaluate(history, 0.2, true),
};
console.log('All sets, including flagged predictions and exclusions');
console.table(
  Object.entries(coverage).map(([mode, s]) => ({
    mode,
    total: s.test,
    inRange: s.inRange.sets,
    flagged: s.flagged.sets,
    aboveMaximum: s.aboveMax,
    insufficient: s.insufficientHistory,
    predicted: s.allPredictions.sets,
    mae: s.allPredictions.mae,
  })),
);
const report = {
  coverage,
  wholeFixed: { mae: wholeError / n, hits: wholeHits },
  step9: { mae: oldError / n, withinTwo: oldNear, rolling: oldRolling / n },
  rollingWithinTwo: rollingNear,
  rolling: rolling / n,
  rollingOld: rollingOld / n,
  rollingMean: rollingMean / n,
  previous: original / n,
  train: train.length,
  test: test.length,
  n,
  mae: err / n,
  baselineMAE: base / n,
  withinTwo: near,
};
console.log(report);
// # Human-readable summary for the VS Code terminal.
console.table(
  [
    ['Previous fixed', report.step9.mae, report.step9.withinTwo],
    ['Current fixed', report.mae, report.withinTwo],
    ['Fixed rounded to whole reps', wholeError / n, wholeHits],
    ['Current rolling', report.rolling, report.rollingWithinTwo],
  ].map(([history, mae, hits]) => ({
    history,
    'MAE (reps)': mae.toFixed(2),
    'Within two reps': hits + '/' + n + ' (' + ((100 * hits) / n).toFixed(2) + '%)',
  })),
);
fs.writeFileSync(
  require('node:path').resolve(__dirname, '../../data/rep-validation.json'),
  JSON.stringify(report, null, 2),
);
