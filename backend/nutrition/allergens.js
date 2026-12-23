// # Ingredient exclusions — screen food names and ingredients
'use strict';

const ingredients = require('../../data/ingredients.json');
// # Load alternative names for each exclusion
const synonyms = Object.entries(require('../../data/aliases.json')).map(([key, terms]) => [
  key,
  new RegExp('\\b(?:' + terms.filter((t) => /^[a-z ]+$/.test(t)).join('|') + ')\\b', 'i'),
]);

// # Ingredient exclusions — direct matches
const rules = {
  dairy:
    /\b(milk|milks|casein(?:ate)?|whey|paneer|panir|paaner|chhena|chenna|milkmaid|butterfat|ricotta|kefir|khoa|makkhan|ghee|butter|buttermilk|curds?|dahi|cheese|cream|yogh?urt|khoya|khoa|mawa|malai|lassi|milkshake|lactose|mozzarella|cheddar|parmesan|kefir)\b/i,
  eggs: /\b(eggs?|yolks?|omelette|omelet|anda|mayonnaise)\b/i,
  fish: /\b(fish|salmon|cod|tuna|sardines?|mackerel|anchov(?:y|ies)|tilapia|rohu|pomfret|trout|haddock)\b/i,
  gluten: /\b(rye|barley|malt|malted)\b/i,
  peanuts:
    /\b(pea[ -]?nuts?|ground[ -]?nuts?|moongphalee|moungphali|singdana|shengdana|kadalekai|mungfali|moongfali|moongphali|arachis)\b/i,
  sesame: /\b(sesame|tahina|tahini|til|till seeds?|gingelly|gingerlly|benne)\b/i,
  soy: /\b(shoyu|tamari|natto|kinako|yuba|nutrinuggets?|soy(?:a)?(?:[ -]?beans?)?|tofu|tempeh|miso|edamame)\b/i,
  'tree nuts':
    /\b(almonds?|cashew(?:nuts?|s)?|badam|kaju|walnuts?|pecans?|hazelnuts?|pista(?:chio(?:nuts?|s)?)?|macadamias?|brazil nuts?|pine nuts?)\b/i,
  shellfish:
    /\b(prawns?|shrimp|crabs?|lobsters?|crayfish|clams?|oysters?|squid|mussels?|scallops?|octopus)\b/i,
  wheat:
    /\b(wheat|wheatflour|kamut|farina|dalia|daliya|seitan|bulgur|atta|aata|maida|semolina|suji|sooji|rawa|rava|bulgur|spelt|durum|couscous)\b/i,
  oats: /\b(oats?|oatmeal)\b/i,
  mustard: /\b(mustard|sarson|rai)\b/i,
  sulphites: /\b(sulphites?|sulfites?|metabisul(?:f|ph)ite|e[ -]?22[0-8])\b/i,
  lupin: /\b(lupins?|lupines?)\b/i,
  celery: /\b(celery|celeriac)\b/i,
};
const groups = Object.keys(rules);

