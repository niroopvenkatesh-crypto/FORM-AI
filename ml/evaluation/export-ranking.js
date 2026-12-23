// # Workout ranking — export chronological training examples
'use strict';

const { rankingFeatures: features, context } = require('../../backend/models/recurrence');
const [first, second] = require('../../data/training-days.json');
const third = require('../../data/check-days.json');
for (const [log, days] of [first, second, third].entries()) {
  const seen = new Set();
  for (const [i, [day, counts]] of days.entries()) {
    const past = days.slice(0, i),
      ctx = context(past, day);
    for (const id of seen)
      console.log([log, i, +Object.hasOwn(counts, id), ...features(past, day, id, ctx)].join(','));
    // # Add today’s exercises only after building today’s examples
    Object.keys(counts).forEach((id) => seen.add(id));
  }
}
