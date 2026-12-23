// # Workout ranking — verify saved XGBoost scores
'use strict';

const score = require('../../backend/models/adaptive'),
  assert = require('node:assert/strict');
const { context, rankingFeatures: features } = require('../../backend/models/recurrence');
const logs = [...require('../../data/training-days.json'), require('../../data/check-days.json')];
const { selected, precision5 } = require('../../data/adaptive-validation.json').ranking;
for (const [j, days] of logs.entries()) {
  let hits = 0,
    total = 0;
  const seen = new Set();
  for (const [i, [day, counts]] of days.entries()) {
    if ((j !== 0 || i >= 300) && seen.size >= 5) {
      const past = days.slice(0, i),
        ctx = context(past, day);
      // # Score familiar exercises and select the top five
      const chosen = [...seen]
        .map((id) => ({
          id,
          value: score(features(past, day, id, ctx)),
        }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 5);
      // # Count recommendations logged on this day
      hits += chosen.filter(({ id }) => counts[id]).length;
      total += 5;
    }
    // # Update history after checking predictions
    Object.keys(counts).forEach((id) => seen.add(id));
  }
  console.log(j, hits, total, hits / total);
  assert.ok(Math.abs(hits / total - precision5[selected][j]) < 0.00001);
}
