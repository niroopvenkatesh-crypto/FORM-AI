// # Meal planner — generate the expanded recipe library
'use strict';

// Curated positions in the bundled INDB snapshot. Save stable IDs in the generated menu.
const db = require('../../data/indb.json'),
  ingredients = require('../../data/ingredients.json');
const { analyse } = require('../../backend/nutrition/allergens');
const old = require('../../backend/nutrition/base-menu');
// # Prepare the output list and track existing dish names
const out = [],
  names = new Set(old.map((m) => m.name.toLowerCase()));
// # Build a sequence of recipe indices
const range = (a, b) =>
  Array.from(
    {
      length: b - a + 1,
    },
    (_, i) => a + i,
  );

// # Recipe expansion — filter the food catalogue
function include(slot, indices, side = false) {
  for (const index of indices) {
    const row = db[index],
      labels = ingredients[row.id];
    if (!labels?.length || !row.name || !row.kcal || row.kcal < 35 || row.kcal > 550) continue;
    const check = row.protein * 4 + row.carbs * 4 + row.fat * 9;
    // # Reject inconsistent calorie or nutrient values
    if (
      Math.abs(check - row.kcal) > 0.24 * row.kcal ||
      [row.protein, row.carbs, row.fat].some((n) => !Number.isFinite(n) || n <= 0)
    )
      continue;
    const title = row.name.split('(')[0].split('/')[0].trim();
    if (!title || /saunth|mix powder|chutney|stock$|sauce$|infant|ready mix/i.test(title)) continue;
    const name = title + (side ? ' + rice' : '');
    if (names.has(name.toLowerCase())) continue;
    // # Look up rice when the dish needs a side
    const rice = side ? db.find((x) => x.id === 'ASC113') : null;
    const riceG = rice ? 145 : 0;
    const goal = {
      Breakfast: 365,
      Lunch: 535,
      Dinner: 490,
      Snack: 205,
    }[slot];
    const grams = Math.round(((goal - (rice ? (rice.kcal * riceG) / 100 : 0)) * 10) / row.kcal) * 10;
    if (grams < 40 || grams + riceG > 750 || (slot === 'Snack' && grams > 330)) continue;
    const parts = side ? [...labels, 'Rice'] : labels;
    const text = [title, ...parts].join(' ');
    const flags = analyse(parts).flags;
    const animal =
      /\b(keema|kheema|mince[d]?|meats?|mutton|chicken|beef|lamb|fish|tuna|prawns?|shrimp|crab|ham|pork|sausage|bacon|salami|turkey|lard|gelatine?|oyster|stock|broth|anchovies|worcestershire|duck|boti|chops|surmai|rohu|liver|pepperoni|kebab|shellfish)\b/i.test(
        text,
      );
    const uncertain =
      /\b(fat|honey|margarine|bakery|buns?|biscuits?|bread|curd|cheese|cream|milk|khoa|khoya|paneer|mayonnaise|egg|custard|butter|ghee|dahi|malai|paaner|noodles?|whey|chocolate|yogurt|yoghurt|powdered milk|pasta|milkmaid|cake|mawa|kheer|pav|milkshake|croissant|raita)\b/i.test(
        text,
      );
    const diet =
      animal || flags.includes('fish') || flags.includes('shellfish')
        ? 'non-vegetarian'
        : uncertain || flags.includes('dairy') || flags.includes('eggs')
          ? 'vegetarian'
          : 'vegan';
    // # Scale the nutrients and include the optional side
    const amount = (k) => +((row[k] * grams) / 100 + (rice ? (rice[k] * riceG) / 100 : 0)).toFixed(2);
    out.push({
      id: 'recipe-' + row.id,
      source: 'INDB',
      name,
      meal_type: slot,
      diet,
      parts,
      allergens: '[]',
      description: 'INDB · Base serving · ' + grams + ' g ' + title + (side ? ' + 145 g cooked rice' : ''),
      calories: amount('kcal'),
      protein: amount('protein'),
      carbs: amount('carbs'),
      fat: amount('fat'),
    });
    names.add(name.toLowerCase());
  }
}
include('Breakfast', [
  ...range(21, 28),
  30,
  32,
  34,
  35,
  38,
  39,
  41,
  42,
  44,
  45,
  46,
  47,
  48,
  50,
  52,
  ...range(56, 64),
  88,
  91,
  92,
  93,
  95,
  100,
  130,
  133,
  432,
  ...range(445, 460),
  480,
  481,
  501,
  502,
  503,
  504,
  505,
  506,
  689,
  690,
  691,
  692,
  693,
  694,
  699,
  760,
  769,
  775,
  776,
  777,
  778,
  790,
  801,
  810,
  811,
  812,
  813,
  851,
  852,
  853,
  854,
  879,
  880,
  881,
  883,
  884,
  885,
  886,
  889,
  894,
  923,
  926,
  961,
  963,
  966,
]);
include('Lunch', [
  ...range(103, 112),
  117,
  118,
  119,
  120,
  122,
  123,
  124,
  125,
  126,
  127,
  134,
  487,
  488,
  489,
  490,
  ...range(492, 500),
  507,
  508,
  509,
  510,
  511,
  512,
  513,
  514,
  580,
  774,
  887,
  891,
  922,
  964,
]);
// # Select dinner recipes for the expanded menu
include(
  'Dinner',
  [
    ...range(136, 185),
    ...range(187, 192),
    194,
    196,
    197,
    198,
    199,
    200,
    201,
    202,
    203,
    204,
    207,
    208,
    209,
    211,
    212,
    ...range(213, 229),
    230,
    231,
    232,
    233,
    478,
    479,
    ...range(515, 518),
    ...range(521, 579),
    ...range(581, 592),
    779,
    781,
    ...range(844, 850),
    855,
    856,
    857,
    858,
    859,
    860,
    861,
    890,
    917,
    918,
    919,
    920,
    921,
    930,
    931,
    999,
  ].filter(
    (i) =>
      ![
        145, 173, 177, 179, 194, 197, 203, 208, 219, 220, 221, 223, 224, 229, 525, 529, 530, 548, 552, 553,
        554, 575, 584,
      ].includes(i),
  ),
  true,
);
include('Snack', [
  53,
  54,
  55,
  69,
  71,
  72,
  73,
  74,
  75,
  76,
  77,
  78,
  79,
  80,
  81,
  82,
  83,
  84,
  96,
  97,
  98,
  99,
  101,
  234,
  235,
  236,
  ...range(237, 246),
  ...range(248, 258),
  ...range(326, 344),
  374,
  375,
  376,
  414,
  415,
  420,
  421,
  426,
  427,
  431,
  467,
  468,
  469,
  470,
  471,
  472,
  473,
  474,
  475,
  476,
  477,
  593,
  594,
  595,
  597,
  598,
  ...range(605, 614),
  641,
  ...range(663, 676),
  766,
  768,
  782,
  783,
  784,
  786,
  787,
  788,
  792,
  793,
  807,
  866,
  867,
  868,
  869,
  870,
  872,
  873,
  882,
  888,
  893,
  895,
  ...range(906, 916),
  927,
  928,
  960,
  962,
  967,
]);
require('fs').writeFileSync(
  require('node:path').resolve(__dirname, '../../data/expanded.json'),
  JSON.stringify(out),
);
// # Report catalogue size and vegan choices
console.log(
  out.length,
  out
    .filter((m) => m.diet === 'vegan')
    .map((m) => m.name)
    .join('|'),
);
