// # Meal planner — create dishes from food records
'use strict';

// All weights are grams. Prepared dishes use INDB per-100g values.
// Canned beans are drained and rinsed. Oats are measured dry before cooking.
const india = new Map(require('../../data/indb.json').map((r) => [r.id, r]));
// # Index USDA ingredients by ID
const usa = new Map(require('../../data/usda.json').map((r) => [String(r.id), r]));
const lists = require('../../data/ingredients.json'),
  menu = [];

// # Recipe catalogue — calculate a combination’s nutrients
function plate(source, meal_type, diet, name, items, family) {
  const fields = {
      kcal: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
    },
    parts = [],
    labels = [];
  for (const [code, grams, label] of items) {
    const row = source === 'INDB' ? india.get('ASC' + String(code).padStart(3, '0')) : usa.get(String(code));
    if (!row) throw Error('Unknown ingredient ' + code);
    for (const key of Object.keys(fields)) {
      if (!Number.isFinite(row[key])) throw Error('Incomplete nutrient data ' + code);
      fields[key] += (row[key] * grams) / 100;
    }
    parts.push(...(source === 'INDB' ? lists[row.id] : [row.name]));
    labels.push(grams + ' g ' + label);
  }
  // # Round each nutrient after combining ingredients
  const round = (k) => +fields[k].toFixed(2);
  // # Create a recipe with a stable ingredient-based ID
  menu.push({
    id: 'combo-' + items.map((x) => x[0]).join('-'),
    family,
    source,
    meal_type,
    diet,
    name,
    parts,
    description: source + ' · Base serving · ' + labels.join(' + '),
    allergens: '[]',
    calories: round('kcal'),
    protein: round('protein'),
    carbs: round('carbs'),
    fat: round('fat'),
  });
}

// # Lunch and dinner — Indian mains and sides
const mains = [
  [151, 'Moong dal'],
  [152, 'Urad dal'],
  [153, 'Lauki chana dal'],
  [154, 'Dry urad dal'],
  [155, 'Mixed dal'],
  [156, 'Whole moong'],
  [157, 'Masoor dal'],
  [158, 'Moth bean dal'],
  [159, 'Whole urad'],
  [160, 'Urad rajma dal'],
  [161, 'Kala chana'],
  [162, 'Chole'],
  [163, 'Lobia curry'],
  [164, 'Soybean curry'],
  [165, 'Rajma'],
  [169, 'Khatta chana'],
  [191, 'Matar paneer'],
  [195, 'Paneer curry'],
  [215, 'Palak paneer'],
  [226, 'Kadhai paneer'],
  [240, 'Chicken curry'],
  [242, 'Butter chicken'],
];
for (const [code, title] of mains) {
  const main = [code, india.get('ASC' + code).kcal < 100 ? 215 : 155, title];
  // # Pair an Indian main with a side dish
  const pair = (slot, side, items) =>
    plate(
      'INDB',
      slot,
      code >= 240 ? 'non-vegetarian' : 'vegetarian',
      title + ' · ' + side,
      [main, ...items],
      'main-' + code,
    );
  pair('Lunch', 'Vegetable pulao', [[115, 205, 'vegetable pulao']]);
  pair('Lunch', 'Mushroom pulao & raita', [
    [116, 175, 'mushroom pulao'],
    [273, 90, 'cucumber raita'],
  ]);
  pair('Dinner', 'Makki roti & salad', [
    [150, 85, 'makki roti'],
    [258, 100, 'pulse salad'],
  ]);
}

// # Breakfast and lunch — sambar combinations
for (const [code, title, grams] of [
  [144, 'Idli', 165],
  [146, 'Masala dosa', 155],
  [113, 'Steamed rice', 200],
]) {
  for (const [side, label] of [
    [170, 'moong chaat'],
    [258, 'pulse salad'],
  ]) {
    plate(
      'INDB',
      code === 113 ? 'Lunch' : 'Breakfast',
      'vegan',
      title + ' · Sambar & ' + label,
      [
        [code, grams, title],
        [167, 145, 'sambar'],
        [side, 90, label],
      ],
      'sambar',
    );
  }
}

// # Lunch and dinner — bean bowls
const beans = [
  [2644285, 'Black bean'],
  [2644286, 'Navy bean'],
  [2644287, 'Cannellini'],
  [2644288, 'Chickpea'],
  [2644289, 'Rajma'],
  [2644292, 'Pinto bean'],
  [2644293, 'Black-eyed pea'],
  [2644294, 'Great northern bean'],
];
for (const [code, title] of beans) {
  // # Build a bean bowl with measured ingredients
  const bowl = (slot, label, items) =>
    plate(
      'USDA',
      slot,
      'vegan',
      title + ' · ' + label,
      [[code, 210, title + ' (canned, drained and rinsed)'], ...items],
      'bean-' + code,
    );
  bowl('Lunch', 'Avocado & tomato bowl', [
    [2710824, 90, 'avocado'],
    [321360, 100, 'tomato'],
    [2346406, 80, 'cucumber'],
  ]);
  bowl('Lunch', 'Mango & pumpkin seed salad', [
    [2710833, 130, 'mango'],
    [2515380, 25, 'pumpkin seeds'],
    [2346389, 60, 'romaine'],
  ]);
  bowl('Lunch', 'Crunchy red cabbage slaw', [
    [2346408, 120, 'red cabbage'],
    [2258586, 80, 'carrot'],
    [2515381, 30, 'sunflower seeds'],
  ]);
  bowl('Dinner', 'Roasted sweet potato & greens', [
    [2346404, 180, 'sweet potato (raw weight, roast before serving)'],
    [2710822, 40, 'arugula'],
    [2515380, 15, 'pumpkin seeds'],
  ]);
  bowl('Dinner', 'Tomato & brown rice bowl', [
    [2512380, 55, 'dry brown rice (cook before serving)'],
    [2685581, 120, 'crushed tomatoes'],
  ]);
}

// # Breakfast and snacks — fruit combinations
for (const [code, title] of [
  [325430, 'Peach'],
  [2710831, 'Kiwi'],
  [1105547, 'Apple'],
  [2346399, 'Cherry'],
  [2346409, 'Strawberry'],
  [2346411, 'Blueberry'],
  [2710833, 'Mango'],
  [2346398, 'Pineapple'],
  [2710837, 'Plum'],
  [2346410, 'Raspberry'],
]) {
  // # Combine fruit with a breakfast or snack
  const fruit = (slot, label, items, grams = 120) =>
    plate(
      'USDA',
      slot,
      items.some((x) => x[0] === 330137) ? 'vegetarian' : 'vegan',
      title + ' · ' + label,
      [[code, grams, title], ...items],
      'fruit-' + code,
    );
  fruit('Breakfast', 'Chia porridge', [
    [2346396, 65, 'dry rolled oats (cook in water)'],
    [2710819, 15, 'chia seeds (soaked)'],
  ]);
  fruit('Breakfast', 'Greek yogurt & walnut bowl', [
    [330137, 200, 'Greek yogurt'],
    [2346394, 25, 'walnuts'],
  ]);
  fruit('Snack', 'Pistachio fruit cup', [[2515379, 25, 'pistachios']]);
  fruit(
    'Snack',
    'Seed crunch',
    [
      [2515380, 12, 'pumpkin seeds'],
      [2515381, 12, 'sunflower seeds'],
    ],
    150,
  );
}

module.exports = menu;
