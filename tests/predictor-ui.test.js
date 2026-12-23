// # Browser script checks with lightweight DOM substitutes.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { buildModel } = require('../backend/models/model');
const { expandPredictor } = require('../backend/models/rep-library');
const script = (name) => fs.readFileSync(path.join(__dirname, '../frontend/scripts', name), 'utf8');

test('blank steps use alternate instructions or leave no list', () => {
  const source = script('training.js');
  const steps = vm.runInNewContext(
    source.slice(0, source.indexOf('// # Workout planner — isolate')) + '\nexerciseSteps',
  );
  assert.deepEqual([...steps({ steps: [], instructions: ['Start', ' ', 'Finish'] })], ['Start', 'Finish']);
  assert.deepEqual([...steps({ steps: ['First'], instructions: ['Other'] })], ['First']);
  assert.equal(steps({ steps: [] }).length, 0);
  assert.equal(steps({ steps: null, instructions: 'Move slowly' })[0], 'Move slowly');
});

test('changing the load toggles RPE, omits hidden input and reports fallback', async () => {
  const model = expandPredictor(buildModel([]), require('../data/rep-logs.json'));
  const row = {};
  const nodes = {};
  const get = (id) => (nodes[id] ??= { value: '', closest: () => row, append() {}, replaceChildren() {} });
  get('ml-exercise').value = 'Bicep Curl (Dumbbell)';
  let body;
  const api = async (url, opts) => {
    if (!opts) return model;
    body = JSON.parse(opts.body);
    return model.predict(body.exercise, body.weight, body.rpe);
  };
  const env = {
    api,
    window: { addEventListener() {} },
    document: { getElementById: get, createElement: () => ({}) },
  };
  vm.runInNewContext(script('predictor.js'), env);
  await new Promise((resolve) => setImmediate(resolve));
  const weight = get('ml-weight'),
    rpe = get('ml-rpe');
  const submit = () => get('predict-form').onsubmit({ preventDefault() {} });
  weight.value = '5';
  weight.oninput();
  assert.ok(row.hidden && rpe.disabled);
  await submit();
  assert.equal('rpe' in body, false);
  assert.match(get('ml-result').textContent, /10/);
  weight.value = '10';
  weight.oninput();
  assert.ok(!row.hidden && rpe.required);
  rpe.value = '1';
  await submit();
  assert.match(get('ml-detail').textContent, /RPE was not used/);
  rpe.value = '9';
  await submit();
  assert.match(get('ml-detail').textContent, /Blends/);
});

// # A late error cannot clear a new prediction or enable a pending request.
test('stale prediction failures and profile changes invalidate outstanding responses', async () => {
  const nodes = {},
    events = {},
    pending = [];
  const get = (id) => (nodes[id] ??= { value: '', closest: () => ({}), append() {}, replaceChildren() {} });
  get('ml-exercise').value = 'Press';
  const api = async (url, opts) =>
    opts
      ? new Promise((resolve, reject) => pending.push({ resolve, reject }))
      : { personal: 3, records: 3, exercises: [{ name: 'Press', maxWeight: 40 }] };
  vm.runInNewContext(script('predictor.js'), {
    api,
    window: {
      addEventListener(key, fn) {
        events[key] = fn;
      },
    },
    document: { getElementById: get, createElement: () => ({}) },
  });
  await new Promise((resolve) => setImmediate(resolve));
  const submit = () => get('predict-form').onsubmit({ preventDefault() {} });
  const first = submit();
  get('ml-rpe').oninput();
  const second = submit();
  pending[0].reject(new Error('Old request failed'));
  await first;
  assert.equal(get('predict-button').disabled, true);
  assert.doesNotMatch(get('ml-detail').textContent, /Old request failed/);
  events['fitness-profile-saved']();
  pending[1].resolve({ estimatedReps: 12 });
  await second;
  assert.equal(get('ml-result').textContent, '—');
  assert.match(get('ml-detail').textContent, /Profile updated/);
  assert.equal(get('predict-button').disabled, false);
});
