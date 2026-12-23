// # KNN — measure fixed and rolling rep predictions

const { train, test, rows } = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const { buildModel } = require('../../backend/models/model');
// Convert ISO dates only in model inputs. Keep the report dates unchanged.
function datedModel(history) {
  return buildModel(
    history.map((r) => ({
      ...r,
      day: typeof r.day === 'string' ? Date.parse(r.day) : r.day,
    })),
  );
}
const fixed = datedModel(train),
  pairs = [],
  valid = [];
// Keep the original in-range evaluation group for comparable scores.
for (const r of test) {
  const args = [r.exercise_title, r.weight_kg, r.rpe];
  // # Find the matching exercise in the frozen training data
  const x = fixed.exercises.find((x) => x.name === args[0]);
  if (!x || args[1] < x.minWeight || args[1] > x.maxWeight || args[2] < x.minRpe || args[2] > x.maxRpe)
    continue;
  // # Rebuild history using only earlier dates
  const rolling = datedModel(rows.filter((a) => a.day < r.day));
  pairs.push([r, fixed.predict(...args), rolling.predict(...args)]);
  valid.push(args);
}

// # Prediction timing — warm up, then take the median
for (let t = 0; t < 2000; t++) fixed.predict(...valid[t % valid.length]);
const stats = [];
for (let trial = 0; trial < 7; trial++) {
  const start = performance.now();
  for (let t = 0; t < 10000; t++) fixed.predict(...valid[t % valid.length]);
  stats.push((performance.now() - start) / 10);
}
// # Report estimates and median prediction time
console.log(
  JSON.stringify({
    pairs,
    us: stats.sort((a, b) => a - b)[3],
    node: process.version,
  }),
);
