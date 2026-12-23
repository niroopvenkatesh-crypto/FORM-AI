// # Workout planner — exercise ranking, recovery and logging
'use strict';

const schedule = require('./schedule');
const { focus, preference, similarity } = require('./workout-profile');
const { check } = require('../accounts/personal');
const { buildModel } = require('../models/model');
const levels = ['beginner', 'intermediate', 'expert'];
const more = require('./movement-options');

// # Equipment — available gear and extra requirements
const equipment = [
  'dumbbell',
  'barbell',
  'bands',
  'machine',
  'cable',
  'kettlebells',
  'bench',
  'pull-up bar',
  'exercise ball',
  'medicine ball',
  'e-z curl bar',
  'rack',
];
for (const key of more.gear) if (!equipment.includes(key)) equipment.push(key);

// # Exercise catalogue — keep movements suitable for rep logging
const exercises = require('../../data/exercises.json')
  .filter(
    (e) =>
      e.category === 'strength' &&
      !/neck|plank|isometric|hold|wind sprint|partner|assisted by|manual|bridge walk|handstand|static|crawl|carry|timed|behind the neck|guillotine|one.arm chin/i.test(
        e.name,
      ) &&
      (e.equipment === 'body only' || equipment.includes(e.equipment)),
  )
  .map((e) => {
    const gear = new Set(e.equipment === 'body only' ? [] : [e.equipment]);
    const text = e.name + ' ' + e.instructions.slice(0, 2).join(' ');
    if (/bench|preacher|incline|decline|feet elevated|chair|step.up/i.test(text)) gear.add('bench');
    if (/pull.?up|chin.?up|hanging|horizontal bar/i.test(text)) gear.add('pull-up bar');
    if (/machine|dip station|parallel bars|smith |lat pulldown/i.test(text)) gear.add('machine');
    if (/stability ball|swiss ball|exercise ball/i.test(text)) gear.add('exercise ball');
    if (/barbell/i.test(text)) gear.add('barbell');
    if (/dumbbell/i.test(text)) gear.add('dumbbell');
    if (/rack/i.test(text)) gear.add('rack');
    if (/cable|pulley/i.test(text)) gear.add('cable');
    if (/dips - triceps version/i.test(e.name)) gear.add('machine');
    if (/partner|spotter|towel|foam roller|v-bar|ab wheel|suspension|ez.bar/i.test(text) && !gear.size)
      gear.add('other');
    return {
      id: e.id,
      name: e.name,
      level: e.level,
      gear: [...gear],
      muscle: e.primaryMuscles[0],
      secondary: e.secondaryMuscles,
      steps: e.instructions,
    };
  })
  .filter((e) => !e.gear.includes('other'));
