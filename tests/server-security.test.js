// # HTTP regression checks — never open or modify the member database.
'use strict';
const { test, before, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const { DatabaseSync } = require('node:sqlite');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'form-test-'));
let server,
  allowedWrite,
  port,
  origin,
  now = Date.now();
const account = { name: 'Test Member', email: 'member@example.org', password: 'test-user-pass' };

before(async () => {
  for (const part of ['server.js', 'frontend', 'backend', 'data']) {
    fs.cpSync(path.join(__dirname, '..', part), path.join(root, part), {
      recursive: true,
      filter: (file) => !file.includes('.sqlite'),
    });
  }
  mock.method(Date, 'now', () => now);
  ({ server, allowedWrite } = require(path.join(root, 'server.js')));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  port = server.address().port;
  origin = 'http://127.0.0.1:' + port;
});
after(async () => {
  mock.restoreAll();
  if (server?.listening) {
    server.close();
    await once(server, 'close');
  }
  fs.rmSync(root, { recursive: true, force: true });
});

// # Send raw paths and optional chunks without a browser normalizing the input.
function request(route, body, headers = {}, method = 'POST') {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, method, path: route, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (part) => (text += part));
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    if (Array.isArray(body)) {
      for (const chunk of body) req.write(chunk);
      req.end();
    } else req.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
}

test('bad JSON, URL escapes and cookie escapes return 400', async () => {
  for (const input of ['{', 'null', '[]', '42', '{"name":}']) {
    assert.equal((await request('/api/register', input)).status, 400);
  }
  for (const url of ['/%zz', '/api/%E0', '/api/session?q=%', '//[invalid']) {
    assert.equal((await request(url, undefined, {}, 'GET')).status, 400);
  }
  assert.equal((await request('/api/session', undefined, { Cookie: 'form_session=%' }, 'GET')).status, 400);
});

test('fixed and chunked bodies get complete 413 JSON, exact limit is accepted', async () => {
  for (const body of ['x'.repeat(20001), ['x'.repeat(15000), 'x'.repeat(6000)], 'é'.repeat(10001)]) {
    const res = await request('/api/logout', body);
    assert.equal(res.status, 413);
    assert.ok(JSON.parse(res.text).error);
  }
  assert.equal((await request('/api/logout', '{}'.padEnd(20000))).status, 200);
  const bytes = Buffer.from('{"a":"é"}');
  assert.equal((await request('/api/logout', [bytes.subarray(0, 7), bytes.subarray(7)])).status, 200);
});

test('authentication rejects missing fields and non-string credentials', async () => {
  for (const route of ['/api/register', '/api/login']) {
    assert.equal((await request(route, {})).status, 400);
    for (const field of route.endsWith('login') ? ['email', 'password'] : ['email', 'password', 'name']) {
      for (const value of [{}, [account[field]], null, 12345678]) {
        assert.equal((await request(route, { ...account, [field]: value })).status, 400);
      }
    }
  }
});

test('CSP protects both entry pages and root', async () => {
  for (const url of ['/', '/index.html', '/login.html']) {
    const res = await request(url, undefined, {}, 'GET');
    assert.equal(res.status, 200);
    const csp = res.headers['content-security-policy'];
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  }
});

