'use strict';
const { DatabaseSync } = require('node:sqlite');
const { migrate } = require('./migrations');
const stages = [
  (db) => {
    require('./database').initialize(db);
    require('./workouts/coach').setup(db);
    require('./accounts/personal').setup(db);
    require('./accounts/administration').setup(db);
  },
  (db) =>
    db.exec(`
    CREATE TABLE sessions(digest TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
    CREATE INDEX sessions_expiry ON sessions(expires);
    CREATE INDEX sessions_owner ON sessions(user_id);
    CREATE TABLE auth_limits(bucket TEXT PRIMARY KEY,n INTEGER NOT NULL,until_ms INTEGER NOT NULL);
    CREATE INDEX limits_expiry ON auth_limits(until_ms);
    CREATE TABLE account_codes(user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,purpose TEXT,digest TEXT UNIQUE,expires INTEGER,PRIMARY KEY(user_id,purpose));
    CREATE TABLE verified_emails(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,email TEXT NOT NULL);
    CREATE INDEX archive_page ON saved_weeks(user_id,id);
    CREATE INDEX logs_page ON workout_logs(user_id,id);
    CREATE TRIGGER suspend_sessions AFTER INSERT ON account_access WHEN NEW.status='suspended'
      BEGIN DELETE FROM sessions WHERE user_id=NEW.user_id; DELETE FROM account_codes WHERE user_id=NEW.user_id; END;
    CREATE TRIGGER suspend_sessions_update AFTER UPDATE ON account_access WHEN NEW.status='suspended'
      BEGIN DELETE FROM sessions WHERE user_id=NEW.user_id; DELETE FROM account_codes WHERE user_id=NEW.user_id; END;
  `),
];
function connect(file) {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout=8000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
    migrate(db, () => {
      const v = db.prepare('PRAGMA user_version').get().user_version;
      if (v > stages.length) throw Error('Database requires a newer version of FORM.');
      for (let i = v; i < stages.length; i++) {
        stages[i](db);
        db.exec('PRAGMA user_version=' + (i + 1));
      }
    });
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}
module.exports = { connect };
