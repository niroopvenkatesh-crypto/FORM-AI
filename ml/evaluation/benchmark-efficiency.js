// Run after restoring the unmodified Step 10 tree: node ml/evaluation/benchmark-efficiency.js /path/to/step10
'use strict';
const assert = require('node:assert/strict'),
  path = require('node:path');
const { performance } = require('node:perf_hooks');
if (!process.argv[2]) throw new Error('Pass the directory containing unmodified Step 10 FORM.');
const before = path.resolve(process.argv[2]),
  after = path.resolve(__dirname, '../..');
const b = require(path.join(before, 'backend/models/rep-library')),
  a = require(path.join(after, 'backend/models/rep-library'));
// Limit equivalence timing to the unchanged path. Fitness App changed in Step 12.
const logs = { Hevy: require('../../data/rep-logs.json').Hevy };
const bi = b.indexLogs(logs),
  ai = a.indexLogs(logs),
  queries = [];
for (const [name, histories] of bi)
  for (const hist of histories) {
    const w = hist.sets.map((s) => s.weight_kg);
    for (const x of [...new Set(w), ...w.slice(0, 10).map((v) => Math.max(0, v - 0.001)), 0, hist.max / 2])
      queries.push([name, x]);
  }
for (const [name, x] of queries) assert.deepEqual(a.byWeight(ai.get(name), x), b.byWeight(bi.get(name), x));
const data = Array.from({ length: 8000 }, (_, i) => ({
  exercise_title: 'A',
  weight_kg: 1 + (i % 101),
  rpe: 1 + (i % 10),
  reps: 1 + (i % 22),
  day: Math.floor(i / 20),
  measurements: { age: 20 + (i % 11), height: 175, weight: 75 },
}));
const profile = { age: 20, height: 172, weight: 72 };
const oldModel = require(path.join(before, 'backend/models/model')).buildModel(data, profile);
const newModel = require(path.join(after, 'backend/models/model')).buildModel(data, profile);
const stress = Array.from({ length: 300 }, (_, i) => ['A', (i % 100) + 0.123, 1 + (i % 10)]);
for (const args of stress) assert.deepEqual(newModel.predict(...args), oldModel.predict(...args));
function median(fn) {
  fn();
  fn();
  const t = [];
  for (let i = 0; i < 5; i++) {
    const s = performance.now();
    fn();
    t.push(performance.now() - s);
  }
  return t.sort((a, b) => a - b)[2];
}
function show(label, n, baseline, updated) {
  const x = median(baseline),
    y = median(updated);
  console.log(
    label,
    JSON.stringify({
      queries: n,
      baselineMs: +x.toFixed(3),
      updatedMs: +y.toFixed(3),
      speedup: +(x / y).toFixed(2),
      outputsIdentical: true,
    }),
  );
}
show(
  'Hevy weight-only',
  queries.length,
  () => queries.forEach(([name, x]) => b.byWeight(bi.get(name), x)),
  () => queries.forEach(([name, x]) => a.byWeight(ai.get(name), x)),
);
show(
  'RPE synthetic 8000-row profile/recency stress',
  stress.length,
  () => stress.forEach((x) => oldModel.predict(...x)),
  () => stress.forEach((x) => newModel.predict(...x)),
);
