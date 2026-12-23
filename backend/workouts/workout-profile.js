// # Workout planner — profile and sport preferences
'use strict';

// These are preferences for ranking compatible strength movements, not sport programs.
const sports = [
  [
    /\b(running|runner|run|jogging|sprint(?:ing)?|athletics|marathon|track|cycling|cyclist|biking|football|soccer|hockey|kabaddi)\b/i,
    'Legs and hips',
    ['glutes', 'quadriceps', 'hamstrings', 'calves'],
  ],
  [
    /\b(badminton|tennis|squash|pickleball|cricket|table tennis|boxing|martial arts)\b/i,
    'Core and shoulders',
    ['abdominals', 'shoulders', 'forearms', 'glutes'],
  ],
  [
    /\b(swim(?:ming)?|swimmer|rowing|climbing)\b/i,
    'Back and shoulders',
    ['lats', 'middle back', 'shoulders', 'abdominals'],
  ],
  [
    /\b(basketball|volleyball|netball)\b/i,
    'Legs and shoulders',
    ['quadriceps', 'calves', 'glutes', 'shoulders'],
  ],
  [/\b(yoga|dance|dancing|pilates|gymnastics)\b/i, 'Core and hips', ['abdominals', 'glutes', 'lower back']],
  [
    /\b(powerlifting|weightlifting|bodybuilding)\b/i,
    'Major muscle groups',
    ['quadriceps', 'chest', 'middle back', 'glutes'],
  ],
];
const goals = {
  gain: 'Muscle gain',
  lose: 'Fat loss',
  maintain: 'Maintenance',
  recomp: 'Body recomposition',
};

// # Workout preferences — match a sport to muscle groups
function focus(profile) {
  if (!profile) return null;
  // # Match sport keywords to a training focus
  const match = sports.find(([re]) => re.test(profile.sport));
  return {
    goal: goals[profile.goal],
    sport: profile.sport,
    emphasis: match?.[1],
    muscles: match?.[2] || [],
  };
}

// # Workout ranking — score movement and goal fit
function preference(e, profile, focus) {
  if (!profile)
    return {
      bonus: 0,
    };
  const reasons = [];
  let bonus = 0;
  if (focus.muscles.includes(e.muscle)) {
    bonus += 2.5;
    reasons.push('Sport focus · ' + e.muscle);
  }
  const compound = e.secondary.length > 0;
  // # Identify equipment suitable for incremental loads
  const repeatable = e.gear.some((g) =>
    ['barbell', 'dumbbell', 'machine', 'cable', 'kettlebells'].includes(g),
  );
  const priorities = {
    gain: [
      repeatable ? 2.2 : compound ? 1.2 : 0,
      repeatable ? 'Adjustable resistance' : 'Multi-muscle movement',
    ],
    lose: [compound && !e.gear.length ? 1.6 : compound ? 1 : 0, 'Multi-muscle movement'],
    recomp: [compound ? (repeatable ? 2 : 1.5) : 0, 'Compound strength work'],
    maintain: [!e.gear.length && e.level === 'beginner' ? 0.8 : 0, 'Bodyweight basics'],
  };
  const [points, label] = priorities[profile.goal];
  if (points) {
    bonus += points;
    reasons.push(label);
  }
  return {
    bonus,
    reason: reasons.join(' · '),
  };
}
// Bounded similarity for one person's history. No comparison with population norms.
// Missing measurements have neutral weight, so pre-upgrade sets remain usable.

// # Personalisation — weight comparable measurements
function similarity(a, b) {
  if (!a || !b) return 1;
  const fields = ['age', 'height', 'weight'];
  // # Use neutral weighting when measurements are missing
  if (fields.some((k) => !(a[k] > 0 && b[k] > 0))) return 1;
  // # Compare relative differences in body measurements
  const delta = Math.hypot(...fields.map((k) => Math.log(a[k] / b[k])));
  return 1 / (1 + Math.min(1, delta));
}

module.exports = {
  focus,
  preference,
  similarity,
};
