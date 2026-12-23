// # Meal planner — build a seven-day menu
'use strict';

const slots = [
  ['Breakfast', 0.25],
  ['Lunch', 0.35],
  ['Dinner', 0.3],
  ['Snack', 0.1],
];
const { workoutScore } = require('../workouts/activity');

// Cache only ingredient evidence. Never cache a member's ratings or exclusions.
const evidence = new Map();
function cachedScreen(meal, screen) {
  const key = JSON.stringify([meal.name, meal.parts, meal.description, meal.allergens, meal.diet]);
  if (!evidence.has(key)) {
    if (evidence.size >= 1200) evidence.delete(evidence.keys().next().value);
    const { review, allergens } = screen(meal);
    Object.freeze(review.flags);
    Object.freeze(review.matched);
    Object.freeze(review.check);
    evidence.set(key, { review: Object.freeze(review), allergens });
  }
  return { ...meal, ...evidence.get(key) };
}

// # Meal planner — validate the request and select meals
function makePlan(meals, prefs, previous = [], activity = null) {
  const { groups, screen } = require('./allergens');
  // # Reject unknown exclusion names
  if (!Array.isArray(prefs.avoid) || prefs.avoid.some((x) => !groups.includes(x)))
    return {
      error: 'Unknown exclusion. No plan generated.',
    };
  meals = meals.map((m) => cachedScreen(m, screen));

  // # Ingredient exclusions and eating style
  const avoid = new Set(prefs.avoid);
  // # Diet filter — apply exclusions before scoring meals or choosing swaps
  const allowed = (m) => {
    if (prefs.requireIngredients && avoid.size && !m.review.listed) return false;
    if (prefs.diet === 'vegan' && m.diet !== 'vegan') return false;
    if (prefs.diet === 'vegetarian' && !['vegetarian', 'vegan'].includes(m.diet)) return false;
    // # Block dishes matching any excluded ingredient
    return !JSON.parse(m.allergens).some((a) => avoid.has(a));
  };
  const favourites = new Set(prefs.favourites || []);
  meals = require('./recommend').rankMenu(meals.filter(allowed), favourites, prefs.ratings);

  // # Meal planner — score dishes by goal and daily targets
  const targets = Object.entries(prefs.targets || {});
  const options = [],
    plan = [],
    todayOptions = [];
  for (const [index, [type, share]] of slots.entries()) {
    // # Meal budget — reserve this slot’s share of the daily calorie target.
    const budget = share * prefs.dailyCalories;
    // # Adjust meal priorities for the selected goal
    const goalScore = (m) => {
      if (prefs.goal === 'lose') return -m.protein / m.calories;
      if (prefs.goal === 'gain') return -m.protein;
      return Math.abs(m.calories - budget);
    };
    // # Combine the meal goal with the requested macro targets
    const score = (m) => {
      // Compare each nutrient as a fraction of its goal so grams have equal influence.
      const macroGap = targets.reduce(
        (n, [key, g]) => n + Math.abs((m[key] * prefs.dailyCalories) / m.calories - g) / g,
        0,
      );
      const scale = {
        lose: 0.1,
        gain: 50,
        maintain: budget,
      }[prefs.goal];
      return (
        (prefs.ratings?.[m.id] === 1 ? 5 : 0) +
        goalScore(m) / scale -
        m.affinity +
        3 * macroGap -
        (favourites.has(m.id) ? 1.25 : 0)
      );
    };

    // # Portions — scale each recipe to its calorie budget
    const choices = meals
      .filter(
        (m) =>
          m.meal_type === type &&
          Number.isFinite(m.calories) &&
          m.calories > 0 &&
          Math.round((budget / m.calories) * 100) <= 600,
      )
      .sort((a, b) => score(a) - score(b) || a.id.localeCompare(b.id))
      .map((m) => {
        const portions = Math.round((budget / m.calories) * 100) / 100;
        const scaled = {
          ...m,
          portions,
          baseCalories: m.calories,
          original: {
            calories: m.calories,
            protein: m.protein,
            carbs: m.carbs,
            fat: m.fat,
          },
        };
        for (const key of ['calories', 'protein', 'carbs', 'fat']) {
          scaled[key] = Math.round(m[key] * portions);
        }
        return scaled;
      });
    if (!choices.length)
      return {
        error:
          'No matching ' +
          type.toLowerCase() +
          ' within six servings. Adjust your target or choose another dish.',
      };
    options.push(choices);
    // # Include recent activity in today’s ranking
    const activeScore = (m) =>
      score({
        ...m.original,
        id: m.id,
        affinity: m.affinity,
      }) - workoutScore(m.original, activity);
    // # Sort a copy so future days keep their own ranking
    const today = choices.slice().sort((a, b) => activeScore(a) - activeScore(b));
    todayOptions.push(today);
    // # Locate the previous selection before rotation
    const old = today.findIndex((m) => m.id === previous[index]);
    plan.push(today[(old + 1) % choices.length]);
  }
  // For custom targets compare whole days, allowing one meal to offset another.
  // Preserve variety by exhausting eligible options before repeating a slot.

  // # Weekly rotation — reduce repeat meals
  const week = [],
    seen = options.map(() => new Set());
  for (let day = 0; day < 7; day++) {
    // # Build a candidate list for each meal slot
    const pools = (day === 0 ? todayOptions : options).map((choices, i) => {
      if (seen[i].size === choices.length) seen[i].clear();
      const last = day ? week[day - 1][i].id : previous[i];
      // # Prefer dishes that have not appeared this week
      const available = choices.filter((m) => !seen[i].has(m.id) && (choices.length === 1 || m.id !== last));
      // # Avoid repeating the previous plan when possible
      if (day === 0 && choices.length > 1 && choices.some((m) => m.id === last)) seen[i].add(last);
      return available.length ? available : choices;
    });

    // # Mixed meals — rotate non-vegetarian mains with vegetarian options
    if (prefs.diet === 'non-vegetarian') {
      // Always filter allergens first. Reserve one main for non-veg and
      // keep the other slots plant-based or vegetarian wherever possible.
      const all = day === 0 ? todayOptions : options;
      // # Identify non-vegetarian candidates
      const meat = (m) => m.diet === 'non-vegetarian';
      const order = day % 2 ? [2, 1, 0, 3] : [1, 2, 0, 3];
      // # Choose a main meal that supports the mixed diet
      const main = order.find((i) => pools[i].some(meat)) ?? order.find((i) => all[i].some(meat));
      for (let i = 0; i < pools.length; i++) {
        // # Check whether a dish fits the selected slot
        const matches = (m) => meat(m) === (i === main);
        const eligible = all[i].filter(matches);
        if (!eligible.length) continue;
        const last = day ? week[day - 1][i].id : previous[i];
        // # Regenerate today by advancing within the eligible diet group.
        // Always starting at the first non-previous dish alternates just two IDs.
        if (day === 0) {
          const prior = eligible.findIndex((m) => m.id === last);
          pools[i] = prior < 0 ? eligible : [eligible[(prior + 1) % eligible.length]];
          continue;
        }
        // # Prefer unused dishes of the desired type
        const fresh = eligible.filter((m) => m.id !== last && !seen[i].has(m.id));
        // # Allow earlier dishes while avoiding consecutive repeats
        const rotated = eligible.filter((m) => m.id !== last);
        if (fresh.length) pools[i] = fresh;
        else if (rotated.length) {
          for (const m of eligible) seen[i].delete(m.id);
          pools[i] = rotated;
        } else pools[i] = eligible;
      }
    }
    let best;
    if (!targets.length) {
      // # Choose the initial combination before refinement
      best = day === 0 && prefs.diet !== 'non-vegetarian' ? plan.slice() : pools.map((pool) => pool[0]);
    } else {
      // Bound the joint search to 16^4 combinations for large menus.
      // Keep all eligible alternatives available for manual swaps.
      for (let i = 0; i < pools.length; i++) pools[i] = pools[i].slice(0, 16);
      let minimum = Infinity;
      const candidate = [];

      // # Meal planner — compare candidate combinations
      function compare(slot, penalty) {
        if (slot === pools.length) {
          for (const [key, target] of targets) {
            // # Total one nutrient across the proposed day
            const actual = candidate.reduce((n, m) => n + m[key], 0);
            penalty += Math.abs(actual - target) / target;
          }
          if (penalty < minimum) {
            minimum = penalty;
            best = candidate.slice();
          }
          return;
        }
        for (let rank = 0; rank < pools[slot].length; rank++) {
          const meal = pools[slot][rank];
          candidate[slot] = meal;
          compare(
            slot + 1,
            penalty +
              0.002 * rank -
              0.012 * meal.affinity -
              (day === 0 ? 0.025 * workoutScore(meal.original, activity) : 0) -
              (favourites.has(meal.id) ? 0.4 : 0),
          );
        }
      }
      compare(0, 0);
    }
    // # Remember which dishes have been used in each slot
    best.forEach((m, i) => seen[i].add(m.id));
    week.push(best);
  }
  plan.splice(0, plan.length, ...week[0]);
  // # Sum the selected day’s calories or macros
  const sum = (key) => plan.reduce((n, m) => n + m[key], 0);
  return {
    preferences: prefs,
    activity,
    todayOptions,
    options,
    plan,
    week,
    totalCalories: sum('calories'),
    macros: {
      protein: sum('protein'),
      carbs: sum('carbs'),
      fat: sum('fat'),
    },
  };
}

// # Meal API — send each swap list once. Today only changes the order.
// Saved week entries retain their own portions, including manual edits.
function compactPlan(data) {
  const { todayOptions, options, ...rest } = data;
  const todayOrder = todayOptions.map((slot, i) => {
    const positions = new Map(options[i].map((meal, index) => [meal.id, index]));
    return slot.map((meal) => positions.get(meal.id));
  });
  // The browser needs the screening evidence but not raw training inputs.
  const choices = options.map((slot) => slot.map(({ parts, taste, affinity, ...meal }) => meal));
  return { ...rest, options: choices, todayOrder };
}

module.exports = {
  compactPlan,
  makePlan,
};