exercises.push(...more.strength);
// # Index strength exercises by ID
const catalog = new Map(exercises.map((e) => [e.id, e]));
// # Combine strength and timed choices for the form
const choices = [
  ...exercises.map((e) => ({
    ...e,
    kind: 'Strength',
  })),
  ...schedule.activityList,
]
  .map(({ id, kind, name, level, gear }) => ({
    id,
    kind,
    name,
    level,
    gear,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));
const original = {
  pushups: 'chest',
  lunges: 'quadriceps',
  squats: 'quadriceps',
  plank: 'abdominals',
  'jumping-jacks': 'calves',
};
const core = [
  'Pushups',
  'Bodyweight Squat',
  'Dead Bug',
  'Glute Kickback',
  'Hammer Curls',
  'Dumbbell Squat',
  'Bent Over Two-Dumbbell Row',
];
const hours = 3600000;

// # Fitness profile — load saved answers
function getProfile(db, id) {
  return JSON.parse(db.prepare('SELECT data FROM fitness_profiles WHERE user_id=?').get(id)?.data || 'null');
}

// # Database — create tables and apply migrations
const { migrate, ensureCascade, profileColumns } = require('../migrations');
const { upgradeLogs, recordTraining } = require('./logs');

function setup(db) {
  migrate(db, () => {
    ensureCascade(db, 'fitness_profiles', profileColumns);
    ensureCascade(
      db,
      'training_preferences',
      `
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      data TEXT`,
    );
    upgradeLogs(db);
    ensureCascade(
      db,
      'recovery_checks',
      `
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      day INTEGER, observed TEXT, reported TEXT, PRIMARY KEY(user_id,day)`,
    );
    ensureCascade(
      db,
      'training_sessions',
      `
      log_id INTEGER PRIMARY KEY REFERENCES workout_logs(id) ON DELETE CASCADE,
      exercise TEXT,
      feedback TEXT,
      sets TEXT,
      fatigue TEXT,
      measurements TEXT`,
      'workout_logs',
      'log_id',
    );
    ensureCascade(db, 'private_history', profileColumns);
    ensureCascade(
      db,
      'rep_checks',
      `
      log_id INTEGER PRIMARY KEY REFERENCES workout_logs(id) ON DELETE CASCADE,
      attempted INTEGER, scored INTEGER, hits INTEGER, absolute_error REAL`,
      'workout_logs',
      'log_id',
    );
    ensureCascade(
      db,
      'skipped_lifts',
      `
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      exercise TEXT,
      day INTEGER,
      PRIMARY KEY(user_id,exercise,day)`,
    );
    // Older versions with an existing cascade may still lack profile snapshots.
    if (
      !db
        .prepare('PRAGMA table_info(training_sessions)')
        .all()
        .some((c) => c.name === 'measurements')
    ) {
      db.exec('ALTER TABLE training_sessions ADD COLUMN measurements TEXT');
    }
  });
}

// # Workout planner — validate settings and preferences
function settings(p, old) {
  // # Check location, experience, fatigue and equipment
  check(
    p &&
      ['home', 'gym'].includes(p.place) &&
      levels.includes(p.level) &&
      ['fresh', 'moderate', 'high'].includes(p.fatigue) &&
      Array.isArray(p.gear) &&
      p.gear.every((g) => equipment.includes(g)),
    'Choose a location, experience level and fatigue.',
  );
  const days = p.days ?? 4,
    minutes = p.minutes ?? 30;
  check(
    [2, 3, 4, 5, 6].includes(days) && [15, 20, 30, 45, 60].includes(minutes),
    'Choose session length and training days.',
  );
  const today = schedule.day(Date.now());
  const preferred = {};
  for (const kind of ['Strength', 'Cardio', 'Mobility', 'Flexibility']) {
    const id = p.preferred?.[kind];
    if (!id) continue;
    // # Verify that the chosen exercise belongs to this category
    const entry = choices.find((e) => e.kind === kind && e.id === id);
    check(entry && compatible(entry, p), 'Choose an exercise that matches your experience and equipment.');
    preferred[kind] = id;
  }
  return {
    preferred,
    days,
    minutes,
    anchor: old?.days === days ? (old.anchor ?? today) : today,
    checkDay: today,
    place: p.place,
    level: p.level,
    fatigue: p.fatigue,
    gear: [...new Set(p.gear)],
  };
}

// # Workout history — load completed sessions
function history(db, id) {
  // # Load previous sessions with their sets and feedback
  return db
    .prepare(
      `SELECT l.id,l.name,l.duration,l.category,l.workout_id AS legacy,l.completed_at AS utc,datetime(l.completed_at,'localtime') AS time,s.exercise,s.feedback,s.sets,s.fatigue,s.measurements
 FROM workout_history l LEFT JOIN training_sessions s ON s.log_id=l.id
 WHERE l.user_id=? ORDER BY l.completed_at DESC,l.id DESC`,
    )
    .all(id)
    .map((x) => ({
      ...x,
      measurements: JSON.parse(x.measurements || 'null'),
      ms: Date.parse(x.utc.replace(' ', 'T') + 'Z'),
      sets: JSON.parse(x.sets || '[]'),
      muscle: catalog.get(x.exercise)?.muscle || original[x.legacy],
    }));
}

// # Rep predictor — build a model from this member’s sets
// Per-connection snapshots. Both local and other-connection writes invalidate them.
const snapshots = new WeakMap();
function personalModel(db, id) {
  const version =
    db.prepare('SELECT total_changes() AS n').get().n +
    '/' +
    db.prepare('PRAGMA data_version').get().data_version;
  let cache = snapshots.get(db);
  if (!cache || cache.version !== version) {
    cache = { version, users: new Map() };
    snapshots.set(db, cache);
  }
  if (cache.users.has(id)) return cache.users.get(id);
  // # Turn each personal set into a rep training example
  const rows = history(db, id).flatMap((r) =>
    r.sets.map((s) => ({
      exercise_title: r.name + ' · personal',
      day: schedule.day(r.ms),
      measurements: r.measurements,
      weight_kg: s.kg,
      reps: s.reps,
      rpe: s.rpe,
    })),
  );
  const imported = require('../models/private-history').read(db, id);
  rows.push(...imported);
  const model = buildModel(rows, getProfile(db, id), { rolling: true });
  model.imported = imported.length;
  model.checks = db
    .prepare(
      `SELECT coalesce(sum(attempted),0) AS total,
    coalesce(sum(scored),0) AS scored, coalesce(sum(hits),0) AS hits,
    round(sum(absolute_error)/nullif(sum(scored),0),2) AS mae
    FROM rep_checks JOIN workout_logs ON log_id=workout_logs.id WHERE user_id=?`,
    )
    .get(id);
  const counts = new Map();
  for (const r of rows) counts.set(r.exercise_title, (counts.get(r.exercise_title) || 0) + 1);
  model.pending = [...counts]
    .filter(([, n]) => n < 3)
    .map(([name, n]) => ({ name: name.replace(/ · personal$/, ''), needed: 3 - n }));
  if (cache.users.size >= 32) cache.users.delete(cache.users.keys().next().value);
  cache.users.set(id, model);
  return model;
}

// # Equipment and experience checks
function compatible(e, p) {
  return more.compatible(e, p);
}

// # Strength progression — compare recent sets
function progression(records, ready) {
  if (!ready) return 'Recover first. No increase suggested.';
  if (!records.length) return 'Start with a comfortable effort and record a baseline.';
  const latest = records[0],
    prev = records[1],
    last = latest.sets[0];
  if (latest.feedback === 'hard') return 'Reduce the load or reps next time. Stop if movement hurts.';
  // # Check spacing and performance before progressing
  if (
    prev &&
    latest.ms - prev.ms >= 48 * hours &&
    [latest, prev].every(
      (r) =>
        r.feedback === 'easy' &&
        r.fatigue === 'fresh' &&
        r.sets.every((s) => s.rpe <= 7 && s.kg === last.kg && s.reps === last.reps),
    ) &&
    latest.sets.length === prev.sets.length
  ) {
    if (last.reps >= 12 && last.kg > 0)
      return 'Two easy sessions. If form stays controlled, try the smallest available weight increase and keep reps steady.';
    if (last.reps < 15)
      return (
        'Two easy sessions. Try ' +
        (last.reps + 1) +
        ' reps on the first set at the same load if form stays controlled.'
      );
  }
  return 'Repeat a comfortable effort. Wait for two comparable easy sessions before progressing.';
}

// # Workout planner — rank exercises after checking recovery
function suggest(p, rows, now = Date.now(), profile = null) {
  const emphasis = focus(profile);
  // # Limit recovery checks to recent logs
  const recent = rows.filter((r) => now - r.ms < 48 * hours && now >= r.ms);
  const blocked = new Set();
  for (const r of recent) {
    if (r.muscle) blocked.add(r.muscle);
    for (const m of catalog.get(r.exercise)?.secondary || []) blocked.add(m);
    if (r.legacy === 'pushups') {
      blocked.add('triceps');
      blocked.add('shoulders');
    }
    if (['squats', 'lunges'].includes(r.legacy)) blocked.add('glutes');
  }
  // # Count completed sets in the recovery window
  const volume = recent.reduce((n, r) => n + r.sets.length, 0);
  const fatigue = schedule.workload(rows, now),
    rank = schedule.ranker(rows, now);
  const todayReport = p.reportDay === schedule.day(now) ? p.reported : null;
  const rest = todayReport === 'high' || p.fatigue === 'high' || fatigue.automatic === 'high';
  const lighter = todayReport === 'moderate' || p.fatigue === 'moderate' || fatigue.automatic === 'moderate';
  // Nearby exercise ratings estimate difficulty. Feedback on this movement carries most weight.

  // # Workout planner — score compatible exercises
  const pool = exercises
    .filter((e) => compatible(e, p))
    .map((e) => {
      // # Select earlier records for this exercise
      const records = rows.filter((x) => x.exercise === e.id);
      // # Check primary and supporting muscles for recovery
      const recovering = blocked.has(e.muscle) || e.secondary.some((x) => blocked.has(x));
      const fit = preference(e, profile, emphasis);
      // # Estimate preference from earlier muscle group feedback
      const historyScore = rows
        .filter((x) => x.feedback && x.muscle === e.muscle)
        .slice(0, 5)
        .reduce(
          (a, x, i) =>
            a +
            ({
              hard: -1,
              easy: 1,
              right: 0,
            }[x.feedback] *
              similarity(profile, x.measurements) *
              (x.exercise === e.id ? 1 : 0.3)) /
              (i + 1),
          0,
        );
      const learned = rank(e.id);
      // # Check whether the equipment supports changing load
      const adjustable = e.gear.some((x) => ['machine', 'cable', 'dumbbell'].includes(x));
      // Conservative tie-breakers only, never infer starting weights or ability.
      const size = profile
        ? Math.min(1, Math.max(0, (profile.weight / (profile.height / 100) ** 2 - 22) / 12))
        : 0;
      const physical = (profile?.age >= 65 && e.level === 'beginner' ? 1 : 0) + (adjustable ? size : 0);
      // # Count recent skips for this movement
      const skips = (p.skips || []).filter(
        (s) => s.exercise === e.id && s.day <= schedule.day(now) && s.day > schedule.day(now) - 14,
      );
      // # Identify a skip on the current day
      const skipToday = skips.some((s) => s.day === schedule.day(now));
      const priority =
        -Math.min(3, skips.length) +
        physical +
        fit.bonus +
        (learned ?? 0) * 5 +
        (records.length ? 2 * similarity(profile, records[0].measurements) : 0) +
        (core.includes(e.name) ? 2 : 0) +
        historyScore +
        (e.gear.length ? 0.45 : 0) -
        Math.abs(levels.indexOf(e.level) - (lighter ? 0 : levels.indexOf(p.level))) * 0.8;
      const available =
        !skipToday &&
        !rest &&
        !recovering &&
        !(lighter && e.level === 'expert') &&
        !(records[0]?.feedback === 'hard' && now - records[0].ms < 72 * hours);
      const reason = [
        fit.reason,
        physical && adjustable ? 'Adjustable load option' : '',
        learned !== null ? 'Ranked with your training history' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return {
        ...e,
        available,
        reason,
        recovering,
        priority,
        last: records[0] && publicRecord(records[0]),
        next:
          lighter && !rest && !recovering
            ? 'Keep the effort light. No increase suggested.'
            : progression(records, !rest && !recovering),
      };
    })
    .sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));

  // # Workout planner — choose available muscle groups
  const recommendations = [],
    used = new Set();
  if (!rest)
    for (const e of pool) {
      if (!e.available || used.has(e.muscle)) continue;
      // # Avoid reusing supporting muscles in this selection
      if (e.secondary.some((x) => used.has(x))) continue;
      used.add(e.muscle);
      recommendations.push(e.id);
      if (recommendations.length === (lighter ? 2 : 3)) break;
    }
  return {
    pool,
    recommendations,
    fatigue,
    volume,
    blocked: [...blocked],
    rest,
    lighter,
  };
}

