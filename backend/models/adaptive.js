// # Workout ranking — run the trained XGBoost trees
'use strict';

const models = require('../../data/adaptive-ranking.json');

// # Workout ranking — combine tree outputs
function score(x) {
  let sum = 0;
  for (const model of models) {
    if (model.kind === 'logistic') {
      // # Compute the linear score from coefficients and intercept
      const raw = model.w.reduce((s, w, j) => s + w * x[j], model.base);
      sum += 1 / (1 + Math.exp(-raw));
      continue;
    }
    let raw = model.base || 0;
    // # XGBoost — start from the saved intercept and add each tree’s leaf value
    for (let node of model.trees) {
      while (Array.isArray(node)) {
        // # Follow the feature threshold until the branch reaches a numeric leaf
        const v = Math.fround(x[node[0]]);
        const left = model.kind === 'boost' ? v < Math.fround(node[1]) : v <= node[1];
        node = node[left ? 2 : 3];
      }
      raw += node;
    }
    // # Convert the boosted score to a probability before combining models
    sum += model.kind === 'boost' ? 1 / (1 + Math.exp(-raw)) : raw / model.trees.length;
  }
  return sum / models.length;
}

module.exports = score;
