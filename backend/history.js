'use strict';
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const { weekRange } = require('./workouts/activity');
const { personalRoute, check } = require('./accounts/personal');
function logs(db, id, url) {
  const before = Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER);
  const limit = Number(url.searchParams.get('limit') ?? 24);
  check(
    Number.isSafeInteger(before) && before > 0 && Number.isInteger(limit) && limit > 0 && limit <= 100,
    'Invalid page.',
  );
  const { start, end } = weekRange();
  const rows = db
    .prepare(
      `SELECT id,unixepoch(completed_at)*1000 AS atMs,workout_id AS workoutId,
 name,category,duration,calories,date(completed_at,'localtime') AS date,
 datetime(completed_at,'localtime') AS completedAt FROM workout_history
 WHERE user_id=? AND id<? ORDER BY id DESC LIMIT ?`,
    )
    .all(id, before, limit + 1);
  const more = rows.length > limit;
  if (more) rows.pop();
  // Aggregate by local day, without truncating sessions at a history page boundary.
  const weekly = db
    .prepare(
      `WITH w AS (
 SELECT date(completed_at,'localtime') AS day,unixepoch(completed_at) AS stamp,
 duration,calories,id FROM workout_history WHERE user_id=?
 AND completed_at>=datetime(?,'utc') AND completed_at<datetime(?,'utc')
 ), groupsByTime AS (
 SELECT *,lag(stamp) OVER(PARTITION BY day ORDER BY stamp,id) AS previous FROM w)
 SELECT day,sum(duration) AS minutes,sum(calories) AS calories,
 sum(CASE WHEN previous IS NULL OR stamp-previous>=5400 THEN 1 ELSE 0 END) AS sessions
 FROM groupsByTime GROUP BY day ORDER BY day`,
    )
    .all(id, start, end);
  return { allLogs: rows, weekly, next: more ? rows.at(-1).id : null };
}
if (!isMainThread && workerData?.historyFile) {
  const db = new DatabaseSync(workerData.historyFile, { readOnly: true });
  db.exec('PRAGMA busy_timeout=5000');
  parentPort.on('message', ({ seq, id, path }) => {
    try {
      const url = new URL(path, 'http://localhost');
      const result =
        url.pathname === '/api/logs'
          ? logs(db, id, url)
          : personalRoute(db, id, '/api/archive', 'GET', {}, url);
      parentPort.postMessage({ seq, result });
    } catch (e) {
      parentPort.postMessage({
        seq,
        error: e.status === 400 ? e.message : 'History could not be loaded.',
        status: e.status || 500,
      });
    }
  });
}
function reader(file, server) {
  let worker,
    seq = 0;
  const pending = new Map();
  server.once('close', () => worker?.terminate());
  return function request(id, url) {
    if (!worker) {
      const thread = (worker = new Worker(__filename, { workerData: { historyFile: file } }));
      thread.on('message', ({ seq, result, error, status }) => {
        const entry = pending.get(seq);
        if (!entry) return;
        pending.delete(seq);
        if (error) entry.reject(Object.assign(Error(error), { status }));
        else entry.resolve(result);
      });
      thread.on('error', (err) => console.error('History worker stopped', err.code));
      thread.on('exit', () => {
        worker = null;
        for (const job of pending.values()) job.reject(Error('History worker stopped'));
        pending.clear();
      });
    }
    if (pending.size >= 128) throw Object.assign(Error('History is busy. Retry shortly.'), { status: 503 });
    return new Promise((resolve, reject) => {
      pending.set(++seq, { resolve, reject });
      worker.postMessage({ seq, id, path: url.pathname + url.search });
    });
  };
}
module.exports = { reader, logs };
