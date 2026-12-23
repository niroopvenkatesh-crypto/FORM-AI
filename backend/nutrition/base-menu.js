// # Meal planner — recipes and nutrient totals
'use strict';

// Ingredient amounts are multiples of INDB serving units or grams for USDA.
const india = new Map(require('../../data/indb.json').map((r) => [r.id, r]));
// # Index USDA records by food ID
const us = new Map(require('../../data/usda.json').map((r) => [String(r.id), r]));
const menu = [];

// # Recipe catalogue — compute serving totals
function add(id, meal_type, name, diet, allergens, amounts) {
  const source = id.startsWith('in-') ? 'INDB' : 'USDA';
  const values = {
    kcal: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
  };
  const ingredients = [],
    parts = [];
  for (const [code, amount, label] of amounts) {
    const row = source === 'INDB' ? india.get('ASC' + String(code).padStart(3, '0')) : us.get(String(code));
    if (source === 'INDB') {
      const items = require('./allergens').ingredients[row.id];
      if (!items?.length) throw Error('Missing ingredients for ' + row.id);
      parts.push(...items);
    } else parts.push(row.name);
    const profile = source === 'INDB' ? row.serving : row;
    for (const key of Object.keys(values)) {
      if (!Number.isFinite(profile[key])) throw Error('Missing nutrient in ' + row.id);
      values[key] += (profile[key] * amount) / (source === 'INDB' ? 1 : 100);
    }
    ingredients.push(amount + (source === 'INDB' ? ' × ' : ' g ') + label);
  }
  // # Round serving totals to two decimals
  const round = (n) => Math.round(n * 100) / 100;
  menu.push({
    parts,
    id,
    name,
    meal_type,
    diet,
    source,
    description: source + ' · Base serving · ' + ingredients.join(', '),
    allergens: JSON.stringify(allergens),
    calories: round(values.kcal),
    protein: round(values.protein),
    carbs: round(values.carbs),
    fat: round(values.fat),
  });
}

// # Diet labels and side portions
const veg = 'vegetarian',
  plant = 'vegan',
  meat = 'non-vegetarian';
const dairy = ['dairy'],
  wheat = ['dairy', 'gluten'];
const rice = [0.5, 'plate of rice'],
  roti = [2, 'chapati'];

// # Breakfast choices
add('in-dosa', 'Breakfast', 'Masala dosa', plant, [], [[146, 1, 'dosa']]);
add('in-rava', 'Breakfast', 'Rava dosa', veg, wheat, [[147, 2, 'dosa']]);
add('in-flakes', 'Breakfast', 'Rice flakes with milk', veg, dairy, [[52, 1, 'bowl']]);
add('in-toast', 'Breakfast', 'Paneer and pea toast', veg, wheat, [[42, 2, 'toasted triangle']]);
add('in-mushroom', 'Breakfast', 'Mushroom and cheese toast', veg, wheat, [[39, 2, 'triangle']]);
for (const [code, name] of [
  [98, 'Aloo'],
  [100, 'Gobi'],
  [101, 'Dal'],
  [105, 'Paneer'],
]) {
  add('in-paratha-' + code, 'Breakfast', name + ' paratha', veg, wheat, [[code, 2, 'paratha']]);
}

// # Lunch and dinner choices
add('in-lemon', 'Lunch', 'Lemon rice with peanuts', plant, ['peanuts'], [[124, 1, 'plate']]);
add('in-curd', 'Lunch', 'Curd rice', veg, ['dairy', 'gluten'], [[126, 1, 'plate']]);
add(
  'in-tamarind',
  'Lunch',
  'Tamarind rice',
  veg,
  ['tree nuts', 'peanuts', 'dairy', 'gluten'],
  [[127, 1, 'plate']],
);
add('in-chow', 'Lunch', 'Chicken chow mein', meat, ['soy', 'gluten', 'eggs'], [[135, 1, 'plate']]);
add(
  'in-pulses',
  'Lunch',
  'Mixed pulse salad with rice',
  plant,
  [],
  [
    [258, 2, 'bowl of pulse salad'],
    [113, ...rice],
  ],
);
for (const [code, title, diet] of [
  [160, 'Urad and rajma dal', veg],
  [191, 'Matar paneer', veg],
  [195, 'Paneer curry', veg],
  [215, 'Palak paneer', veg],
  [221, 'Shahi paneer', veg],
  [226, 'Kadhai paneer', veg],
  [240, 'Chicken curry', meat],
  [242, 'Butter chicken', meat],
]) {
  const unit = code === 242 ? 'large piece' : 'bowl';
  add('in-rice-' + code, 'Lunch', title + ' with rice', diet, dairy, [
    [code, 1, unit + ' of ' + title],
    [113, ...rice],
  ]);
  add('in-roti-' + code, 'Dinner', title + ' with chapati', diet, wheat, [
    [code, 1, unit + ' of ' + title],
    [96, ...roti],
  ]);
}
add(
  'in-salad',
  'Dinner',
  'Lemon rice and pulse salad',
  plant,
  ['peanuts'],
  [
    [124, 0.5, 'plate of lemon rice'],
    [258, 1, 'bowl of salad'],
  ],
);

// # Snack choices
for (const [code, name, unit] of [
  [16, 'Banana milkshake', 'tall glass'],
  [17, 'Mango milkshake', 'tall glass'],
  [18, 'Pineapple milkshake', 'tall glass'],
  [21, 'Sweet lassi', 'tall glass'],
  [265, 'Fruit salad with cream', 'bowl'],
]) {
  add('in-snack-' + code, 'Snack', name, veg, dairy, [[code, 1, unit]]);
}

// # USDA breakfast and snack combinations
const oats = [2346396, 60, 'rolled oats'],
  yogurt = [330137, 180, 'plain Greek yogurt'];
add(
  'us-mango',
  'Breakfast',
  'Mango yogurt oats',
  veg,
  ['dairy', 'gluten'],
  [oats, yogurt, [2710833, 100, 'mango']],
);
add(
  'us-banana',
  'Breakfast',
  'Banana and peanut oats',
  plant,
  ['peanuts', 'gluten'],
  [oats, [1105314, 100, 'banana'], [2262072, 20, 'peanut butter']],
);
add(
  'us-pear',
  'Breakfast',
  'Pear and walnut oats',
  plant,
  ['tree nuts', 'gluten'],
  [oats, [2710836, 120, 'pear'], [2346394, 20, 'walnuts']],
);
add('us-berry', 'Snack', 'Blueberry yogurt', veg, dairy, [yogurt, [2346411, 100, 'blueberries']]);
add(
  'us-mix',
  'Snack',
  'Grapes and almonds',
  plant,
  ['tree nuts'],
  [
    [2346412, 120, 'red grapes'],
    [2346393, 20, 'almonds'],
  ],
);
add(
  'us-fruit',
  'Snack',
  'Pineapple, mango and berries',
  plant,
  [],
  [
    [2346398, 120, 'pineapple'],
    [2710833, 120, 'mango'],
    [2346409, 100, 'strawberries'],
  ],
);
add(
  'us-rasp',
  'Snack',
  'Raspberries with cashews',
  plant,
  ['tree nuts'],
  [
    [2346410, 120, 'raspberries'],
    [2515374, 25, 'cashews'],
  ],
);
add(
  'us-butter',
  'Snack',
  'Pear and almond butter',
  plant,
  ['tree nuts'],
  [
    [2710836, 150, 'pear'],
    [2262074, 20, 'almond butter'],
  ],
);

module.exports = menu;