test('writes enforce local origin and normalize only the actual default port', async () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    for (const value of ['null', 'https://example.org', origin + '.invalid', 'http://localhost:' + port]) {
      assert.equal((await request('/api/logout', {}, { Origin: value }, method)).status, 403);
    }
  }
  assert.equal((await request('/api/logout', {}, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  for (const host of ['localhost', '127.0.0.1']) {
    assert.ok(allowedWrite({ headers: { host, origin: 'http://' + host + ':80' } }, 80));
    assert.ok(allowedWrite({ headers: { host: host + ':80', origin: 'http://' + host } }, 80));
    assert.ok(!allowedWrite({ headers: { host } }, 3000));
  }
  assert.ok(!allowedWrite({ headers: { host: 'example.org', origin: 'http://example.org' } }, 80));
});

test('registration, login, admin access, logout and seven-day expiry', async () => {
  const reg = await request('/api/register', account, { Origin: origin });
  assert.equal(reg.status, 201);
  const cookie = reg.headers['set-cookie'][0].split(';')[0];
  assert.match(reg.headers['set-cookie'][0], /Max-Age=604800/);
  const headers = { Cookie: cookie, Origin: origin, 'X-Form-Admin': '1' };
  assert.equal((await request('/api/admin', {}, headers)).status, 403);
  const db = new DatabaseSync(path.join(root, 'data', 'fitlog.sqlite'));
  let workout;
  try {
    workout = db.prepare("SELECT id FROM workouts WHERE id NOT LIKE 'session-%' LIMIT 1").get();
    db.prepare("INSERT INTO account_access(user_id,status) VALUES (?, 'admin')").run(
      JSON.parse(reg.text).user.id,
    );
  } finally {
    db.close();
  }
  assert.equal((await request('/api/admin', {}, { Cookie: cookie, Origin: origin })).status, 403);
  assert.equal((await request('/api/admin', {}, headers)).status, 400); // passed authorization, invalid action
  const change = { action: 'workout', id: workout.id, visible: false };
  assert.equal(
    (await request('/api/admin', change, { ...headers, Origin: 'http://example.org' })).status,
    403,
  );
  assert.equal((await request('/api/admin', change, headers)).status, 200);
  const login = await request('/api/login', account, { Origin: origin });
  assert.equal(login.status, 200);
  const other = { Cookie: login.headers['set-cookie'][0].split(';')[0] };
  assert.equal((await request('/api/logout', {}, other)).status, 200);
  assert.equal((await request('/api/admin', undefined, other, 'GET')).status, 401);
  now += 604800000 - 1;
  assert.equal((await request('/api/admin', undefined, headers, 'GET')).status, 200);
  now++;
  assert.equal((await request('/api/admin', undefined, headers, 'GET')).status, 401);
});

test('separate per-address limits reset after a minute', async () => {
  now += 60000;
  for (const [url, limit] of [
    ['/api/login', 10],
    ['/api/register', 5],
  ]) {
    const data = { ...account, email: 'limit@example.org' };
    for (let i = 0; i < limit; i++) {
      const res = await request(
        url,
        url.endsWith('login') ? { ...data, email: 'attempt' + i + '@example.org' } : data,
      );
      assert.equal(res.status, url.endsWith('login') ? 401 : i ? 409 : 201);
    }
    const res = await request(url, data);
    assert.equal(res.status, 429);
    assert.equal(res.headers['retry-after'], '60');
  }
  now += 60000;
  assert.equal((await request('/api/login', account)).status, 200);
});

test('only the owner can delete an individual workout log', async () => {
  now += 60000;
  const owner = await request('/api/register', { ...account, email: 'owner@example.org' });
  const headers = { Cookie: owner.headers['set-cookie'][0].split(';')[0], Origin: origin };
  const other = await request('/api/login', account);
  const stranger = { Cookie: other.headers['set-cookie'][0].split(';')[0], Origin: origin };
  const entry = JSON.parse((await request('/api/logs', { workoutId: 'pushups' }, headers)).text);
  assert.ok(entry.id);
  const path = '/api/logs/' + entry.id;
  assert.equal((await request(path, undefined, {}, 'DELETE')).status, 401);
  assert.equal((await request(path, undefined, stranger, 'DELETE')).status, 404);
  assert.equal(
    (await request(path, undefined, { ...headers, Origin: 'https://example.org' }, 'DELETE')).status,
    403,
  );
  assert.equal((await request('/api/logs/-1', undefined, headers, 'DELETE')).status, 400);
  const logs = async () => JSON.parse((await request('/api/logs', undefined, headers, 'GET')).text).allLogs;
  assert.equal((await logs()).length, 1);
  assert.equal((await request(path, undefined, headers, 'DELETE')).status, 200);
  assert.equal((await request(path, undefined, headers, 'DELETE')).status, 404);
  assert.deepEqual(await logs(), []);
});

// # Meal API — verify changes against a real temporary user and database.
test('intake follows preferences, caps portions and reports missing deletions', async () => {
  now += 60000;
  const owner = await request('/api/register', { ...account, email: 'meals@example.org' });
  const headers = { Cookie: owner.headers['set-cookie'][0].split(';')[0], Origin: origin };
  async function call(route, method, body, status = 200) {
    const options = { ...headers };
    if (body) options['Content-Length'] = Buffer.byteLength(JSON.stringify(body));
    const response = await request('/api/' + route, body, options, method);
    assert.equal(response.status, status, response.text.slice(0, 120));
    return JSON.parse(response.text);
  }
  const prefs = { dailyCalories: 2300, goal: 'maintain', diet: 'non-vegetarian', avoid: [] };
  await call('preferences', 'PUT', prefs);
  const menu = await call('meal-plan', 'GET');
  assert.ok(!menu.todayOptions && menu.todayOrder.length === 4);
  const lunches = new Set();
  let day = menu;
  for (let i = 0; i < 3; i++) {
    lunches.add(day.week[0][1].id);
    const query = new URLSearchParams();
    for (const dish of day.week[0]) query.append('previous', dish.id);
    day = await call('meal-plan?' + query, 'POST');
  }
  assert.equal(lunches.size, 3);
  await call(
    'plan-edit',
    'PUT',
    {
      date: day.activity.dates[0],
      slot: 0,
      id: day.week[0][0].id,
      portions: 6.1,
    },
    400,
  );
  assert.equal((await call('intake', 'GET')).target, 2300);
  await call('preferences', 'PUT', { ...prefs, dailyCalories: 1850 });
  assert.equal((await call('intake', 'GET')).target, 1850);
  await call('intake', 'POST', { meal: 'chickpea-bowl', portions: 6.01 }, 400);
  await call('intake', 'POST', { name: 'Snack', kcal: 200, portions: 7 }, 400);
  const log = await call('intake', 'POST', { meal: 'chickpea-bowl', portions: 6 });
  const entry = { id: log.entries[0].id };
  await call('intake', 'DELETE', entry);
  await call('intake', 'DELETE', entry, 404);
});

// # Rep API — use the actual public catalogue without sending a blank RPE.
test('weight-only requests work with omitted effort through the HTTP route', async () => {
  now += 60000;
  const owner = await request('/api/register', { ...account, email: 'reps@example.org' });
  const headers = { Cookie: owner.headers['set-cookie'][0].split(';')[0], Origin: origin };
  const predict = (body) => request('/api/model/predict', body, headers);
  const exercise = 'Bicep Curl (Cable)';
  const result = await predict({ exercise, weight: 10 });
  assert.equal(result.status, 200);
  assert.equal(JSON.parse(result.text).weightOnly, true);
  assert.equal((await predict({ exercise, weight: 10, rpe: 11 })).status, 400);
  const curl = await predict({ exercise: 'Bicep Curl (Dumbbell)', weight: 5 });
  assert.equal(curl.status, 200);
  assert.equal(JSON.parse(curl.text).estimatedReps, 10);
  assert.equal(JSON.parse(curl.text).neighborsUsed, 3);
  const rated = await predict({ exercise: 'Leg Extension (Machine)', weight: 100, rpe: 10 });
  assert.equal(rated.status, 200);
  assert.equal(JSON.parse(rated.text).recencyWeighted, true);
});

// # Live API — a rejected update must leave the last saved training goal intact.
test('training days persist across reads and reject invalid replacements', async () => {
  now += 60000;
  const member = await request('/api/register', { ...account, email: 'goals@example.org' });
  const headers = { Cookie: member.headers['set-cookie'][0].split(';')[0], Origin: origin };
  const save = (days) =>
    request(
      '/api/training',
      {
        days,
        gear: [],
        place: 'home',
        level: 'beginner',
        fatigue: 'fresh',
      },
      headers,
      'PUT',
    );
  const read = async () => JSON.parse((await request('/api/training', undefined, headers, 'GET')).text);
  for (const days of [2, 3, 4, 5, 6]) {
    assert.equal((await save(days)).status, 200);
    assert.equal((await read()).settings.days, days);
  }
  for (const days of [1, 7, 3.5, '5']) assert.equal((await save(days)).status, 400);
  assert.equal((await read()).settings.days, 6);
});

// # Live API — deleting by ID must also match the current account and day.
test('intake deletion cannot cross accounts or dates', async () => {
  now += 60000;
  async function register(email) {
    const res = await request('/api/register', { ...account, email });
    assert.equal(res.status, 201);
    return { Cookie: res.headers['set-cookie'][0].split(';')[0], Origin: origin };
  }
  const owner = await register('owner-food@example.org');
  const other = await register('other-food@example.org');
  const added = await request('/api/intake', { name: 'Lunch', kcal: 450 }, owner);
  const { id } = JSON.parse(added.text).entries[0];
  const body = JSON.stringify({ id });
  const remove = (headers, query = '') =>
    request('/api/intake' + query, body, { ...headers, 'Content-Length': Buffer.byteLength(body) }, 'DELETE');
  assert.equal((await remove(other)).status, 404);
  assert.equal((await remove(owner, '?day=2001-01-01')).status, 404);
  const current = await request('/api/intake', undefined, owner, 'GET');
  assert.equal(JSON.parse(current.text).entries[0].id, id);
  assert.equal((await remove(owner)).status, 200);
});

// # A stale tab retrying a deletion must never remove a newer food entry.
test('repeated intake deletion protects a replacement meal on the same date', async () => {
  now += 60000;
  const owner = await request('/api/register', { ...account, email: 'tabs@example.org' });
  const headers = { Cookie: owner.headers['set-cookie'][0].split(';')[0], Origin: origin };
  const add = async (name) =>
    JSON.parse((await request('/api/intake', { name, kcal: 150 }, headers)).text).entries[0];
  const first = await add('Food A');
  const body = JSON.stringify({ id: first.id });
  const remove = () =>
    request('/api/intake', body, { ...headers, 'Content-Length': Buffer.byteLength(body) }, 'DELETE');
  assert.equal((await remove()).status, 200);
  const second = await add('Food B');
  assert.notEqual(first.id, second.id);
  assert.equal((await remove()).status, 404);
  const current = await request('/api/intake', undefined, headers, 'GET');
  assert.deepEqual(JSON.parse(current.text).entries, [second]);
});

// # Catalogue — validate every instruction sent to the exercise library.
test('all library exercises include usable instructions', async () => {
  now += 60000;
  const owner = await request('/api/register', { ...account, email: 'catalogue@example.org' });
  const headers = { Cookie: owner.headers['set-cookie'][0].split(';')[0] };
  const res = await request('/api/library', undefined, headers, 'GET');
  assert.equal(res.status, 200);
  const { exercises } = JSON.parse(res.text);
  assert.ok(exercises.length >= 887);
  for (const item of exercises) {
    assert.ok(Array.isArray(item.instructions) && item.instructions.length, item.name);
    assert.ok(
      item.instructions.every((step) => typeof step === 'string' && step.trim()),
      item.name,
    );
  }
});

// # Offline assets — serve only the bundled fonts and prevent remote dependencies.
test('the login and dashboard load local fonts only', async () => {
  for (const page of ['/login.html', '/index.html']) {
    const res = await request(page, undefined, {}, 'GET');
    assert.doesNotMatch(res.text, /fonts\.(googleapis|gstatic)\.com/);
    assert.match(res.headers['content-security-policy'], /font-src 'self';/);
  }
  for (const font of ['dm-sans', 'manrope']) {
    const res = await request('/' + font + '.woff2', undefined, {}, 'GET');
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'font/woff2');
    assert.equal(res.text.slice(0, 4), 'wOF2');
  }
});