// # Account privacy — omit body measurements from the response
function publicRecord({ measurements, ...record }) {
  return record;
}

// # Workout planner — restore settings and reset expired fatigue
function loadSettings(db, id) {
  const p = JSON.parse(
    db.prepare('SELECT data FROM training_preferences WHERE user_id=?').get(id)?.data || 'null',
  );
  if (!p) return null;
  const today = schedule.day(Date.now());
  if (p.anchor == null) {
    Object.assign(p, {
      anchor: today,
      days: 4,
      minutes: 30,
    });
    db.prepare('UPDATE training_preferences SET data=? WHERE user_id=?').run(JSON.stringify(p), id);
  }
  if (p.checkDay !== today) p.fatigue = 'fresh';
  const report = db.prepare('SELECT reported FROM recovery_checks WHERE user_id=? AND day=?').get(id, today);
  if (report) {
    p.reported = report.reported;
    p.reportDay = today;
  }
  return p;
}

// # Workout planner — assemble the dashboard response
function state(db, id) {
  const p = loadSettings(db, id),
    now = Date.now();
  const rows = history(db, id),
    profile = getProfile(db, id);
  if (p)
    p.skips = db
      .prepare('SELECT exercise,day FROM skipped_lifts WHERE user_id=? AND day>?')
      .all(id, schedule.day(now) - 14);

  const agreement = db
    .prepare(
      'SELECT count(*) AS days,coalesce(sum(observed=reported),0) AS same FROM recovery_checks WHERE user_id=? AND observed IS NOT NULL',
    )
    .get(id);

  const result = p ? suggest(p, rows, now, profile) : {};
  if (p) {
    result.week = schedule.week(p, rows, profile, now, suggest);
    // # Extract today’s recommended strength exercises
    result.recommendations = result.week[0].items
      .filter((e) => e.kind === 'Strength' && !e.done && !e.skip)
      .map((e) => e.id);
  }
  // # Build the planner response for the browser
  return {
    skipped: (p?.skips || [])
      .filter((s) => s.day === schedule.day(now))
      .map((s) => ({
        id: s.exercise,
        name: catalog.get(s.exercise)?.name || schedule.activities[s.exercise]?.[1],
      })),
    agreement,
    focus: focus(profile),
    settings: p,
    count: catalog.size,
    choices,
    equipment,
    history: rows
      .filter((x) => x.exercise)
      .slice(0, 30)
      .map(publicRecord),
    ...result,
  };
}

