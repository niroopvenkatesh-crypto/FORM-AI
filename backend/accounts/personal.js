// # Profile and food log — account-specific records
'use strict';

// Health Canada DRI energy equations for adults 19+, in years, cm and kg.
const equations = {
  male: [
    [753.07, -10.83, 6.5, 14.1],
    [581.47, -10.83, 8.3, 14.94],
    [1004.82, -10.83, 6.52, 15.91],
    [-517.88, -10.83, 15.61, 19.11],
  ],
  female: [
    [584.9, -7.01, 5.72, 11.71],
    [575.77, -7.01, 6.6, 12.14],
    [710.25, -7.01, 6.54, 12.34],
    [511.83, -7.01, 9.07, 12.56],
  ],
};

// # Validation — report invalid input
function check(ok, message = 'Check your entries.') {
  if (!ok)
    throw Object.assign(Error(message), {
      status: 400,
    });
}

// # Fitness profile — validate answers and estimate maintenance
function profile(p) {
  const { age, height, weight, goal, sex, activity, sport } = p;
  check(
    Number.isInteger(age) &&
      age >= 19 &&
      age <= 110 &&
      Number.isFinite(height) &&
      height >= 100 &&
      height <= 250 &&
      Number.isFinite(weight) &&
      weight >= 30 &&
      weight <= 350,
  );
  check(
    ['lose', 'maintain', 'gain', 'recomp'].includes(goal) &&
      ['male', 'female', 'manual'].includes(sex) &&
      ((sex === 'manual' && activity === null) ||
        (Number.isInteger(activity) && activity >= 0 && activity <= 3)) &&
      typeof sport === 'string' &&
      sport.length <= 70,
  );
  const eq = equations[sex]?.[activity];
  const estimate = eq ? Math.round(eq[0] + age * eq[1] + height * eq[2] + weight * eq[3]) : null;
  return {
    age,
    height,
    weight,
    goal,
    sex,
    activity,
    sport,
    estimate,
  };
}

// # Database — create tables and apply migrations
const { migrate, rebuild, ensureCascade, profileColumns } = require('../migrations');

function setup(db) {
  migrate(db, () => {
    ensureCascade(db, 'fitness_profiles', profileColumns);
    ensureCascade(
      db,
      'ratings',
      `
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      meal TEXT,
      stars INTEGER,
      PRIMARY KEY(user_id,meal)`,
    );
    ensureCascade(
      db,
      'taste_trials',
      `
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      meal TEXT, prediction REAL, actual INTEGER, baseline REAL,
      PRIMARY KEY(user_id,meal)`,
    );
    // # Intake IDs must never be reassigned after a deletion in another tab.
    const foodColumns = `
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      day TEXT,
      name TEXT,
      kcal REAL,
      protein REAL,
      carbs REAL,
      fat REAL`;
    ensureCascade(db, 'food_log', foodColumns);
    // Older installations may already have the cascade constraint.
    const schema = db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='food_log'").get();
    if (!/\bAUTOINCREMENT\b/i.test(schema.sql)) rebuild(db, 'food_log', foodColumns);
    ensureCascade(
      db,
      'plan_days',
      `
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      day TEXT,
      settings TEXT,
      meals TEXT,
      PRIMARY KEY(user_id,day)`,
    );
    ensureCascade(
      db,
      'saved_weeks',
      `
      id INTEGER PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      day TEXT,
      created TEXT DEFAULT(datetime('now','localtime')),
      data TEXT`,
    );
    db.exec('CREATE INDEX IF NOT EXISTS intake_by_day ON food_log(user_id,day)');
  });
}

// Compare each first rating with a prediction made using only prior dishes.
function tasteCheck(db, user) {
  return db
    .prepare(
      `SELECT count(*) AS n,round(avg(abs(actual-prediction)),2) AS mae,
    round(avg(abs(actual-baseline)),2) AS baseline FROM taste_trials WHERE user_id=?`,
    )
    .get(user);
}
// # Meal ratings — retrieve this account’s feedback
function ratings(db, user) {
  // # Map meal IDs to this member’s ratings
  return Object.fromEntries(
    db
      .prepare('SELECT meal,stars FROM ratings WHERE user_id=?')
      .all(user)
      .map((x) => [x.meal, x.stars]),
  );
}

// # Use the same serving limits when restoring, editing and logging.
function validPortions(value) {
  return Number.isFinite(value) && value > 0 && value <= 6;
}

// # Meal planner — recalculate nutrition for saved portions
function scale(m, portions) {
  const result = {
    ...m,
    portions,
  };
  for (const key of ['calories', 'protein', 'carbs', 'fat'])
    result[key] = Math.round(m.original[key] * portions);
  return result;
}

