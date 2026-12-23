// # SQLite upgrades — run on a startup connection before accepting requests.
'use strict';

// SQLite can cascade deletes when dropping a parent table. Disable enforcement
// only for this synchronous transaction and validate all references before commit.
function migrate(db, upgrade) {
  if (db.isTransaction) return upgrade();
  let started = false;
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    started = true;
    upgrade();
    const violation = db.prepare('PRAGMA foreign_key_check').get();
    if (violation) throw new Error('Invalid foreign key in ' + violation.table + '. Upgrade rolled back.');
    db.exec('COMMIT');
  } catch (error) {
    if (started) db.exec('ROLLBACK');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

// # Rebuild with explicit columns. Unexpected columns abort instead of losing data.
// Table names and definitions are fixed application constants, never user input.
function rebuild(db, name, definition) {
  const objects = db
    .prepare(
      `SELECT sql FROM sqlite_schema WHERE tbl_name=?
    AND type IN ('index','trigger') AND sql IS NOT NULL`,
    )
    .all(name);
  const columns = db
    .prepare('SELECT name FROM pragma_table_info(?)')
    .all(name)
    .map((c) => '"' + c.name.replaceAll('"', '""') + '"')
    .join(',');
  db.exec(`CREATE TABLE new_${name} (${definition});
    INSERT INTO new_${name} (${columns}) SELECT ${columns} FROM ${name};
    DROP TABLE ${name};
    ALTER TABLE new_${name} RENAME TO ${name};`);
  for (const { sql } of objects) db.exec(sql);
}

// # A CREATE IF NOT EXISTS alone cannot change a legacy foreign key.
function ensureCascade(db, name, definition, parent = 'users', key = 'user_id') {
  db.exec(`CREATE TABLE IF NOT EXISTS ${name} (${definition})`);
  const keys = db.prepare('SELECT * FROM pragma_foreign_key_list(?)').all(name);
  if (!keys.some((k) => k.from === key && k.table === parent && k.to === 'id' && k.on_delete === 'CASCADE')) {
    rebuild(db, name, definition);
  }
}

const profileColumns =
  'user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL';

module.exports = { migrate, rebuild, ensureCascade, profileColumns };
