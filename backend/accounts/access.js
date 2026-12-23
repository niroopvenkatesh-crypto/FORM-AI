'use strict';
const crypto = require('node:crypto');
const cfg = require('../config');
const digest = (x) => crypto.createHash('sha256').update(x).digest('hex');
function atomic(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
function store(db) {
  const sessions = {
    get(token) {
      return db
        .prepare(
          'SELECT u.id,u.name,u.email,s.expires AS expiresAt FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=?',
        )
        .get(digest(token));
    },
    set(token, data) {
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), data.id, data.expiresAt);
    },
    delete(token) {
      db.prepare('DELETE FROM sessions WHERE digest=?').run(digest(token));
    },
    revoke(id) {
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    },
  };
  function cleanExpired(now = Date.now()) {
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(now);
    db.prepare('DELETE FROM auth_limits WHERE until_ms<=?').run(now);
    db.prepare('DELETE FROM account_codes WHERE expires<=?').run(now);
  }
  function wait(req, route, email) {
    const now = Date.now();
    const limits = [[route + '/ip/' + cfg.client(req), route === '/api/register' ? 5 : 10]];
    if (email) limits.push([route + '/email/' + email.trim().toLowerCase(), route === '/api/forgot' ? 3 : 5]);
    return atomic(db, () => {
      for (const [key, max] of limits) {
        const bucket = digest(key);
        const row = db
          .prepare(
            `INSERT INTO auth_limits VALUES(?,1,?)
          ON CONFLICT(bucket) DO UPDATE SET n=CASE WHEN until_ms<=? THEN 1 ELSE n+1 END,
          until_ms=CASE WHEN until_ms<=? THEN excluded.until_ms ELSE until_ms END RETURNING *`,
          )
          .get(bucket, now + cfg.minute, now, now);
        if (row.n > max) return Math.max(1, Math.ceil((row.until_ms - now) / 1000));
      }
      return 0;
    });
  }
  return { sessions, cleanExpired, wait };
}
module.exports = { store, digest, atomic };
