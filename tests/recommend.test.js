// # Meal ranking — personal ratings and meal scores — tests
const test = require('node:test'),
  assert = require('node:assert/strict');
const { rankMenu, metrics, energy } = require('../backend/nutrition/recommend');
const rows = require('../backend/nutrition/menu');

// # Test — Verify Energy calculations check bounds and direction
test('Energy calculations check bounds and direction', () => {
  assert.equal(energy(2200, 'surplus', 200), 2400);
  assert.equal(energy(2200, 'deficit', 225), 1975);
  assert.equal(energy(2200, 'maintenance', 0), 2200);
  // # Test — Confirm that invalid input is rejected
  assert.throws(() => energy(1500, 'deficit', 400));
  // # Test — Confirm that invalid input is rejected
  assert.throws(() => energy(2000, 'surplus', -100));
});

// # Test — Verify Model supplies learned features and favourites boost similar meals
test('Model supplies learned features and favourites boost similar meals', () => {
  const like = new Set(['in-snack-16']);
  const normal = rankMenu(rows, new Set()),
    result = rankMenu(rows, like);
  assert.equal(metrics.meals, 550);
  assert.ok(metrics.accuracy > metrics.majority);
  // # Test — Check that baseline meal scores are positive
  assert.ok(normal.every((x) => x.affinity > 0));
  // # Test — Verify a favourite increases a related dish’s score
  assert.ok(result.some((x, i) => x.related && x.affinity > normal[i].affinity));
});
