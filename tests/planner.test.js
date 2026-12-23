// # Meal planner — build a seven-day menu — tests
const { openDatabase } = require('../backend/database');
const test = require('node:test');
const assert = require('node:assert/strict');
const { makePlan } = require('../backend/nutrition/planner');
const db = openDatabase(':memory:');
const meals = db.prepare('SELECT * FROM meals').all();
db.close();
const prefs = {
  goal: 'maintain',
  dailyCalories: 2000,
  diet: 'any',
  avoid: [],
};

// # Test — Verify Every selectable target, diet, goal and all four rotations
test('Every selectable target, diet, goal and all four rotations', () => {
  let maxError = 0;
  for (const goal of ['maintain', 'lose', 'gain'])
    for (const diet of ['any', 'vegetarian', 'vegan', 'non-vegetarian'])
      for (let dailyCalories = 1200; dailyCalories <= 4000; dailyCalories += 50) {
        let previous = [];
        for (let i = 0; i < 4; i++) {
          const day = makePlan(
            meals,
            {
              ...prefs,
              goal,
              diet,
              dailyCalories,
            },
            previous,
          );
          assert.equal(day.plan.length, 4);
          // # Test — Check each meal in the generated plan
          day.plan.forEach((m, j) => {
            if (day.options[j].length > 1) assert.notEqual(m.id, previous[j]);
            if (diet === 'vegan') assert.equal(m.diet, 'vegan');
            if (diet === 'vegetarian') assert.notEqual(m.diet, 'non-vegetarian');
          });
          // # Test — Reuse the last choices to test rotation
          previous = day.plan.map((m) => m.id);
          maxError = Math.max(maxError, Math.abs(day.totalCalories - dailyCalories));
        }
      }
  console.log('Maximum target difference in kcal', maxError);
  assert.ok(maxError <= 12);
});

// # Test — Verify Exclusions apply to swaps and an impossible plan returns an error
test('Exclusions apply to swaps and an impossible plan returns an error', () => {
  const day = makePlan(meals, {
    ...prefs,
    avoid: ['soy', 'gluten', 'peanuts'],
  });
  // # Test — Check every alternative for excluded ingredients
  for (const m of day.options.flat())
    assert.ok(!JSON.parse(m.allergens).some((x) => ['soy', 'gluten', 'peanuts'].includes(x)));
  assert.ok(
    makePlan(meals, {
      ...prefs,
      avoid: ['soy', 'sesame', 'peanuts', 'dairy'],
    }).error,
  );
});

// # Test — Verify Three goals use different rankings
test('Three goals use different rankings', () => {
  // # Test — Prepare plans for this test
  const plans = ['gain', 'lose', 'maintain'].map((goal) =>
    makePlan(
      meals,
      {
        ...prefs,
        goal,
      },
      [],
    )
      .plan.map((x) => x.id)
      .join(),
  );
  assert.equal(new Set(plans).size, 3);
});
const extra = require('../backend/nutrition/menu');
const menu = meals.concat(extra);

// # Test — Verify Unique menu with traceable INDB and USDA nutrient data
test('Unique menu with traceable INDB and USDA nutrient data', () => {
  // # Test — Check the menu for duplicate IDs
  assert.equal(new Set(menu.map((m) => m.id)).size, 550);
  // # Test — Count choices derived from Indian recipes
  assert.equal(extra.filter((m) => m.source === 'INDB').length, 446);
  // # Test — Count USDA meal combinations
  assert.equal(extra.filter((m) => m.source === 'USDA').length, 88);
  for (const m of extra) for (const k of ['protein', 'carbs', 'fat', 'calories']) assert.ok(m[k] > 0);
});

// # Test — Verify Week respects filters even for favourites, with independent days
test('Week respects filters even for favourites, with independent days', () => {
  const settings = {
    ...prefs,
    diet: 'vegan',
    avoid: ['peanuts'],
    targets: {
      protein: 90,
    },
    favourites: ['in-lemon', 'in-snack-16'],
  };
  const day = makePlan(menu, settings);
  assert.equal(day.week.length, 7);
  assert.equal(new Set(day.week).size, 7);
  for (const meals of day.week) {
    assert.equal(meals.length, 4);
    for (const m of meals) {
      assert.equal(m.diet, 'vegan');
      assert.ok(!JSON.parse(m.allergens).includes('peanuts'));
    }
  }
});

// # Test — Verify Custom targets are compared across meals, favourites affect ranking
test('Custom targets are compared across meals, favourites affect ranking', () => {
  const day = makePlan(menu, {
    ...prefs,
    targets: {
      protein: 100,
      carbs: 250,
      fat: 65,
    },
  });
  assert.ok(Math.abs(day.macros.protein - 100) < 5);
  assert.ok(Math.abs(day.macros.carbs - 250) < 5);
  assert.ok(Math.abs(day.macros.fat - 65) < 5);
  assert.equal(
    makePlan(menu, {
      ...prefs,
      favourites: ['in-dosa'],
    }).plan[0].id,
    'in-dosa',
  );
});