// Predict before inserting the new workout. Only prior dates train this
// account's model. Count unavailable results instead of silently discarding them.
function assessSets(rows, movement, sets, profile, now, imports = [], name = null) {
  const day = schedule.day(now);
  const prior = rows
    .filter((r) => r.exercise === movement && schedule.day(r.ms) < day)
    .flatMap((r) =>
      r.sets.map((s) => ({
        exercise_title: movement,
        day: schedule.day(r.ms),
        measurements: r.measurements,
        weight_kg: s.kg,
        rpe: s.rpe,
        reps: s.reps,
      })),
    );
  for (const r of imports)
    if (r.exercise_title === name + ' · personal' && r.day < day)
      prior.push({ ...r, exercise_title: movement });
  const model = buildModel(prior, profile, { rolling: true });
  const e = model.exercises[0];
  const result = { attempted: sets.length, scored: 0, hits: 0, error: 0 };
  for (const s of sets) {
    if (!e || s.kg > e.maxWeight || s.kg < e.minWeight || s.rpe < e.minRpe || s.rpe > e.maxRpe) continue;
    const prediction = model.predict(movement, s.kg, s.rpe).estimatedReps;
    const diff = Math.abs(prediction - s.reps);
    result.scored++;
    result.error += diff;
    result.hits += Number(diff <= 2);
  }
  return result;
}

