// # Ingredient exclusions — screen food names and ingredients — tests
const { openDatabase } = require('../backend/database');
const test = require('node:test'),
  assert = require('node:assert/strict');
const { screen, analyse, groups, library, ingredients } = require('../backend/nutrition/allergens');
const { makePlan } = require('../backend/nutrition/planner');
const db = openDatabase(':memory:');
const meals = db.prepare('SELECT * FROM meals').all().concat(require('../backend/nutrition/menu'));
db.close();
const prefs = {
  goal: 'maintain',
  diet: 'any',
  dailyCalories: 2000,
  avoid: [],
};

// # Test — Verify All filters exclude direct and possible matches throughout week and swaps
test('All filters exclude direct and possible matches throughout week and swaps', () => {
  const screened = meals.map(screen);
  assert.equal(screened.length, 550);
  for (const key of groups) {
    // # Test — Prepare blocked for this test
    const blocked = screened.filter((m) => m.review.flags.includes(key)).map((m) => m.id);
    const result = makePlan(meals, {
      ...prefs,
      avoid: [key],
      favourites: blocked,
    });
    assert.ok(!result.error, key);
    for (const meal of [...result.options.flat(), ...result.week.flat()])
      assert.ok(!blocked.includes(meal.id), meal.id + ' ' + key);
  }
});

// # Test — Verify Ingredient patterns cover each selection, including Indian terms
test('Ingredient patterns cover each selection, including Indian terms', () => {
  const terms = [
    'ghee',
    'yolk',
    'salmon',
    'barley',
    'groundnut',
    'til',
    'tofu',
    'cashewnuts',
    'prawn',
    'maida',
    'rolled oats',
    'rai',
    'sulfites',
    'lupin',
    'celery',
  ];
  assert.equal(terms.length, groups.length);
  // # Test — Check ingredient aliases against their expected groups
  terms.forEach((term, i) => assert.ok(analyse([term]).flags.includes(groups[i]), term));
  for (const term of ['soy yogurt', 'peanut butter', 'oat milk', 'almond butter', 'coconut milk'])
    assert.ok(!analyse([term]).flags.includes('dairy'));
  assert.ok(!analyse(['eggplant']).flags.includes('eggs'));
  assert.ok(analyse(['bread']).check.wheat);
});

// # Test — Verify Real ingredient checks and missing choices
test('Real ingredient checks and missing choices', () => {
  // # Test — Look up screening evidence for a sample dish
  const byId = (id) => screen(meals.find((x) => x.id === id)).review;
  assert.ok(byId('in-dosa').matched.mustard);
  assert.ok(byId('in-lemon').matched.peanuts);
  assert.ok(byId('in-tamarind').matched['tree nuts']);
  assert.ok(byId('berry-oats').check.gluten);
  assert.ok(byId('chicken-wrap').matched.dairy);
  assert.ok(!byId('us-banana').flags.includes('dairy'));
  // # Test — Test a restricted breakfast selection
  assert.ok(
    makePlan(
      meals.filter((m) => m.meal_type !== 'Breakfast' || m.id === 'berry-oats'),
      {
        ...prefs,
        avoid: groups,
      },
    ).error,
  );
  const full = makePlan(meals, {
    ...prefs,
    avoid: groups,
  });
  // # Test — Check exclusions across every offered substitute
  assert.ok(full.error || full.options.flat().every((m) => m.review.flags.length === 0));
  assert.ok(
    makePlan(meals, {
      ...prefs,
      avoid: ['unknown'],
    }).error,
  );
});

// # Test — Verify Food library uses all INDB ingredient lists and USDA names
test('Food library uses all INDB ingredient lists and USDA names', () => {
  const { indb, usda } = library();
  assert.equal(indb.length, 1014);
  assert.equal(usda.length, 352);
  // # Test — Verify ingredient lists and screening for Indian recipes
  assert.ok(indb.every((r) => ingredients[r.id]?.length && r.review));
  // # Test — Verify tree nut detection in a USDA record
  assert.ok(usda.find((r) => r.id == 2346393).review.matched['tree nuts']);
});

// # Vegan recipes — remove generic assumptions while retaining evidence.
test('vegan dressing and pita keep relevant warnings', () => {
  for (const [id, expected] of [
    ['chickpea-bowl', 'mustard'],
    ['lentil-soup', 'gluten'],
  ]) {
    const dish = meals.find((m) => m.id === id);
    const flags = screen(dish).review.flags;
    assert.ok(flags.includes(expected));
    assert.ok(!flags.includes('eggs') && !flags.includes('dairy'));
    assert.ok(screen({ ...dish, allergens: '["eggs"]' }).review.flags.includes('eggs'));
  }
  assert.ok(analyse(['milk'], [], true).flags.includes('dairy'));
  assert.ok(analyse(['dressing']).flags.includes('eggs'));
});

// # Regeneration — rotate through the eligible lunches before repeating.
test('mixed diet cycles through day zero and compact options preserve the ranking', () => {
  const { compactPlan } = require('../backend/nutrition/planner');
  const settings = { ...prefs, diet: 'non-vegetarian' };
  const first = makePlan(meals, settings);
  const eligible = first.todayOptions[1].filter((m) => m.diet === settings.diet);
  assert.ok(eligible.length > 2);
  let current = first;
  for (const next of [...eligible.slice(1), eligible[0]]) {
    current = makePlan(
      meals,
      settings,
      current.week[0].map((m) => m.id),
    );
    assert.equal(current.week[0][1].id, next.id);
  }
  const compact = compactPlan(first);
  assert.ok(JSON.stringify(compact).length < JSON.stringify(first).length);
  compact.todayOrder.forEach((order, i) => {
    assert.deepEqual(
      order.map((j) => compact.options[i][j].id),
      first.todayOptions[i].map((m) => m.id),
    );
  });
});

test('generated portions never exceed six even with a tiny recipe', () => {
  const tiny = meals.map((m) => (m.meal_type === 'Lunch' ? { ...m, calories: 10 } : m));
  assert.match(makePlan(tiny, prefs).error, /six servings/);
});

// # Detect sesame in the original library record and independently by title.
test('sesame exclusions cover BFP412 and title-only matches', () => {
  const brittle = library().indb.find((r) => r.id === 'BFP412');
  assert.ok(brittle.review.flags.includes('sesame'));
  assert.ok(analyse(['Gingerlly/Till seeds']).matched.sesame);
  assert.ok(analyse(['Till seeds']).matched.sesame);
  const recipe = { name: 'Sesame brittle', parts: ['Jaggery'], allergens: '[]' };
  assert.equal(screen(recipe).review.matched.sesame, recipe.name);
  assert.ok(!screen({ ...recipe, name: 'Vanilla ice cream without egg' }).review.flags.includes('eggs'));
  assert.ok(
    screen({ ...recipe, name: 'Vanilla ice cream without egg', parts: ['egg yolk'] }).review.flags.includes(
      'eggs',
    ),
  );
});
