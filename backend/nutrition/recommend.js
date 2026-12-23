// # Meal ranking — personal ratings and meal scores
'use strict';

const { meals: vectors, metrics } = require('../../data/ranker.json');
// Refit each user's regularised linear preference model from current ratings.
// Replacing or removing feedback cannot double-count an old rating.

// # Meal preferences — fit the personal rating model
function fitTaste(ratings) {
  const w = Array(51).fill(0);
  // # Use ratings only for meals with saved feature vectors
  const examples = Object.entries(ratings).filter(([id]) => vectors[id]?.vector);
  for (let pass = 0; pass < 10; pass++)
    for (const [id, r] of examples) {
      const v = vectors[id].vector;
      // # Measure the difference between the rating and predicted preference
      const error = (r - 3) / 2 - v.reduce((n, a, i) => n + w[i] * a, 0);
      // # Update each feature weight and shrink large coefficients
      v.forEach((a, i) => {
        w[i] += 0.22 * (error * a - 0.005 * w[i]);
      });
    }
  return w;
}

// # Meal ranking — combine ratings, favourites and meal type
function rankMenu(meals, likes, ratings = {}) {
  const weights = fitTaste(ratings);
  // # Use eligible favourites as similarity references
  const seeds = meals.filter((x) => likes.has(x.id) && vectors[x.id]);
  // # Score each meal independently
  return meals.map((m) => {
    const learned = vectors[m.id];
    let similarity = 0,
      near = '';
    if (learned)
      for (const liked of seeds) {
        if (m.id === liked.id) continue;
        const v = vectors[liked.id].vector;
        // # Compute similarity to one favourite
        const score = learned.vector.reduce((n, x, i) => n + x * v[i], 0);
        if (score > similarity) {
          similarity = score;
          near = liked.name;
        }
      }
    // # Estimate personal preference from learned weights
    const taste = learned?.vector.reduce((n, a, i) => n + a * weights[i], 0) || 0;
    return {
      ...m,
      taste,
      affinity: 0.8 * taste + 0.26 * (learned?.fit || 0) + 0.75 * similarity,
      related: similarity >= 0.5 ? near : '',
    };
  });
}

// # Calories — calculate the daily target
function energy(base, mode, amount) {
  if (
    !['direct', 'maintenance', 'deficit', 'surplus'].includes(mode) ||
    !Number.isInteger(base) ||
    base < 1 ||
    base > 5000 ||
    !Number.isInteger(amount) ||
    amount < 0 ||
    amount > 1000
  )
    throw Error('Check calorie inputs.');
  const sign = mode === 'deficit' ? -1 : mode === 'surplus' ? 1 : 0;
  if ((sign && amount === 0) || (!sign && amount !== 0)) throw Error('Check the adjustment.');
  const target = base + sign * amount;
  if (target < 1200 || target > 4000) throw Error('Final target outside the supported planner range.');
  return target;
}

function predictStars(ratings, id) {
  const vector = vectors[id]?.vector;
  if (!vector || Object.hasOwn(ratings, id)) return null;
  const weights = fitTaste(ratings);
  const guess = 3 + 2 * vector.reduce((sum, v, i) => sum + v * weights[i], 0);
  return Math.max(1, Math.min(5, guess));
}

module.exports = {
  predictStars,
  rankMenu,
  metrics,
  energy,
};
