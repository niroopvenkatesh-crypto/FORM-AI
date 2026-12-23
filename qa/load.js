// Exercise concurrent requests in a disposable copy, without real member records.
'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { once } = require('node:events'),
  assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'form-load-'));
  let server;
  try {
    for (const name of ['backend', 'data', 'frontend', 'server.js'])
      fs.cpSync(path.join(__dirname, '..', name), path.join(root, name), {
        recursive: true,
        filter: (f) => !f.includes('.sqlite'),
      });
    server = require(path.join(root, 'server.js')).server;
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const timings = [];
    async function call(route, cookie, body, method = body ? 'POST' : 'GET', measure = false) {
      const t = performance.now();
      const response = await fetch(origin + '/api/' + route, {
        method,
        headers: { origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      assert.ok(response.ok, route + ' ' + response.status + ' ' + result.error);
      if (measure) timings.push(performance.now() - t);
      return { result, cookie: response.headers.get('set-cookie')?.split(';')[0] };
    }
    const users = [];
    for (let i = 0; i < 5; i++) {
      const { cookie } = await call('register', null, {
        email: 'member' + i + '@example.org',
        password: 'sample-password',
        name: 'Member ' + i,
      });
      await call('training', cookie, { gear: [], level: 'beginner', place: 'home', fatigue: 'fresh' }, 'PUT');
      const reps = 6 + i;
      await call('training', cookie, {
        exercise: 'Pushups',
        feedback: 'right',
        kcal: 1,
        minutes: 3,
        sets: Array(3).fill({ rpe: 7, kg: 0, reps }),
      });
      users.push({ cookie, reps });
    }
    const start = performance.now();
    for (let round = 0; round < 10; round++) {
      await Promise.all(
        users.flatMap(({ cookie, reps }) => [
          call(
            'model/predict',
            cookie,
            { exercise: 'Pushups · personal', weight: 0, rpe: 7 },
            'POST',
            true,
          ).then(({ result }) => assert.equal(result.estimatedReps, reps)),
          call(round % 2 ? 'model' : 'meal-plan', cookie, undefined, 'GET', true).then(({ result }) =>
            round % 2 ? assert.equal(result.personal, 3) : assert.equal(result.week.length, 7),
          ),
        ]),
      );
    }
    timings.sort((a, b) => a - b);
    console.log({
      users: users.length,
      requests: timings.length,
      concurrency: 10,
      elapsedMs: Math.round(performance.now() - start),
      medianMs: Math.round(timings[49]),
      p95Ms: Math.round(timings[94]),
    });
  } finally {
    if (server?.listening) {
      server.close();
      server.closeAllConnections();
      await once(server, 'close');
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