// # Meal planner — keep edits and archive earlier weeks
function planDays(db, user, data, renew, sync) {
  const p = data.preferences,
    fields = [p.goal, p.diet, p.avoid, p.dailyCalories, p.targets];
  const legacy = JSON.stringify(fields);
  if (p.diet === 'non-vegetarian') fields.push('mixed-1');
  const key = JSON.stringify(fields);
  const read = db.prepare('SELECT * FROM plan_days WHERE user_id=? AND day=?');
  const put = db.prepare('INSERT OR REPLACE INTO plan_days VALUES(?,?,?,?)');
  data.locked = [];
  db.exec('BEGIN');
  try {
    const days = data.activity.dates;
    // # Read existing choices by calendar date
    const old = days.map((date) => read.get(user, date));
    if (renew && old.some(Boolean)) {
      // # Keep saved days for the archive
      const archive = old.flatMap((r) =>
        r
          ? [
              {
                date: r.day,
                meals: JSON.parse(r.meals),
              },
            ]
          : [],
      );
      db.prepare('INSERT INTO saved_weeks(user_id,day,data) VALUES(?,?,?)').run(
        user,
        days[0],
        JSON.stringify(archive),
      );
    }
    // # Process one day at a time
    days.forEach((date, d) => {
      const priorSettings = old[d]?.settings;
      const migrate = priorSettings === legacy && key !== legacy;
      const items = !renew && (priorSettings === key || migrate) ? JSON.parse(old[d].meals) : [];
      // # Reconcile saved edits with new choices
      const saved = data.week[d].map((meal, i) => {
        const prior = items[i];
        // # Check whether the previous dish still qualifies
        const candidate =
          prior && validPortions(prior.portions) && data.options[i].find((x) => x.id === prior.id);
        if (candidate && (!migrate || prior.locked) && (!sync || d !== 0 || prior.locked)) {
          data.week[d][i] = scale(candidate, prior.portions);
          if (prior.locked) data.locked.push(d * 4 + i);
          return prior;
        }
        return {
          id: meal.id,
          name: meal.name,
          portions: meal.portions,
          kcal: meal.calories,
          locked: false,
        };
      });
      const serialized = JSON.stringify(saved);
      if (priorSettings !== key || old[d]?.meals !== serialized) put.run(user, date, key, serialized);
    });
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  data.plan = data.week[0];
  // # Total calories after restoring edits
  data.totalCalories = data.plan.reduce((n, m) => n + m.calories, 0);
  // # Recalculate protein, carbohydrates and fat
  for (const k of ['protein', 'carbs', 'fat']) data.macros[k] = data.plan.reduce((n, m) => n + m[k], 0);
  return data;
}

// # Profile and food log — handle account requests
function personalRoute(db, u, path, method, b, url, getMenu) {
  // # Read one row with the member ID bound first
  const one = (sql, ...args) => db.prepare(sql).get(u, ...args);
  // # Apply a change for the signed-in member
  const run = (sql, ...args) => db.prepare(sql).run(u, ...args);
  // # Look up the full meal by ID
  const meal = (id) => getMenu().find((x) => x.id === id);
  const today = db.prepare("SELECT date('now','localtime') AS day").get().day;

  // # Fitness profile
  if (path === '/api/profile') {
    if (method === 'PUT')
      run('INSERT OR REPLACE INTO fitness_profiles VALUES (?,?)', JSON.stringify(profile(b)));
    return {
      profile: JSON.parse(one('SELECT data FROM fitness_profiles WHERE user_id=?')?.data || 'null'),
    };
  }

  // # Meal ratings
  if (path === '/api/rating' && method === 'PUT') {
    check(meal(b.id) && Number.isInteger(b.stars) && b.stars >= 0 && b.stars <= 5);
    const prior = ratings(db, u);
    const values = Object.values(prior);
    const guess =
      values.length >= 3 && !Object.hasOwn(prior, b.id) && b.stars
        ? require('../nutrition/recommend').predictStars(prior, b.id)
        : null;
    db.exec('BEGIN');
    try {
      if (b.stars) {
        run('INSERT OR REPLACE INTO ratings VALUES(?,?,?)', b.id, b.stars);
        if (guess !== null)
          run(
            'INSERT OR IGNORE INTO taste_trials VALUES(?,?,?,?,?)',
            b.id,
            guess,
            b.stars,
            values.reduce((a, b) => a + b, 0) / values.length,
          );
      } else {
        run('DELETE FROM ratings WHERE user_id=? AND meal=?', b.id);
        run('DELETE FROM taste_trials WHERE user_id=? AND meal=?', b.id);
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return {
      ratings: ratings(db, u),
    };
  }

  // # Meal planner — persist a swap or portion edit
  if (path === '/api/plan-edit' && method === 'PUT') {
    const row = one('SELECT * FROM plan_days WHERE user_id=? AND day=?', b.date);
    const m = meal(b.id);
    check(
      row &&
        m &&
        Number.isInteger(b.slot) &&
        b.slot >= 0 &&
        b.slot <= 3 &&
        ['Breakfast', 'Lunch', 'Dinner', 'Snack'][b.slot] === m.meal_type,
    );
    const [, diet, avoid] = JSON.parse(row.settings);
    // # Check a replacement against diet and exclusions
    const review = require('../nutrition/allergens').screen(m).review;
    const active = db.prepare('SELECT * FROM user_preferences WHERE user_id=?').get(u);
    const exclusions = [...avoid, ...JSON.parse(active?.avoid || '[]')];
    check(!exclusions.length || (review.listed && !review.flags.some((x) => exclusions.includes(x))));
    for (const choice of [diet, active?.diet])
      check(
        (choice !== 'vegan' || m.diet === 'vegan') &&
          (choice !== 'vegetarian' || m.diet !== 'non-vegetarian'),
      );
    check(validPortions(b.portions));
    const saved = JSON.parse(row.meals);
    saved[b.slot] = {
      id: m.id,
      name: m.name,
      portions: b.portions,
      kcal: Math.round(m.calories * b.portions),
      locked: true,
    };
    db.prepare('UPDATE plan_days SET meals=? WHERE user_id=? AND day=?').run(
      JSON.stringify(saved),
      u,
      b.date,
    );
    return {
      ok: true,
    };
  }

  // # Meal history
  if (path === '/api/archive') {
    const date = url.searchParams.get('daysBefore') ?? '9999-12-31';
    const before = Number(url.searchParams.get('weeksBefore') ?? Number.MAX_SAFE_INTEGER);
    check(
      /^\d{4}-\d\d-\d\d$/.test(date) && Number.isSafeInteger(before) && before >= 0,
      'Invalid archive page.',
    );
    const active = db
      .prepare('SELECT day,meals FROM plan_days WHERE user_id=? AND day<? ORDER BY day DESC LIMIT 15')
      .all(u, date);
    const archive = db
      .prepare('SELECT id,created,data FROM saved_weeks WHERE user_id=? AND id<? ORDER BY id DESC LIMIT 9')
      .all(u, before);
    const more = active.length > 14 || archive.length > 8;
    return {
      active: active.slice(0, 14).map((x) => ({ date: x.day, meals: JSON.parse(x.meals) })),
      archive: archive.slice(0, 8).map((x) => ({ created: x.created, days: JSON.parse(x.data) })),
      next: more
        ? new URLSearchParams({
            daysBefore: active[13]?.day || '0000-01-01',
            weeksBefore: archive[7]?.id || 0,
          }).toString()
        : null,
    };
  }

  // # Food log — add, remove or total recorded food
  if (path === '/api/intake') {
    const day = url.searchParams.get('day') || today;
    check(
      /^\d{4}-\d{2}-\d{2}$/.test(day) &&
        day <= today &&
        day >= '2000-01-01' &&
        Number.isFinite(Date.parse(day)) &&
        new Date(day).toISOString().slice(0, 10) === day,
      'Choose today or an earlier date.',
    );
    if (method === 'POST') {
      let { name, kcal, protein = null, carbs = null, fat = null } = b;
      if (b.portions !== undefined) check(validPortions(b.portions));
      if (b.meal) {
        const m = meal(b.meal);
        check(m && validPortions(b.portions));
        name = m.name + ' × ' + b.portions;
        // # Scale nutrients to the amount eaten
        [kcal, protein, carbs, fat] = [m.calories, m.protein, m.carbs, m.fat].map((n) =>
          Math.round(n * b.portions),
        );
      }
      // # Validate a custom food entry
      check(
        typeof name === 'string' &&
          name.trim() &&
          name.length <= 200 &&
          Number.isFinite(kcal) &&
          kcal > 0 &&
          kcal <= 20000 &&
          [protein, carbs, fat].every((n) => n === null || (Number.isFinite(n) && n >= 0 && n <= 2000)),
      );
      run(
        'INSERT INTO food_log(user_id,day,name,kcal,protein,carbs,fat) VALUES(?,?,?,?,?,?,?)',
        day,
        name.trim(),
        kcal,
        protein,
        carbs,
        fat,
      );
    }
    if (method === 'DELETE') {
      check(Number.isSafeInteger(b.id) && b.id > 0);
      const removed = run('DELETE FROM food_log WHERE user_id=? AND id=? AND day=?', b.id, day);
      if (!removed.changes) throw Object.assign(new Error('Food entry not found.'), { status: 404 });
    }
    // Today's goal changes immediately, even before a new menu is generated.
    // Earlier days retain the target saved with their plan.
    const historical = day < today && one('SELECT settings FROM plan_days WHERE user_id=? AND day=?', day);
    const target = historical
      ? JSON.parse(historical.settings)[3]
      : (one('SELECT daily_calories AS kcal FROM user_preferences WHERE user_id=?')?.kcal ?? 2000);
    return {
      day,
      today,
      target,
      entries: db
        .prepare(
          'SELECT id,name,kcal,protein,carbs,fat FROM food_log WHERE user_id=? AND day=? ORDER BY id DESC',
        )
        .all(u, day),
    };
  }
  check(false, 'Invalid route.');
}

module.exports = {
  setup,
  personalRoute,
  tasteCheck,
  profile,
  ratings,
  planDays,
  check,
};
