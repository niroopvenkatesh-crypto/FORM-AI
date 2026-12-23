// # Rep predictor — KNN regression
'use strict';

// Exercise-specific, distance-weighted KNN regression. No external dependencies.
const { similarity } = require('../workouts/workout-profile');

// # KNN — start with five neighbours and keep ties
const K = 5;

// # KNN — reject incomplete workout rows
function valid(r) {
  return (
    typeof r.exercise_title === 'string' &&
    r.exercise_title.trim() &&
    [r.weight_kg, r.rpe, r.reps].every(Number.isFinite) &&
    r.weight_kg >= 0 &&
    r.rpe >= 1 &&
    r.rpe <= 10 &&
    r.reps > 0
  );
}

// # KNN — synthetic fallback examples
function demoRows() {
  // Artificial examples for demonstrating the pipeline ONLY; not measured fitness data.
  return ['Bench Press (demo)', 'Squat (demo)', 'Deadlift (demo)'].flatMap((exercise_title, j) =>
    [20, 30, 40, 50, 60].flatMap((weight_kg) =>
      [6, 8, 10].map((rpe) => ({
        exercise_title,
        weight_kg,
        rpe,
        reps: Math.max(1, Math.round(15 + j * 2 - weight_kg / 5 + (rpe - 8) * 1.5)),
      })),
    ),
  );
}

