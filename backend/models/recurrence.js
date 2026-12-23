// # Workout ranking — features from earlier training days
'use strict';

// Only earlier days are used, including when the target day is partially logged.
// Estimate what follows sessions with a similar mix of movements.

// # Workout ranking — earlier movement sequences
function context(days, day) {
  // # Exclude the prediction day and all future dates
  const past = days.filter(([d]) => d < day);
  const last = Object.keys(past.at(-1)?.[1] || {});
  const votes = new Map();
  let total = 0;
  for (let i = 1; i < past.length; i++) {
    const prior = past[i - 1][1];
    // # Measure how much two sessions overlap
    const common = last.filter((k) => Object.hasOwn(prior, k)).length;
    const overlap = common / (last.length + Object.keys(prior).length - common || 1);
    const w = overlap ** 2 * Math.exp((past[i][0] - day) / 60);
    total += w;
    for (const key of Object.keys(past[i][1])) votes.set(key, (votes.get(key) || 0) + w);
  }
  return {
    past,
    votes,
    total,
  };
}

// # Workout ranking — frequency, timing and recurrence
function rankingFeatures(days, day, id, ctx = context(days, day)) {
  days = ctx.past;
  // # Find earlier days containing this exercise
  const hits = days.filter(([t, sets]) => Object.hasOwn(sets, id));
  if (!hits.length) return null;
  const gap = day - hits.at(-1)[0];
  // # Count occurrences during the last n days
  const freq = (n) => hits.filter(([t]) => day - t <= n).length;
  // # Measure workload in the preceding two days
  const load = days
    .filter(([t]) => day > t && day - t <= 2)
    .reduce((s, [, sets]) => s + Object.values(sets).reduce((a, b) => a + b, 0), 0);
  const previous = days.slice(-24);
  // # Mark whether each session included this movement
  const marked = previous.map(([, s]) => Number(Object.hasOwn(s, id)));
  // # Find earlier workouts on the same weekday
  const weekday = days.filter(([t]) => (day - t) % 7 === 0).slice(-8);
  const sessionsAgo = marked.lastIndexOf(1) < 0 ? 25 : marked.length - marked.lastIndexOf(1);
  // # Test repeat intervals of two through seven sessions
  const cyclic = [2, 3, 4, 5, 6, 7].map((n) => {
    // # Count matches at this interval
    const repeats = marked.filter((v, i) => v && marked[i - n]).length;
    // # Normalise repeats by exercise frequency
    return ((marked.at(-n) || 0) * repeats) / (1 + marked.reduce((a, b) => a + b, 0));
  });
  // Decayed occurrence and session intervals use earlier workouts only.
  const intervals = hits
    .slice(-7)
    .map(([t], i, a) => (i ? t - a[i - 1][0] : 0))
    .slice(1);
  intervals.sort((a, b) => a - b);
  const period = intervals[Math.floor(intervals.length / 2)] || 0;
  const recent = [3, 6, 12].map((n) => marked.slice(-n).reduce((a, b) => a + b, 0) / n);
  const regularity = [
    ...recent,
    ...[14, 56, 90].map((n) => freq(n) / n),
    Math.min(gap, 90),
    Math.min(30, period),
    period ? Math.min(4, gap / period) : 0,
    ...[2, 3, 4, 5, 6, 7, 14].map((k) => Number(hits.some(([t]) => day - t === k))),
    ...[2, 3, 4, 5, 6, 7].map((n) => marked.filter((v, i) => v && i % n === marked.length % n).length / n),
  ];
  // # Assemble features in the order used during training
  return [
    1,
    Math.min(1, hits.length / 12),
    Math.min(1, freq(28) / 6),
    Math.min(1, freq(7) / 3),
    Math.min(1, gap / 21),
    ...[1, 2, 3, 4, 5, 6, 7, 14].map((g) => Number(gap === g)),
    Number(hits.some(([t]) => day - t === 7)),
    Math.min(1, hits.at(-1)[1][id] / 6),
    Math.min(1, load / 30),
    Math.min(1, load / 30) * Number(gap <= 2),
    ...Array.from(
      {
        length: 8,
      },
      (_, i) => marked.at(-i - 1) || 0,
    ),
    ...cyclic,
    (ctx.votes.get(id) || 0) / (ctx.total + 0.2),
    weekday.filter(([, s]) => Object.hasOwn(s, id)).length / (weekday.length + 1),
    marked.reduce((a, b) => a + b, 0) / (previous.length + 1),
    hits.length / (days.length + 1),
    Math.min(1, sessionsAgo / 8),
    ...regularity,
  ];
}
// # Convert the baseline score to a logistic probability
const predict = (w, x) => 1 / (1 + Math.exp(-w.reduce((s, v, i) => s + v * x[i], 0)));

// Preserve the original logistic model's feature schema.
function features(...args) {
  return rankingFeatures(...args)?.slice(0, -22) ?? null;
}
module.exports = {
  rankingFeatures,
  features,
  predict,
  context,
};
