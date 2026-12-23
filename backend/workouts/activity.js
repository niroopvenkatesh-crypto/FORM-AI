// # Dashboard — workout sessions and calorie totals
'use strict';

// # Calendar — local date key
function localDay(d) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

// # Calendar — move by whole days
function shifted(d, n) {
  const copy = new Date(d);
  copy.setHours(12, 0, 0, 0);
  copy.setDate(copy.getDate() + n);
  return localDay(copy);
}

// # Dashboard — current Monday to next Monday
function weekRange(now = new Date()) {
  const monday = -((now.getDay() + 6) % 7);
  return {
    start: shifted(now, monday),
    end: shifted(now, monday + 7),
  };
}
// Assign stable session keys to one account's logs without changing historic rows.
// Split at local midnight or after a break of at least 90 minutes.

// # Session counting — group exercises within 90 minutes
function groupSessions(rows) {
  let previous, key;
  // # Order logs by timestamp and break ties by ID
  for (const item of [...rows].sort((a, b) => a.atMs - b.atMs || a.id - b.id)) {
    // # Session boundary — a new date or a 90-minute gap starts another session
    if (!previous || item.date !== previous.date || item.atMs - previous.atMs >= 90 * 60000) key = item.id;
    item.sessionId = key;
    previous = item;
  }
  // # Count distinct sessions across all exercises
  return new Set(rows.map((x) => x.sessionId)).size;
}

// # Workout history — seven days of activity
function activityFor(db, userId, now = new Date()) {
  // # Create seven dates including inactive days
  const days = Array.from(
    {
      length: 7,
    },
    (_, i) => ({
      date: shifted(now, i - 6),
      calories: 0,
      minutes: 0,
      items: [],
    }),
  );
  const rows = db
    .prepare(
      `SELECT l.id,unixepoch(l.completed_at)*1000 AS atMs,date(l.completed_at,'localtime') AS day,l.name,l.category,l.calories,l.duration
    FROM workout_history l
    WHERE l.user_id=? AND date(l.completed_at,'localtime') BETWEEN ? AND ?
    ORDER BY l.completed_at DESC,l.id DESC`,
    )
    .all(userId, days[0].date, days[6].date);
  // # Assign each log to a session using local dates
  const sessions = groupSessions(
    rows.map((r) => ({
      ...r,
      date: r.day,
    })),
  );
  for (const row of rows) {
    // # Locate the matching calendar day
    const day = days.find((x) => x.date === row.day);
    day.calories += row.calories;
    day.minutes += row.duration;
    day.items.push(row);
  }
  const today = days[6];
  // # Total today’s calories by activity category
  const total = (category) =>
    today.items.filter((w) => w.category === category).reduce((sum, w) => sum + w.calories, 0);
  // # Return the daily history and activity totals
  return {
    days,
    sessions,
    calories: days.reduce((n, d) => n + d.calories, 0),
    strength: total('Strength'),
    cardio: total('Cardio'),
    strengthLogged: today.items.some((w) => w.category === 'Strength'),
    dates: Array.from(
      {
        length: 7,
      },
      (_, i) => shifted(now, i),
    ),
  };
}
// Use relative calorie estimates to balance the two ranking signals. No change to calorie targets.

// # Meal ranking — use the balance of strength and cardio
function workoutScore(m, activity) {
  if (!activity) return 0;
  const { strength, cardio } = activity;
  const total = strength + cardio;
  if (!total) return activity.strengthLogged ? (4 * m.protein) / m.calories : 0;
  return ((strength * m.protein + cardio * m.carbs) * 4) / (m.calories * total);
}

module.exports = {
  weekRange,
  activityFor,
  workoutScore,
  groupSessions,
};
