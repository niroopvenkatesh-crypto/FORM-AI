'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { indexLogs, byWeight } = require('../backend/models/rep-library');

function reference(logs, weight) {
  const candidates = logs
    .filter((log) => weight <= log.max)
    .map((log) => {
      const ranked = log.sets
        .map((s) => ({ distance: Math.abs(s.weight_kg - weight), reps: s.reps, day: s.day }))
        .sort((a, b) => a.distance - b.distance);
      const limit = ranked[0].distance === 0 ? 0 : ranked[Math.min(4, ranked.length - 1)].distance;
      return { log, gap: ranked[0].distance, used: ranked.filter((x) => x.distance <= limit + 1e-8) };
    })
    .sort(
      (a, b) =>
        Number(weight < a.log.min) - Number(weight < b.log.min) ||
        a.gap - b.gap ||
        b.used.length - a.used.length,
    );
  if (!candidates.length) return null;
  const { log, gap, used } = candidates[0];
  const recent = log.source === 'Fitness App';
  const picked = recent ? used.filter((s) => s.day === Math.max(...used.map((v) => v.day))) : used;
  const reps = picked.map((v) => v.reps).sort((a, b) => a - b),
    mid = Math.floor(reps.length / 2);
  return {
    estimatedReps: reps.length % 2 ? reps[mid] : (reps[mid - 1] + reps[mid]) / 2,
    source: log.source,
    weightOnly: true,
    observedReps: [reps[0], reps.at(-1)],
    matchingDays: new Set(picked.map((s) => s.day)).size,
    neighborsUsed: picked.length,
    ...(recent ? { latestMatchingDay: true } : {}),
    exerciseRecords: log.sets.length,
    lowestRecordedKg: log.min,
    belowRecordedWeight: weight < log.min,
    nearestGap: +gap.toFixed(2),
  };
}
test('indexed neighbors agree with full sort for exact matches, epsilon ties, and source boundaries', () => {
  const logs = indexLogs({
    A: [7, 8, 9, 10, 10, 10 + 1e-9, 11, 12, 13, 14].map((w, i) => [i, 'Row', w, 20 - i, null]),
    B: [5, 6, 7, 8, 10, 11].map((w, i) => [i, 'Row', w, 11 + i, null]),
  }).get('Row');
  for (const weight of [0, 5, 7, 8.5, 9.5, 10, 10.000000001, 10.25, 11, 12, 13, 14, 15])
    assert.deepEqual(byWeight(logs, weight), reference(logs, weight), String(weight));
});
test('all public history weights and midpoints match full sort', () => {
  const histories = indexLogs(require('../data/rep-logs.json'));
  for (const logs of histories.values()) {
    const weights = [...new Set(logs.flatMap((l) => l.sets.map((s) => s.weight_kg)))].sort((a, b) => a - b);
    for (const w of [0, ...weights, ...weights.slice(1).map((v, i) => (v + weights[i]) / 2)])
      assert.deepEqual(byWeight(logs, w), reference(logs, w));
  }
});
