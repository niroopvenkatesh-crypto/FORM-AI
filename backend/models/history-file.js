'use strict';
const fs = require('node:fs');
// External files each represent a separate lifter. No cross-person neighbors.
function readHistory(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(data) || !data.length) throw Error('Expected a nonempty array of sets.');
  return data.map((r, i) => {
    if (!Array.isArray(r) || r.length !== 5) throw Error('Expected five fields at set ' + (i + 1));
    const [day, name, kg, reps, rpe] = r;
    if (
      !Number.isSafeInteger(day) ||
      day < 0 ||
      typeof name !== 'string' ||
      !name.trim() ||
      !Number.isFinite(kg) ||
      kg < 0 ||
      kg > 600 ||
      !Number.isInteger(reps) ||
      reps < 1 ||
      reps > 200 ||
      !Number.isFinite(rpe) ||
      rpe < 1 ||
      rpe > 10
    )
      throw Error('Invalid set ' + (i + 1));
    return { day, exercise_title: name.trim(), weight_kg: kg, reps, rpe };
  });
}

// Load only explicitly supplied, shareable datasets. Keep each source isolated.
function publicLogs(logs, fileList) {
  if (!fileList) return logs;
  const files = JSON.parse(fileList);
  if (!Array.isArray(files) || !files.length || files.some((f) => typeof f !== 'string' || !f.trim()))
    throw Error('Expected an array of log paths');
  const result = { ...logs },
    seen = new Set();
  for (const [i, file] of files.entries()) {
    const rows = readHistory(file).sort(
      (a, b) =>
        a.day - b.day ||
        a.exercise_title.localeCompare(b.exercise_title) ||
        a.weight_kg - b.weight_kg ||
        a.reps - b.reps ||
        a.rpe - b.rpe,
    );
    const values = rows.map((r) => [r.day - rows[0].day, r.exercise_title, r.weight_kg, r.reps, r.rpe]);
    const fingerprint = JSON.stringify(values);
    if (seen.has(fingerprint)) throw Error('Duplicate supplemental history');
    seen.add(fingerprint);
    result['Supplement ' + (i + 1)] = values;
  }
  return result;
}
module.exports = { readHistory, publicLogs };
