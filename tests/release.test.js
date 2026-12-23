'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const os = require('node:os'),
  fs = require('node:fs'),
  path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { connect } = require('../backend/schema');
const { store } = require('../backend/accounts/access');
const { accounts } = require('../backend/accounts/security');
const { logs } = require('../backend/history');
const { personalRoute } = require('../backend/accounts/personal');
const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'form-release-'));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  return dir;
};
function fixture(t) {
  const db = connect(':memory:');
  t.after(() => db.close());
  db.exec(
    "INSERT INTO users(id,name,email,password_hash) VALUES(1,'One','one@example.org','test'),(2,'Two','two@example.org','test')",
  );
  return db;
}
test('migrate a pre-release database twice without losing records, refuse unknown versions', (t) => {
  const file = path.join(temp(t), 'history.db');
  const original = require('../backend/database').openDatabase(file);
  original.exec("INSERT INTO users(name,email,password_hash) VALUES('Old','old@example.org','test')");
  original.close();
  connect(file).close();
  const db = connect(file);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 2);
  assert.equal(db.prepare('SELECT name FROM users').get().name, 'Old');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  db.exec('PRAGMA user_version=99');
  db.close();
  assert.throws(() => connect(file), /newer/);
});
test('history cursors are bounded, isolated and keep a complete week', (t) => {
  const db = fixture(t);
  for (let i = 0; i < 56; i++) {
    db.prepare("INSERT INTO workout_logs(user_id,workout_id) VALUES(?,'pushups')").run(i === 0 ? 2 : 1);
    db.prepare("INSERT INTO saved_weeks(user_id,day,data) VALUES(1,?,'[]')").run(String(i));
    db.prepare("INSERT INTO plan_days(user_id,day,meals) VALUES(1,date('2025-01-01',?),'[]')").run(
      '+' + i + ' days',
    );
  }
  const url = new URL('http://localhost/api/logs');
  const a = logs(db, 1, url);
  assert.equal(a.allLogs.length, 24);
  assert.equal(a.weekly[0].minutes, 55 * 12);
  url.searchParams.set('before', a.next);
  const b = logs(db, 1, url);
  assert.equal(new Set([...a.allLogs, ...b.allLogs].map((r) => r.id)).size, 48);
  url.searchParams.set('limit', '500000');
  assert.throws(() => logs(db, 1, url), /Invalid/);
  let cursor = '',
    active = 0,
    archive = 0;
  do {
    const out = personalRoute(db, 1, '/api/archive', 'GET', {}, new URL('http://localhost/?' + cursor));
    assert.ok(out.active.length <= 14 && out.archive.length <= 8);
    active += out.active.length;
    archive += out.archive.length;
    cursor = out.next;
  } while (cursor && archive < 65);
  assert.equal(active, 56);
  assert.equal(archive, 56);
});
test('rate limits use an independent normalized email bucket across addresses', (t) => {
  const db = fixture(t);
  const { wait } = store(db);
  const attempt = (i) =>
    wait(
      { socket: { remoteAddress: '127.0.0.' + i } },
      '/api/login',
      i % 2 ? 'One@Example.Org' : 'one@example.org',
    );
  for (let i = 1; i <= 5; i++) assert.equal(attempt(i), 0);
  assert.ok(attempt(6) > 0);
});
test('test inbox checks verification, reset expiry, ownership and reuse', async (t) => {
  const db = fixture(t),
    { sessions } = store(db);
  const messages = [];
  const { run } = accounts(db, {
    sessions,
    mail: true,
    passwordHash: async () => 'new',
    send: async (to, kind, code) => {
      messages.push({ to, kind, code });
    },
  });
  const one = { id: 1, email: 'one@example.org' };
  await run('forgot', null, one);
  assert.equal(messages.length, 0);
  await run('send', one, {});
  await assert.rejects(run('verify', { id: 2 }, messages[0]));
  await run('verify', one, messages[0]);
  await assert.rejects(run('verify', one, messages[0]));
  assert.ok((await run('status', one)).verified);
  await run('forgot', null, one);
  assert.equal(messages[1].kind, 'reset');
  db.exec('UPDATE account_codes SET expires=0');
  await assert.rejects(run('reset', null, { code: messages[1].code, password: 'new password' }));
  await run('forgot', null, one);
  const reset = { code: messages[2].code, password: 'new password' };
  await run('reset', null, reset);
  await assert.rejects(run('reset', null, reset));
});
const script = `const {server}=require('./server');server.listen(0,'127.0.0.1',()=>process.send(server.address().port));process.on('message',()=>server.close(()=>process.exit(0)))`;
async function launch(t, dir, env = {}) {
  const child = spawn(process.execPath, ['-e', script], {
    cwd: dir,
    env: { ...process.env, FORM_PUBLIC_ORIGIN: '', FORM_PUBLIC_LOGS: '', RESEND_API_KEY: '', ...env },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const port = await Promise.race([
    once(child, 'message').then(([p]) => p),
    once(child, 'exit').then(() => {
      throw Error('Server exited during startup');
    }),
  ]);
  const stop = async () => {
    if (child.exitCode !== null) return;
    const exit = once(child, 'exit');
    child.send('stop');
    await exit;
  };
  const origin = 'http://127.0.0.1:' + port;
  const call = async (route, method = 'GET', body, cookie = '', extra = {}) => {
    const r = await fetch(origin + '/api/' + route, {
      method,
      headers: { origin, cookie, 'content-type': 'application/json', ...extra },
      body: JSON.stringify(body),
    });
    return {
      status: r.status,
      data: await r.json(),
      header: r.headers,
      cookie: r.headers.get('set-cookie')?.split(';')[0],
    };
  };
  call.port = port;
  return { call, stop };
}
function source(t) {
  const dir = temp(t);
  for (const n of ['backend', 'server.js', 'data', 'frontend'])
    fs.cpSync(path.join(__dirname, '..', n), path.join(dir, n), {
      recursive: true,
      filter: (f) => !f.includes('.sqlite'),
    });
  return dir;
}
test('two independent processes share sessions, revocation, account deletion and limits across restart', async (t) => {
  const dir = source(t),
    servers = [];
  const start = async () => {
    const r = await launch(t, dir);
    servers.push(r);
    return r;
  };
  try {
    const a = await start(),
      b = await start();
    const login = { email: 'access@example.org', name: 'Member', password: 'initial-password' };
    const first = await a.call('register', 'POST', login);
    assert.equal(first.status, 201);
    assert.equal(first.header.get('referrer-policy'), 'no-referrer');
    assert.equal(first.header.get('x-content-type-options'), 'nosniff');
    assert.ok(first.header.get('permissions-policy'));
    assert.equal(first.header.get('strict-transport-security'), null);
    const token = first.cookie;
    const session = async (server) => (await server.call('session', 'GET', undefined, token)).data.user;
    assert.equal((await session(b)).email, login.email);
    const db = connect(path.join(dir, 'data', 'fitlog.sqlite'));
    assert.notEqual(db.prepare('SELECT digest FROM sessions').get().digest, token.split('=')[1]);
    await a.stop();
    await b.stop();
    const c = await start();
    assert.ok(await session(c));
    assert.equal(
      (await c.call('account/password', 'PUT', { current: login.password, password: 'new-password' }, token))
        .status,
      200,
    );
    assert.equal(await session(c), null);
    login.password = 'new-password';
    const other = await c.call('login', 'POST', login);
    const key = (await c.call('account/backup', 'POST', { current: login.password }, other.cookie)).data.key;
    const change = { code: key, password: 'another-password' };
    assert.equal((await c.call('reset', 'POST', change)).status, 200);
    assert.equal((await c.call('reset', 'POST', change)).status, 400);
    const last = await c.call('login', 'POST', { ...login, password: change.password });
    await c.call('logs', 'POST', { workoutId: 'pushups' }, last.cookie);
    assert.equal(
      (await c.call('account/delete', 'DELETE', { current: change.password, confirm: 'DELETE' }, last.cookie))
        .status,
      200,
    );
    for (const table of ['users', 'sessions', 'workout_logs', 'account_codes'])
      assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get().n, 0);
    db.close();
    for (let i = 0; i < 5; i++)
      assert.equal((await c.call('login', 'POST', { ...login, email: 'limit@example.org' })).status, 401);
    await c.stop();
    const d = await start();
    assert.equal((await d.call('login', 'POST', { ...login, email: 'limit@example.org' })).status, 429);
  } finally {
    for (const srv of servers) await srv.stop();
  }
});
test('HTTPS proxy requires an authenticated local hop, precise client IP and exact origin', async (t) => {
  const dir = source(t);
  const { call, stop } = await launch(t, dir, {
    FORM_PUBLIC_ORIGIN: 'https://example.org',
    FORM_PROXY_SECRET: 'z'.repeat(40),
  });
  try {
    const h = {
      host: 'example.org',
      origin: 'https://example.org',
      'x-real-ip': '192.0.2.1',
      'x-forwarded-proto': 'https',
      'x-form-proxy': 'z'.repeat(40),
    };
    const login = { email: 'member@example.org', name: 'Member', password: 'initial-password' };
    // Use node:http because fetch may rewrite Host to the loopback backend.
    const http = require('node:http');
    const request = (extra) =>
      new Promise((resolve, reject) => {
        const r = http.request(
          {
            hostname: '127.0.0.1',
            port: call.port,
            path: '/api/register',
            method: 'POST',
            headers: { ...h, ...extra },
          },
          (response) => {
            response.resume();
            response.on('end', () => resolve(response));
          },
        );
        r.on('error', reject);
        r.end(JSON.stringify(login));
      });
    assert.equal((await request({ 'x-form-proxy': 'wrong' })).statusCode, 403);
    assert.equal((await request({ origin: 'https://other.example' })).statusCode, 403);
    const ok = await request({});
    assert.equal(ok.statusCode, 201);
    assert.match(ok.headers['set-cookie'][0], /^__Host-form_session=.*; Secure;/);
    assert.match(ok.headers['strict-transport-security'], /max-age=/);
  } finally {
    await stop();
  }
});
