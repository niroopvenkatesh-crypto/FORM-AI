// # Database — starter tables, workouts and meals
'use strict';

const { logColumns } = require('./workouts/logs');
const { DatabaseSync } = require('node:sqlite');

// # Database — open a local file or an in-memory test database
function openDatabase(filename) {
  const db = new DatabaseSync(filename);
  return initialize(db);
}
function initialize(db) {
  // # Database — account, session and import tables
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS workouts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      duration INTEGER NOT NULL,
      calories INTEGER NOT NULL,
      level TEXT NOT NULL,
      description TEXT NOT NULL,
      icon TEXT NOT NULL,
      query TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workout_logs (${logColumns});

    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      goal TEXT NOT NULL DEFAULT 'maintain',
      diet TEXT NOT NULL DEFAULT 'any',
      daily_calories INTEGER NOT NULL DEFAULT 2000,
      avoid TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS meals (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      meal_type TEXT NOT NULL,
      diet TEXT NOT NULL,
      calories INTEGER NOT NULL,
      protein INTEGER NOT NULL,
      carbs INTEGER NOT NULL,
      fat INTEGER NOT NULL,
      allergens TEXT NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dataset_workout_sets (
      id INTEGER PRIMARY KEY,
      session_title TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      exercise_title TEXT NOT NULL,
      superset_id TEXT,
      set_index INTEGER,
      set_type TEXT,
      weight_kg REAL,
      reps REAL,
      rpe REAL
    );

    CREATE TABLE IF NOT EXISTS dataset_imports (
      dataset_key TEXT PRIMARY KEY,
      imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      row_count INTEGER NOT NULL
    );
  `);

  // # Quick log — starter workouts
  const seed = [
    [
      'pushups',
      'Push-up',
      'Strength',
      12,
      65,
      'Beginner',
      'Build upper-body strength with a classic.',
      '↗',
      'proper push up form beginner',
    ],
    [
      'squats',
      'Bodyweight Squat',
      'Strength',
      15,
      80,
      'Beginner',
      'Strengthen your legs and improve balance.',
      '▤',
      'bodyweight squat proper form tutorial',
    ],
    [
      'jumping-jacks',
      'Jumping Jacks',
      'Cardio',
      10,
      90,
      'Beginner',
      'Get your heart rate up with a full-body move.',
      '✳',
      'jumping jacks proper form tutorial',
    ],
    [
      'plank',
      'Forearm Plank',
      'Strength',
      8,
      35,
      'Beginner',
      'Train your core with a steady hold.',
      '―',
      'forearm plank proper form beginner',
    ],
    [
      'lunges',
      'Reverse Lunges',
      'Strength',
      12,
      70,
      'Intermediate',
      'Work each leg with a controlled step back.',
      '↙',
      'reverse lunges proper form tutorial',
    ],
    [
      'stretch',
      'Full-body Stretch',
      'Mobility',
      10,
      25,
      'All levels',
      'Wind down and restore your range of motion.',
      '⌁',
      '10 minute full body stretch routine',
    ],
  ];
  const insertWorkout = db.prepare('INSERT OR IGNORE INTO workouts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const workout of seed) insertWorkout.run(...workout);

  // # Meal planner — starter meals
  const mealSeed = [
    [
      'berry-oats',
      'Berry overnight oats',
      'Breakfast',
      'vegan',
      360,
      12,
      58,
      9,
      '[]',
      'Oats, chia, berries, and oat milk',
    ],
    [
      'yogurt-bowl',
      'Greek yogurt fruit bowl',
      'Breakfast',
      'vegetarian',
      330,
      22,
      42,
      7,
      '["dairy","tree nuts"]',
      'Greek yogurt, fruit, and almonds',
    ],
    [
      'egg-toast',
      'Egg and avocado toast',
      'Breakfast',
      'vegetarian',
      410,
      20,
      38,
      20,
      '["eggs","gluten"]',
      'Eggs and avocado on whole-grain toast',
    ],
    [
      'tofu-scramble',
      'Tofu breakfast scramble',
      'Breakfast',
      'vegan',
      370,
      24,
      32,
      17,
      '["soy"]',
      'Tofu, spinach, peppers, and potatoes',
    ],
    [
      'chickpea-bowl',
      'Chickpea quinoa bowl',
      'Lunch',
      'vegan',
      520,
      19,
      76,
      15,
      '[]',
      'Chickpeas, quinoa, greens, and lemon dressing',
    ],
    [
      'chicken-rice',
      'Chicken and brown rice bowl',
      'Lunch',
      'non-vegetarian',
      610,
      42,
      68,
      17,
      '[]',
      'Grilled chicken, brown rice, and vegetables',
    ],
    [
      'tofu-stir-fry',
      'Tofu vegetable stir-fry',
      'Lunch',
      'vegan',
      540,
      25,
      64,
      19,
      '["soy"]',
      'Tofu, mixed vegetables, and rice',
    ],
    [
      'lentil-soup',
      'Lentil soup and pita',
      'Lunch',
      'vegan',
      490,
      24,
      72,
      11,
      '["gluten"]',
      'Lentils, vegetables, and whole-wheat pita',
    ],
    [
      'salmon-rice',
      'Salmon and roasted vegetables',
      'Dinner',
      'non-vegetarian',
      650,
      40,
      58,
      28,
      '["fish"]',
      'Baked salmon, potatoes, and seasonal vegetables',
    ],
    [
      'paneer-plate',
      'Paneer and vegetable plate',
      'Dinner',
      'vegetarian',
      610,
      29,
      52,
      30,
      '["dairy"]',
      'Paneer, vegetables, and brown rice',
    ],
    [
      'chickpea-curry',
      'Chickpea curry with rice',
      'Dinner',
      'vegan',
      590,
      20,
      88,
      16,
      '[]',
      'Chickpeas in tomato curry with rice',
    ],
    [
      'chicken-wrap',
      'Chicken and salad wraps',
      'Dinner',
      'non-vegetarian',
      620,
      38,
      60,
      22,
      '["gluten","dairy"]',
      'Chicken, greens, and yogurt sauce in wraps',
    ],
    [
      'apple-peanut',
      'Apple with peanut butter',
      'Snack',
      'vegan',
      220,
      6,
      28,
      11,
      '["peanuts"]',
      'Apple slices and peanut butter',
    ],
    [
      'cottage-fruit',
      'Cottage cheese and fruit',
      'Snack',
      'vegetarian',
      190,
      18,
      20,
      4,
      '["dairy"]',
      'Cottage cheese with fresh fruit',
    ],
    [
      'hummus-carrots',
      'Hummus and carrot sticks',
      'Snack',
      'vegan',
      180,
      6,
      23,
      8,
      '["sesame"]',
      'Hummus with crunchy vegetables',
    ],
    [
      'soy-yogurt',
      'Soy yogurt with berries',
      'Snack',
      'vegan',
      170,
      8,
      26,
      4,
      '["soy"]',
      'Soy yogurt and mixed berries',
    ],
  ];
  const insertMeal = db.prepare('INSERT OR IGNORE INTO meals VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const meal of mealSeed) insertMeal.run(...meal);
  // The original recipe includes yogurt sauce. Correct the existing seed record too.
  db.prepare(`UPDATE meals SET allergens=? WHERE id='chicken-wrap' AND allergens=?`).run(
    '["gluten","dairy"]',
    '["gluten"]',
  );

  // # Meal planner — save targets, energy settings and favourites
  db.exec(`
    CREATE TABLE IF NOT EXISTS energy_settings (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      base INTEGER,
      mode TEXT,
      amount INTEGER
    );

    CREATE TABLE IF NOT EXISTS meal_targets (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      targets TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS favourite_meals (
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      meal_id TEXT NOT NULL,
      PRIMARY KEY(user_id,meal_id)
    );
  `);

  return db;
}

module.exports = { openDatabase, initialize };
