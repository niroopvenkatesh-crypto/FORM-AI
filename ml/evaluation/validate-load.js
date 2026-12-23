// # Weight-only KNN — hold out the last fifth of dates for each log
'use strict';

const { indexLogs, byWeight } = require('../../backend/models/rep-library');
const logs = require('../../data/rep-logs.json');
for (const [source, rows] of Object.entries(logs)) {
  // # Sort distinct dates for the chronological split
  const dates = [...new Set(rows.map((r) => r[0]))].sort((a, b) => a - b);
  const cutoff = dates[Math.floor(dates.length * 0.8)];
  // # Index the earlier dates from this log
  const index = indexLogs({ [source]: rows.filter((r) => r[0] < cutoff) });
  // # Hold out later workouts for evaluation
  const test = rows.filter((r) => r[0] >= cutoff);
  const errors = [];
  let eligible = 0,
    error = 0,
    baseline = 0,
    withinTwo = 0;
  for (const [, exercise, weight, reps] of test) {
    const histories = index.get(exercise);
    if (!histories) continue;
    const prediction = byWeight(histories, weight);
    if (!prediction || prediction.belowRecordedWeight) continue;
    const samples = histories[0].sets;
    // # Calculate the exercise average as a baseline
    const mean = samples.reduce((sum, s) => sum + s.reps, 0) / samples.length;
    errors.push(Math.abs(prediction.estimatedReps - reps));
    error += Math.abs(prediction.estimatedReps - reps);
    baseline += Math.abs(mean - reps);
    withinTwo += Number(Math.abs(prediction.estimatedReps - reps) <= 2);
    eligible++;
  }
  errors.sort((a, b) => a - b);
  console.log(source, {
    coveragePercent: (100 * eligible) / test.length,
    withinTwoPercent: eligible ? (100 * withinTwo) / eligible : null,
    p90AbsoluteError: errors[Math.ceil(0.9 * eligible) - 1],
    eligible,
    withinTwo,
    total: test.length,
    mae: error / eligible,
    meanMAE: baseline / eligible,
  });
}
