// # Meal planner — merge the three recipe sources

module.exports = [
  ...require('./base-menu'),
  ...require('../../data/expanded.json'),
  ...require('./combinations'),
];
