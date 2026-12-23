// # Rep predictor — independent exercise histories from public logs
'use strict';

const { buildModel } = require('./model');

// # Training data — keep every source separate and leave missing RPE blank
function indexLogs(logs) {
  const byName = new Map();
  for (const [source, rows] of Object.entries(logs)) {
    const groups = new Map();
    for (const [day, name, kg, reps, rpe] of rows) {
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push({ day, exercise_title: name, weight_kg: kg, reps, rpe });
    }
    for (const [name, sets] of groups) {
      if (sets.length < 3) continue;
      if (!byName.has(name)) byName.set(name, []);
      // # Find the range within this exercise and source
      const weights = sets.map((s) => s.weight_kg);
      byName.get(name).push({
        source,
        sets,
        sortedByWeight: [...sets].sort((a, b) => a.weight_kg - b.weight_kg),
        effort: buildModel(sets),
        min: Math.min(...weights),
        max: Math.max(...weights),
      });
    }
  }
  return byName;
}

// # Weight-only KNN — include all ties to avoid ordering bias
function nearby(log, weight) {
  // Locate the closest loads in a pre-sorted history without sorting on every query.
  const sorted = log.sortedByWeight || [...log.sets].sort((a, b) => a.weight_kg - b.weight_kg);
  let lo = 0,
    hi = sorted.length;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (sorted[mid].weight_kg < weight) lo = mid + 1;
    else hi = mid;
  }
  let left = lo - 1,
    right = lo;
  const used = [];
  const ld = () => (left < 0 ? Infinity : Math.abs(sorted[left].weight_kg - weight));
  const rd = () => (right >= sorted.length ? Infinity : Math.abs(sorted[right].weight_kg - weight));
  const gap = Math.min(ld(), rd());
  let limit = gap === 0 ? 0 : Infinity;
  while (left >= 0 || right < sorted.length) {
    const a = ld(),
      b = rd(),
      distance = Math.min(a, b);
    if (distance > limit + 1e-8) break;
    const value = a <= b ? sorted[left--] : sorted[right++];
    used.push({ distance, reps: value.reps, day: value.day });
    if (gap !== 0 && used.length === Math.min(5, sorted.length)) limit = distance;
  }
  return { log, used, gap };
}

// # Weight-only KNN — choose the best covered log, never pool lifters
function byWeight(logs, weight) {
  // # Exclude sources whose maximum load is too low
  const candidates = logs.filter((log) => weight <= log.max).map((log) => nearby(log, weight));
  // # Prefer covered weights, then proximity and sample size
  candidates.sort(
    (a, b) =>
      Number(weight < a.log.min) - Number(weight < b.log.min) ||
      a.gap - b.gap ||
      b.used.length - a.used.length,
  );
  if (!candidates.length) return null;
  const { log, used, gap } = candidates[0];
  // # Median KNN — resist unusually long or short sets at a similar load.
  // Only this history improved on both earlier development windows.
  const recent = log.source === 'Fitness App';
  const latest = recent ? used.reduce((d, s) => Math.max(d, s.day), -Infinity) : null;
  const selected = recent ? used.filter((s) => s.day === latest) : used;
  const reps = selected.map((s) => s.reps).sort((a, b) => a - b);
  const middle = Math.floor(reps.length / 2);
  const median = reps.length % 2 ? reps[middle] : (reps[middle - 1] + reps[middle]) / 2;
  return {
    estimatedReps: median,
    source: log.source,
    weightOnly: true,
    observedReps: [reps[0], reps.at(-1)],
    matchingDays: new Set(selected.map((s) => s.day)).size,
    neighborsUsed: selected.length,
    ...(recent ? { latestMatchingDay: true } : {}),
    exerciseRecords: log.sets.length,
    lowestRecordedKg: log.min,
    belowRecordedWeight: weight < log.min,
    nearestGap: +gap.toFixed(2),
  };
}

// # Rep predictor — keep original estimates wherever both inputs are covered
function expandPredictor(base, logs) {
  const extra = indexLogs(logs);
  // # Index the original effort model by exercise
  const original = new Map(base.exercises.map((x) => [x.name, x]));
  // # Copy the catalogue before merging public counts
  const index = new Map(base.exercises.map((x) => [x.name, { ...x }]));
  let records = base.records;
  for (const [name, histories] of extra) {
    for (const log of histories) {
      const item = index.get(name) || { name, records: 0, minWeight: log.min, maxWeight: log.max };
      item.minWeight = Math.min(item.minWeight, log.min);
      item.maxWeight = Math.max(item.maxWeight, log.max);
      item.records += log.sets.length;
      index.set(name, item);
      records += log.sets.length;
    }
  }

  // # Mixed histories — keep gaps between separate sources' load ranges.
  for (const [name, item] of index) {
    const histories = extra.get(name) || [];
    const rated = [original.get(name), ...histories.map((log) => log.effort.exercises[0])].filter(Boolean);
    item.hasEffort = rated.length > 0;
    item.effortRanges = rated.map((x) => [x.minWeight, x.maxWeight]);
    item.weightOnlyMax = Math.max(-1, ...histories.map((log) => log.max));
  }

  // # Rep predictor — validate input before looking up a matching public log
  function predict(name, weight, rpe) {
    const item = index.get(name);
    if (!item) throw Error('Choose an available exercise.');
    if (!Number.isFinite(weight) || weight < 0 || weight > item.maxWeight) {
      throw Error('Enter a weight from 0 to ' + item.maxWeight + ' kg.');
    }
    const histories = extra.get(name) || [];
    const ratedLoad = item.effortRanges.some(([min, max]) => weight >= min && weight <= max);
    // An omitted or null effort is valid only for a weight-only prediction.
    if (rpe == null) {
      if (ratedLoad || weight > item.weightOnlyMax) throw Error('Enter RPE from 1 to 10.');
      return byWeight(histories, weight);
    }
    if (!Number.isFinite(rpe) || rpe < 1 || rpe > 10) throw Error('Enter RPE from 1 to 10.');
    const old = original.get(name);
    // # Check both weight and effort against one history
    const covers = (x) =>
      x && weight >= x.minWeight && weight <= x.maxWeight && rpe >= x.minRpe && rpe <= x.maxRpe;
    // # Model choice — prefer the original history when both inputs are in range.
    if (covers(old)) return base.predict(name, weight, rpe);
    for (const log of histories) {
      if (covers(log.effort.exercises[0])) {
        return { ...log.effort.predict(name, weight, rpe), source: log.source };
      }
    }
    // Missing RPE stays missing. The fallback uses distance in kilograms only.
    const fallback = byWeight(histories, weight);
    if (
      old &&
      weight <= old.maxWeight &&
      (!fallback || fallback.belowRecordedWeight || (weight >= old.minWeight && fallback.nearestGap > 0))
    ) {
      return base.predict(name, weight, rpe);
    }
    // Explain why a supplied effort did not influence the result.
    return {
      ...fallback,
      rpeIgnored: true,
      fallbackReason: ratedLoad ? 'effort-out-of-range' : 'no-rated-load',
    };
  }

  // # Return the combined alphabetical exercise list
  return {
    records,
    predict,
    extra,
    source: 'Public workout logs',
    exercises: [...index.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

module.exports = { expandPredictor, indexLogs, byWeight };
