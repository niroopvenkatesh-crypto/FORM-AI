'use strict';

const { buildModel } = require('../../backend/models/model');
const { rankingFeatures: features, context } = require('../../backend/models/recurrence');
const score = require('../../backend/models/adaptive');

const { readHistory } = require('../../backend/models/history-file');
function evaluate(rows, fraction = 0.8, rolling = true) {
  const days = [...new Set(rows.map((r) => r.day))].sort((a, b) => a - b);
  if (days.length < 2) throw Error('At least two distinct dates required');
  const start = days[Math.max(1, Math.floor(fraction * days.length))];
  const initial = rows.filter((r) => r.day < start);
  const frozen = buildModel(initial);
  const summary = {
    train: initial.length,
    test: rows.length - initial.length,
    insufficientHistory: 0,
    aboveMax: 0,
  };
  const stats = () => ({ sets: 0, hits: 0, error: 0 });
  const groups = { inRange: stats(), flagged: stats(), allPredictions: stats() };
  let hits = 0,
    picks = 0;
  const seen = new Set(),
    past = [];
  for (const day of days) {
    const today = rows.filter((r) => r.day === day);
    const counts = Object.create(null);
    if (day >= start) {
      const model = rolling
        ? buildModel(
            rows.filter((r) => r.day < day),
            null,
            { rolling: true },
          )
        : frozen;
      for (const r of today) {
        const e = model.exercises.find((e) => e.name === r.exercise_title);
        if (!e) {
          summary.insufficientHistory++;
          continue;
        }
        if (r.weight_kg > e.maxWeight) {
          summary.aboveMax++;
          continue;
        }
        const p = model.predict(e.name, r.weight_kg, r.rpe);
        const delta = Math.abs(r.reps - p.estimatedReps);
        for (const s of [
          groups.allPredictions,
          p.belowRecordedWeight || p.outsideRecordedRpe ? groups.flagged : groups.inRange,
        ]) {
          s.sets++;
          s.hits += Number(delta <= 2);
          s.error += delta;
        }
      }
      if (seen.size >= 5) {
        const ctx = context(past, day);
        const top = [...seen]
          .map((id) => [id, score(features(past, day, id, ctx))])
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5);
        hits += top.filter(([id]) => today.some((r) => r.exercise_title === id)).length;
        picks += 5;
      }
    }
    // Add the full session only after scoring every set for this day.
    for (const r of today) {
      seen.add(r.exercise_title);
      counts[r.exercise_title] = (counts[r.exercise_title] || 0) + 1;
    }
    past.push([day, counts]);
  }
  for (const s of Object.values(groups)) {
    s.mae = s.sets ? +(s.error / s.sets).toFixed(4) : null;
    delete s.error;
  }
  return {
    ...summary,
    ...groups,
    rollingRanking: { hits, picks, precision5: picks ? +(hits / picks).toFixed(5) : null },
  };
}
if (require.main === module) {
  if (!process.argv[2]) throw Error('Pass one JSON file per person. See docs/STEP12.md.');
  for (const [i, file] of process.argv.slice(2).entries()) {
    const rows = readHistory(file);
    console.log('External log', i + 1, { fixed: evaluate(rows, 0.8, false), rolling: evaluate(rows) });
  }
}
module.exports = { readHistory, evaluate };
