'use strict';
const { check } = require('../accounts/personal');
const { day } = require('../workouts/schedule');
const header = 'date,exercise,weight_kg,reps,rpe';
function parse(text, cutoff) {
  check(typeof text === 'string' && Buffer.byteLength(text) <= 500000, 'Choose a CSV up to 500 KB.');
  const lines = text.trim().split(/\r?\n/);
  check(lines.shift()?.trim().toLowerCase() === header, 'Expected ' + header);
  check(lines.length > 0 && lines.length <= 5000, 'Provide 1 to 5,000 sets.');
  return lines.map((line, i) => {
    const message = 'Check row ' + (i + 2) + '. Use a past date, exercise, kg, reps and RPE.';
    const parts = line.split(',').map((x) => x.trim());
    check(parts.length === 5, message);
    const [date, name, k, r, e] = parts;
    const timestamp = Date.parse(date + 'T00:00:00Z');
    check(
      /^\d{4}-\d\d-\d\d$/.test(date) &&
        Number.isFinite(timestamp) &&
        new Date(timestamp).toISOString().slice(0, 10) === date &&
        timestamp >= 0,
      message,
    );
    check(
      timestamp / 86400000 < cutoff,
      'Row ' + (i + 2) + ' must predate today and the first strength log in this account.',
    );
    check(name.length > 0 && name.length <= 120 && !/[\u0000-\u001f"\u007f]/.test(name), message);
    check(
      [k, r, e].every((v) => /^\d+(?:\.\d+)?$/.test(v)) &&
        +k <= 600 &&
        +r >= 1 &&
        +r <= 200 &&
        Number.isInteger(+r) &&
        +e >= 1 &&
        +e <= 10,
      message,
    );
    return {
      day: timestamp / 86400000,
      exercise_title: name + ' · personal',
      weight_kg: +k,
      reps: +r,
      rpe: +e,
    };
  });
}
function replace(db, id, text) {
  const first = db
    .prepare(
      `SELECT min(l.completed_at) AS utc FROM workout_logs l
    JOIN training_sessions s ON s.log_id=l.id WHERE l.user_id=? AND s.sets<>'[]'`,
    )
    .get(id);
  const cutoff = Math.min(
    day(Date.now()),
    first.utc ? day(Date.parse(first.utc.replace(' ', 'T') + 'Z')) : Infinity,
  );
  const rows = parse(text, cutoff);
  db.prepare('INSERT OR REPLACE INTO private_history(user_id,data) VALUES(?,?)').run(
    id,
    JSON.stringify(rows),
  );
  return { count: rows.length };
}
function read(db, id) {
  return JSON.parse(db.prepare('SELECT data FROM private_history WHERE user_id=?').get(id)?.data || '[]');
}
module.exports = { read, replace, parse };
