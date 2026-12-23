// # Admin — grant or revoke a local role
'use strict';

const path = require('node:path');
const { connect } = require('../schema');
const access = require('./administration');
const readline = require('node:readline/promises');

// # Admin — look up the registered email
async function main() {
  const file = path.join(__dirname, '..', '..', 'data', 'fitlog.sqlite');
  if (!require('node:fs').existsSync(file)) throw Error('Start FORM and register your account first.');
  const db = connect(file);
  const term = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    const email = (process.argv[2] || (await term.question('Registered FORM email: '))).trim().toLowerCase();
    const account = db.prepare('SELECT id FROM users WHERE email=?').get(email);
    if (!account) throw Error('No matching account. Register in this copy of FORM first.');
    const revoke = process.argv[3] === '--revoke';
    if (process.argv[3] && !revoke) throw Error('Unknown option.');
    if (access.status(db, account.id) === 'suspended') throw Error('Restore this member first.');
    access.setStatus(db, account.id, revoke ? 'member' : 'admin');
    console.log(revoke ? 'Admin access removed.' : 'Admin access granted. Refresh FORM and click Admin.');
  } finally {
    term.close();
    db.close();
  }
}
// # Report setup errors to the terminal
main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