// # Workout logging — save timed activities or sets
function saveSession(db, id, b) {
  const p = loadSettings(db, id),
    e = catalog.get(b.exercise);
  const prior = history(db, id);
  const automatic = schedule.workload(prior, Date.now()).automatic;
  const fatigue = [p?.reported, p?.fatigue, automatic].includes('high')
    ? 'high'
    : [p?.reported, p?.fatigue, automatic].includes('moderate')
      ? 'moderate'
      : 'fresh';

  // # Timed activity — record minutes without creating rep sets
  if (p && Object.hasOwn(schedule.activities, b.exercise)) {
    const [kind, name] = schedule.activities[b.exercise];
    const item = schedule.timedCatalog.get(b.exercise);
    check(compatible(item, p), 'Choose an activity that matches your experience and equipment.');
    check(Number.isInteger(b.minutes) && b.minutes > 0 && b.minutes <= 180, 'Enter completed minutes.');
    recordTraining(db, id, {
      name,
      category: kind,
      minutes: b.minutes,
      kcal: 0,
      exercise: b.exercise,
      feedback: 'right',
      sets: [],
      fatigue,
    });
    return;
  }

  // # Strength session — validate reps, load and effort
  check(p && e && compatible(e, p), 'Choose a matching exercise.');
  check(
    ['easy', 'right', 'hard'].includes(b.feedback) &&
      Array.isArray(b.sets) &&
      b.sets.length >= 1 &&
      b.sets.length <= 12,
  );
  // # Validate every set before saving any of them
  check(
    b.sets.every(
      (s) =>
        s &&
        Number.isInteger(s.reps) &&
        s.reps >= 1 &&
        s.reps <= 200 &&
        Number.isFinite(s.kg) &&
        s.kg >= 0 &&
        s.kg <= 600 &&
        Number.isFinite(s.rpe) &&
        s.rpe >= 1 &&
        s.rpe <= 10,
    ),
    'Check reps, weight and effort for every completed set.',
  );
  check(
    Number.isInteger(b.minutes) &&
      b.minutes >= 1 &&
      b.minutes <= 360 &&
      Number.isInteger(b.kcal) &&
      b.kcal >= 0 &&
      b.kcal <= 5000,
    'Check minutes and estimated calories.',
  );
  const profile = getProfile(db, id);
  const measurements = profile
    ? JSON.stringify({
        age: profile.age,
        height: profile.height,
        weight: profile.weight,
      })
    : null;
  recordTraining(db, id, {
    assessment: assessSets(
      prior,
      e.id,
      b.sets,
      profile,
      Date.now(),
      require('../models/private-history').read(db, id),
      e.name,
    ),
    name: e.name,
    category: 'Strength',
    minutes: b.minutes,
    kcal: b.kcal,
    exercise: e.id,
    feedback: b.feedback,
    sets: b.sets,
    fatigue,
    measurements,
  });
}

