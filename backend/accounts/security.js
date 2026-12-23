'use strict';
const crypto = require('node:crypto');
const { atomic, digest } = require('./access');
const { check } = require('./personal');
const cfg = require('../config');
const valid = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 128;
const makeCode = () => crypto.randomBytes(24).toString('hex');
const unavailable =
  'Email delivery is not configured. Use a saved recovery key or contact the local operator.';
async function deliver(to, purpose, code) {
  const subject = purpose === 'verify' ? 'Verify your FORM email' : 'Reset your FORM password';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.FORM_MAIL_FROM,
      to: [to],
      subject,
      text:
        subject +
        ' with this one-time code (valid for 15 minutes): ' +
        code +
        '. If you did not request it, ignore this email.',
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error('Mail delivery failed.');
}
function accounts(db, { passwordHash, passwordMatches, sessions, send = deliver, mail = cfg.mail }) {
  const verified = (id) =>
    !!db
      .prepare(
        'SELECT 1 FROM verified_emails v JOIN users u ON u.id=v.user_id AND u.email=v.email WHERE v.user_id=?',
      )
      .get(id);
  function issue(id, purpose) {
    const code = makeCode();
    db.prepare('INSERT OR REPLACE INTO account_codes VALUES(?,?,?,?)').run(
      id,
      purpose,
      digest(code),
      Date.now() + (purpose === 'backup' ? 365 * 86400000 : cfg.codeTTL),
    );
    return code;
  }
  function lookup(code, purposes) {
    check(typeof code === 'string' && /^[a-f0-9]{48}$/.test(code), 'Enter the complete code.');
    const row = db
      .prepare('SELECT * FROM account_codes WHERE digest=? AND expires>?')
      .get(digest(code), Date.now());
    check(row && purposes.includes(row.purpose), 'The code is invalid or expired.');
    return row;
  }
  function invalidate(id) {
    sessions.revoke(id);
    db.prepare('DELETE FROM account_codes WHERE user_id=?').run(id);
  }
  async function run(action, user, b) {
    if (action === 'forgot') {
      check(mail, unavailable);
      check(typeof b.email === 'string' && b.email.length <= 254, 'Enter an email address.');
      const account = db
        .prepare('SELECT id,email FROM users WHERE email=?')
        .get(b.email.trim().toLowerCase());
      if (account && verified(account.id)) {
        const code = issue(account.id, 'reset');
        // Never wait for delivery on the public request or disclose membership.
        send(account.email, 'reset', code).catch(() =>
          console.error('Password recovery email could not be sent.'),
        );
      }
      return { message: 'If a verified account matches, a code will arrive by email.' };
    }
    if (action === 'reset') {
      check(valid(b.password), 'Use 8–128 characters.');
      const kinds = ['reset', 'backup'];
      lookup(b.code, kinds);
      const hash = await passwordHash(b.password);
      return atomic(db, () => {
        const { user_id: id } = lookup(b.code, kinds);
        db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash, id);
        invalidate(id);
        return { message: 'Password reset. Sign in again.' };
      });
    }
    if (action === 'status') return { verified: verified(user.id), mail };
    if (action === 'send') {
      check(mail, unavailable);
      const code = issue(user.id, 'verify');
      try {
        await send(user.email, 'verify', code);
      } catch {
        check(false, 'Delivery failed. Check the mail settings.');
      }
      return { message: 'Check your email for the verification code.' };
    }
    if (action === 'verify') {
      return atomic(db, () => {
        const row = lookup(b.code, ['verify']);
        check(row.user_id === user.id, 'The code is invalid or expired.');
        db.prepare('INSERT OR REPLACE INTO verified_emails VALUES(?,?)').run(user.id, user.email);
        db.prepare('DELETE FROM account_codes WHERE digest=?').run(row.digest);
        return { message: 'Email verified.' };
      });
    }
    const old = db.prepare('SELECT password_hash FROM users WHERE id=?').get(user.id)?.password_hash;
    check(old && valid(b.current) && (await passwordMatches(b.current, old)), 'Incorrect current password.');
    if (action === 'password')
      check(
        valid(b.password) && b.password !== b.current,
        'Choose a different password of 8–128 characters.',
      );
    const hash = action === 'password' ? await passwordHash(b.password) : null;
    return atomic(db, () => {
      check(
        db.prepare('SELECT 1 FROM users WHERE id=? AND password_hash=?').get(user.id, old),
        'Account changed. Sign in again.',
      );
      if (action === 'backup')
        return {
          key: issue(user.id, 'backup'),
          message: 'Save this one-time key privately. It expires in one year.',
        };
      if (action === 'delete') {
        check(b.confirm === 'DELETE', 'Type DELETE to confirm.');
        db.prepare('DELETE FROM users WHERE id=?').run(user.id);
        return { logout: true };
      }
      check(action === 'password', 'Unknown account operation.');
      db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash, user.id);
      invalidate(user.id);
      return { logout: true };
    });
  }
  return { run };
}
module.exports = { accounts };