// # KNN — group sets by exercise and require three samples
function buildModel(rows, profile = null, { rolling = false } = {}) {
  const groups = new Map();
  for (const r of rows.filter(valid)) {
    const name = r.exercise_title.trim();
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(r);
  }
  for (const [name, records] of groups) if (records.length < 3) groups.delete(name);

  // # Recency — use training days per exercise, independent of file order.
  // A missing date disables recency for the group rather than guessing an order.
  const ages = new Map();
  for (const [name, records] of groups) {
    if (!records.every((r) => Number.isFinite(r.day))) continue;
    const dates = [...new Set(records.map((r) => r.day))].sort((a, b) => b - a);
    if (dates.length > 1) ages.set(name, new Map(dates.map((day, i) => [day, i])));
  }

  // Cache statistics that are stable for this built model.
  const stats = new Map();
  for (const [name, records] of groups) {
    let minW = Infinity,
      maxW = -Infinity,
      minR = Infinity,
      maxR = -Infinity,
      sum = 0;
    const fits = [];
    for (const r of records) {
      minW = Math.min(minW, r.weight_kg);
      maxW = Math.max(maxW, r.weight_kg);
      minR = Math.min(minR, r.rpe);
      maxR = Math.max(maxR, r.rpe);
      sum += r.reps;
      fits.push(similarity(profile, r.measurements));
    }
    stats.set(name, { minW, maxW, minR, maxR, fits, mean: sum / records.length });
  }

  // # KNN — validate inputs and flag gaps in exercise history
  function predict(name, weight, rpe) {
    const records = groups.get(name);
    if (!records) throw Error('Choose an available exercise.');
    if (!Number.isFinite(weight) || !Number.isFinite(rpe) || weight < 0 || rpe < 1 || rpe > 10)
      throw Error('Enter a nonnegative weight and RPE from 1 to 10.');
    // # Collect the observed load and effort ranges
    const { minW, maxW, minR, maxR, fits, mean } = stats.get(name);
    if (weight > maxW) throw Error('The highest recorded weight is ' + maxW + ' kg.');

    // # KNN — compare weight and effort within one exercise
    const neighbors = records
      .map((r, i) => ({
        day: r.day,
        reps: r.reps,
        fit: fits[i],
        d: Math.hypot((weight - r.weight_kg) / (maxW - minW || 1), (rpe - r.rpe) / (maxR - minR || 1)),
      }))
      .sort((a, b) => a.d - b.d || b.fit - a.fit);

    // # KNN — favour exact matches and weight nearby sets
    const exact = neighbors[0].d === 0;
    const cutoff = exact ? 0 : neighbors[Math.min(K, neighbors.length) - 1].d;
    // Keep every exact match or every tie at the fifth distance.
    const used = neighbors.filter((n) => n.d <= cutoff);
    // # Assign each neighbour a distance and profile weight
    const weighted = used.map((n) => ({
      ...n,
      w: n.fit * (exact ? 1 : 1 / (n.d + 1e-6)),
    }));
    // # Divide weighted reps by total weight
    const knn = weighted.reduce((s, n) => s + n.reps * n.w, 0) / weighted.reduce((s, n) => s + n.w, 0);
    // Regularize a sparse local estimate with three observations' worth of
    // exercise history. Never use another lifter or a different exercise.

    // # Rep estimate — blend the local prediction with the exercise average
    // # Neighbour support — a single dominant match counts less than several balanced matches
    const support = weighted.reduce((s, n) => s + n.w, 0) ** 2 / weighted.reduce((s, n) => s + n.w * n.w, 0);
    // Preserve the original distance blend when only one day is available.
    let estimate = (support * knn + 3 * mean) / (support + 3);
    const age = ages.get(name);
    if (age) {
      // Halve influence for each earlier training day. Offset by the most
      // recent day in each pool so long histories cannot underflow to 0/0.
      const recentCenter = (pool) => {
        const newest = Math.min(...pool.map((n) => age.get(n.day)));
        let total = 0,
          sum = 0;
        for (const n of pool) {
          const weight = n.fit * 2 ** (newest - age.get(n.day));
          total += weight;
          sum += weight * n.reps;
        }
        if (!rolling) return sum / total;
        // Weighted median for a regularly refreshed personal history.
        // Retain all distance ties and leave the frozen public model unchanged.
        let cumulative = 0;
        for (const n of [...pool].sort((a, b) => a.reps - b.reps)) {
          cumulative += n.fit * 2 ** (newest - age.get(n.day));
          if (cumulative >= total / 2) return n.reps;
        }
        return sum / total;
      };
      // Equal shares balance the nearest matches with the exercise trend.
      estimate = (recentCenter(used) + recentCenter(neighbors)) / 2;
    }
    // # Return the estimate and its supporting evidence
    return {
      ...(rolling && age ? { rollingMedian: true } : {}),
      outsideRecordedRpe: rpe < minR || rpe > maxR,
      recordedRpe: [minR, maxR],
      belowRecordedWeight: weight < minW,
      lowestRecordedKg: minW,
      recencyWeighted: Boolean(age),
      profileWeighted: (age ? neighbors : used).some((n) => n.fit !== 1),
      estimatedReps: Math.round(10 * estimate) / 10,
      // A whole-rep planning target accompanies the original decimal estimate.
      ...(!rolling ? { wholeReps: Math.round(Math.round(10 * estimate) / 10) } : {}),
      knn,
      mean,
      neighborsUsed: used.length,
      exerciseRecords: records.length,
    };
  }
  // # Calculate valid input history for each movement
  const exercises = [...groups]
    .map(([name, rs]) => ({
      name,
      records: rs.length,
      minWeight: Math.min(...rs.map((r) => r.weight_kg)),
      maxWeight: Math.max(...rs.map((r) => r.weight_kg)),
      minRpe: Math.min(...rs.map((r) => r.rpe)),
      maxRpe: Math.max(...rs.map((r) => r.rpe)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // # Count only records in eligible exercise groups
  return {
    exercises,
    predict,
    records: exercises.reduce((s, r) => s + r.records, 0),
  };
}

// # Rep predictor — use demo data only without usable records
function createPredictor(rows) {
  let model = buildModel(rows),
    source = 'Imported workout records';
  if (!model.exercises.length) {
    model = buildModel(demoRows());
    source = 'Synthetic demonstration data (not Kaggle)';
  }
  return {
    ...model,
    source,
  };
}

module.exports = {
  createPredictor,
  buildModel,
};