// # Workout planner — process skips, settings and logs
function route(db, id, method, b) {
  if (method === 'PUT')
    db.prepare('INSERT OR REPLACE INTO training_preferences VALUES(?,?)').run(
      id,
      JSON.stringify(settings(b, loadSettings(db, id))),
    );
  if (method === 'POST' && b.action === 'recovery') {
    check(
      loadSettings(db, id) && ['fresh', 'moderate', 'high'].includes(b.value),
      'Select a recovery check-in.',
    );
    const now = Date.now(),
      load = schedule.workload(history(db, id), now);
    db.prepare(
      `INSERT INTO recovery_checks(user_id,day,observed,reported) VALUES(?,?,?,?)
      ON CONFLICT(user_id,day) DO UPDATE SET reported=excluded.reported`,
    ).run(id, schedule.day(now), load.observed ? load.automatic : null, b.value);
    return state(db, id);
  }
  if (method === 'POST' && b.action === 'skip') {
    const current = state(db, id);
    // # Check that the requested movement is on today’s plan
    check(
      current.week?.[0].items.some((e) => e.id === b.exercise && !e.done && !e.skip),
      'Refresh the plan before skipping this movement.',
    );
    db.prepare('INSERT OR IGNORE INTO skipped_lifts VALUES(?,?,?)').run(
      id,
      b.exercise,
      schedule.day(Date.now()),
    );
  } else if (method === 'POST' && b.action === 'undo-skip') {
    db.prepare('DELETE FROM skipped_lifts WHERE user_id=? AND exercise=? AND day=?').run(
      id,
      b.exercise,
      schedule.day(Date.now()),
    );
  } else if (method === 'POST') saveSession(db, id, b);
  return state(db, id);
}

module.exports = {
  setup,
  route,
  personalModel,
  assessSets,
  exercises,
  suggest,
  progression,
  compatible,
};