// # Ingredient exclusions — possible sources
const possible = [
  [/\b(mylk|milk substitute|non dairy creamer|non dairy topping)\b/i, ['dairy']],
  [/\b(satay|satay sauce|chikki|nut butter)\b/i, ['peanuts', 'tree nuts']],
  [/\b(tandoori marinade|raita|kadhi|shrikhand|rabri|rasmalai|milk solids)\b/i, ['dairy']],
  [/\b(nougat|mixed nut butter|praline)\b/i, ['peanuts', 'tree nuts']],
  [/\b(teriyaki|hoisin)\b/i, ['soy', 'wheat', 'gluten']],
  [/\b(shoyu|soy sauce|soya sauce|tamari)\b/i, ['wheat', 'gluten']],
  [
    /\b(pav|naan|macaroni|vermicelli|spaghetti|semia|seviyan|maida|lasagne|rusk|flour tortilla|buns?|pasta|pizza|croutons?|penne|macroni)\b/i,
    ['wheat', 'gluten'],
  ],
  [/\b(biscuit|custard|ice cream|cake|mayo|egg noodles|mayonnaise)\b/i, ['eggs', 'dairy']],
  [/\b(granola|praline|mixed nuts?|nut paste|thandai|pesto|marzipan)\b/i, ['tree nuts', 'peanuts']],
  [/\b(dried fruit|raisins?|sultanas?|vinegar|wine)\b/i, ['sulphites']],
  [/\b(stock|bouillon|broth)\b/i, ['celery']],
  [/\b(worcestershire|fish sauce)\b/i, ['fish']],
  [/\b(margarine|chocolate)\b/i, ['dairy', 'soy']],
  [/\b(curry powder|pickle|masala paste)\b/i, ['mustard']],
  [/\b(flour|refined flour)\b/i, ['wheat', 'gluten']],
  [
    /\b(bread|breadcrumbs?|pita|wraps?|toast|noodles?|pasta|asafoetida|hing|soy(?:a)? sauce|chapati|roti|paratha|naan|tortillas?)\b/i,
    ['wheat', 'gluten'],
  ],
  [/\b(bread|breadcrumbs?|pita|wraps?|toast)\b/i, ['sesame', 'soy', 'dairy', 'eggs'], ['dairy', 'eggs']],
  [/\b(hummus)\b/i, ['sesame']],
  [/\bdressing\b/i, ['mustard', 'eggs'], ['eggs']],
  [/\bmayonnaise\b/i, ['mustard', 'eggs']],
  [/\b(noodles?)\b/i, ['eggs']],
  [/\b(chilli sauce|chili sauce)\b/i, ['soy', 'wheat', 'gluten']],
  [/^fat(?:\/oil)?$/i, ['dairy']],
  [/\b(nuts|mixed nuts)\b/i, ['tree nuts', 'peanuts']],
];

// Normalize only known compounds. Substring matches would flag eggplant and nutmeg.
const screeningRules = [...Object.entries(rules), ...synonyms];
function normalizeIngredient(raw) {
  return raw
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[_\u2010-\u2015\u2212-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(
      /\b(almond|oat|soy|soya|cashew|rice|coconut|hemp|pea|peanut|sesame|sunflower|whole|skimmed|skim|cow|goat)milkpowder\b/gi,
      '$1 milk powder',
    )
    .replace(
      /\b(almond|oat|soy|soya|cashew|rice|coconut|hemp|pea|peanut|sesame|sunflower)(milk|butter|cream|yogurt)\b/gi,
      '$1 $2',
    )
    .replace(/\b(whole|skimmed|skim|powdered|dried|condensed|evaporated|cow|goat)milk\b/gi, '$1 milk')
    .replace(
      /\b(milk|butter|buttermilk|whey|soy|soya|egg|peanut|almond|cashew|sesame|wheat|oat|groundnut|shrimp|fish|mustard)(powder|protein|oil|flour|sauce|paste|seeds?|white|yolk|solids?|isolate|beans?)\b/gi,
      '$1 $2',
    );
}

// # Ingredient exclusions — check ingredients and possible sources
function analyse(parts, manual = [], vegan = false) {
  const matched = {},
    check = {};
  // # Record evidence for an ingredient match
  const record = (bag, key, text) => {
    if (!Object.hasOwn(bag, key)) bag[key] = text;
  };
  for (const raw of parts) {
    const text = normalizeIngredient(raw);
    if (/\bgluten\b/i.test(text) && !/gluten[ -]free/i.test(text)) record(matched, 'gluten', text);
    // Match plant products separately from dairy, including compound phrases.
    const milkText = text.replace(
      /\b(?:coconut|almond|oat|soy(?:a)?|cashew|rice|hemp|pea|peanut|nut|cocoa|sunflower|sesame|seed)(?:[ -]+(?:milk|butter|yogurt|cream))\b/gi,
      '',
    );
    for (const [key, pattern] of screeningRules) {
      if (pattern.test(key === 'dairy' ? milkText : text)) record(matched, key, text);
    }
    for (const [pattern, keys, veganExceptions] of possible) {
      if (
        pattern.source.includes('refined flour') &&
        !/^(plain |refined |white |all.purpose )?flour$/i.test(text)
      )
        continue;
      if (
        keys.includes('peanuts') &&
        /almonds?|cashews?|pistachio|walnuts?|pecans?|hazelnuts?|peanuts?|macadamia/i.test(text)
      )
        continue;
      if (!pattern.test(text)) continue;
      for (const key of keys) {
        // Generic dressing and bread recipes can contain egg or dairy. For a
        // vegan recipe retain explicit evidence, tags and other possible sources.
        if (vegan && veganExceptions?.includes(key)) continue;
        record(check, key, text);
      }
    }
  }
  if (matched.wheat) record(check, 'gluten', matched.wheat);
  if (matched.oats) record(check, 'gluten', matched.oats + ' · oat source unverified');
  for (const key of manual) if (groups.includes(key)) record(check, key, 'recipe tag');
  for (const key of Object.keys(matched)) delete check[key];
  return {
    matched,
    check,
    flags: [...Object.keys(matched), ...Object.keys(check)],
  };
}

// # Check the title as a second source when ingredient spellings vary.
// Only use explicit matches from titles. Keep recipe warnings and tags intact.
function reviewRecipe(name, parts, manual = [], vegan = false) {
  const review = analyse(parts, manual, vegan);
  if (!name) return review;
  const title = name.replace(/\bmayonnaise without eggs?\b/gi, '').replace(/\bwithout eggs?\b/gi, '');
  const titleReview = analyse([title], [], vegan);
  const direct = titleReview.matched;
  if (direct.soy && /\b(shoyu|soy sauce|soya sauce|tamari)\b/i.test(normalizeIngredient(title))) {
    for (const key of ['wheat', 'gluten']) {
      if (!review.flags.includes(key)) {
        review.check[key] = title;
        review.flags.push(key);
      }
    }
  }
  for (const [key, text] of Object.entries(direct)) {
    review.matched[key] ??= text;
    delete review.check[key];
    if (!review.flags.includes(key)) review.flags.push(key);
    if (key === 'wheat' && !review.flags.includes('gluten')) {
      review.check.gluten = text;
      review.flags.push('gluten');
    }
  }
  // Preserve warnings when the title is the only mention of a mixed sauce.
  for (const [key, evidence] of Object.entries(titleReview.check)) {
    if (!review.flags.includes(key) && !(key === 'eggs' && /without egg|eggless/i.test(name))) {
      review.check[key] = evidence;
      review.flags.push(key);
    }
  }
  return review;
}

// # Ingredient exclusions — review one dish
function screen(meal) {
  const parts =
    Array.isArray(meal.parts) && meal.parts.length
      ? meal.parts.filter((x) => typeof x === 'string')
      : [meal.description || ''];
  const review = reviewRecipe(meal.name, parts, JSON.parse(meal.allergens), meal.diet === 'vegan');
  review.listed = Boolean(
    Array.isArray(meal.parts) &&
    meal.parts.length &&
    meal.parts.every(
      (x) =>
        typeof x === 'string' && x.trim() && !/^(?:unknown|unspecified|n\/a|not listed)$/i.test(x.trim()),
    ),
  );
  return {
    ...meal,
    review,
    allergens: JSON.stringify(review.flags),
  };
}

// # Data library — attach ingredient checks to food records
function library() {
  // # Attach screening results to Indian recipes
  const indb = require('../../data/indb.json').map((r) => ({
    ...r,
    review: reviewRecipe(r.name, ingredients[r.id] || []),
  }));
  // # Attach screening results to USDA foods
  const usda = require('../../data/usda.json').map((r) => ({
    ...r,
    review: { ...analyse([r.name]), listed: false },
  }));
  return {
    indb,
    usda,
  };
}

module.exports = {
  groups,
  ingredients,
  analyse,
  screen,
  library,
};
