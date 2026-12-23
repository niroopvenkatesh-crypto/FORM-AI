// # Live browser regression checks — use a disposable server and a fresh profile.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { chromium } = require('playwright');

async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'form-ui-'));
  let browser, server;
  try {
    for (const part of ['server.js', 'backend', 'data', 'frontend']) {
      fs.cpSync(path.join(__dirname, '..', part), path.join(root, part), {
        recursive: true,
        filter: (file) => !file.includes('.sqlite'),
      });
    }
    server = require(path.join(root, 'server.js')).server;
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({
      headless: true,
      ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    });
    console.log('Chrome', browser.version());
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    p.setDefaultTimeout(30000);
    const errors = [];
    // # A local demo should have no external page dependencies.
    p.on('request', (request) => {
      if (new URL(request.url()).origin !== url) errors.push('External asset ' + request.url());
    });
    p.on('requestfailed', (r) => errors.push(r.url() + ' ' + r.failure().errorText));
    p.on('pageerror', (err) => errors.push(err.message));
    p.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    async function checkFonts() {
      const loaded = await p.evaluate(async () => {
        const fonts = await Promise.all(
          ['DM Sans', 'Manrope'].map((name) => document.fonts.load('700 16px "' + name + '"')),
        );
        return fonts.every((faces) => faces.length && faces.every((face) => face.status === 'loaded'));
      });
      assert.ok(loaded, 'Both bundled fonts should load');
    }
    p.on('response', (res) => {
      if (res.status() >= 400) errors.push(res.url() + ' ' + res.status());
    });
    const find = (selector) => p.locator(selector);
    const nav = (page) => p.click('.nav-link[href="#' + page + '"]');
    const diet = (id) => p.click('[aria-controls="' + id + '"]');
    const waitText = (selector, text) =>
      find(selector).filter({ hasText: text }).first().waitFor({ state: 'attached' });
    const submit = async (selector, endpoint) => {
      const [response] = await Promise.all([
        p.waitForResponse(
          (r) => r.url().startsWith(url + '/api/' + endpoint) && r.request().method() !== 'GET',
        ),
        find(selector).first().click(),
      ]);
      assert.ok(response.ok(), response.url() + ' ' + response.status());
      return response.json();
    };

    // # Sign up through the login screen with a new local account.
    await p.goto(url + '/login.html');
    await checkFonts();
    await p.click('#switch-mode');
    await p.fill('#name', 'Browser Member');
    await p.fill('#email', 'test@example.org');
    await p.fill('#password', 'local-test-only');
    await p.click('#submit-button');
    await p.waitForURL('**/index.html');
    await checkFonts();
    console.log('PASS local login and dashboard fonts');
    await p.click('#later-profile');
    await find('#meal-results .meal-card').first().waitFor({ state: 'attached' });
    await nav('workouts');
    await waitText('#coach-result', 'Choose home');
    await p.selectOption('#place', 'gym');
    await p.selectOption('#training-time', '60');

    // # Progress — check all configured targets and chart scales.
    for (const days of [2, 3, 4, 5, 6]) {
      if (days !== 2) await p.click('#plan-options > summary');
      await p.selectOption('#training-days', String(days));
      await submit('#coach-settings button.primary', 'training');
      await waitText('#weekly-target', 'TARGET · ' + days);
      assert.equal(await find('#chart-scale span').count(), days + 1);
      assert.equal(await find('#chart-grid .grid-line').count(), days);
      assert.equal(await find('#bars .bar-day').count(), 7);
    }
    await p.click('.recovery-summary summary');
    await submit('.recovery-summary button:has-text("Very tired")', 'training');
    await waitText('.recovery-summary', 'Today · Very tired');
    await find('#record-box').waitFor({ state: 'hidden' });
    await submit('.recovery-summary button:has-text("Rested")', 'training');
    await waitText('.recovery-summary', 'Today · Rested');
    console.log('PASS daily recovery check-in and rest override');
    await find('#record-box').waitFor();
    assert.equal(await find('#coach-result ol:empty').count(), 0);
    // # Starting another lift must not transfer the previous exercise's data.
    const record = p.getByRole('button', { name: 'Record sets', exact: true });
    await record.first().click();
    const firstLift = await p.inputValue('#lift');
    await p.fill('#set-rows [name=kg]', '25');
    await p.fill('#set-rows [name=reps]', '12');
    await p.fill('#set-rows [name=rpe]', '8');
    await p.fill('#duration', '12');
    await p.fill('#burn', '85');
    await p.click('#more-sets');
    await p.click('[data-effort=easy]');
    await record.first().click();
    assert.equal(await p.inputValue('#duration'), '12');
    await record.nth(1).click();
    assert.notEqual(await p.inputValue('#lift'), firstLift);
    assert.equal(await find('.set-row').count(), 1);
    assert.equal(await p.inputValue('#set-rows [name=kg]'), '0');
    for (const field of ['#set-rows [name=reps]', '#set-rows [name=rpe]', '#duration', '#burn']) {
      assert.equal(await p.inputValue(field), '');
    }
    assert.equal(await find('[data-effort][aria-pressed=true]').count(), 0);
    await p.fill('#duration', '20');
    await p.selectOption('#lift', firstLift);
    assert.equal(await p.inputValue('#duration'), '');
    console.log('PASS workout draft isolation by card and dropdown');
    const saved = await find('#coach-result').textContent();
    await p.click('#plan-options > summary');
    await p.selectOption('#training-days', '2');
    assert.equal(await find('#coach-result').textContent(), saved);
    await p.click('#discard-workout');
    assert.equal(await p.inputValue('#training-days'), '6');
    await p.selectOption('#tired', 'high');
    await submit('#coach-settings button.primary', 'training');
    await find('#record-box').waitFor({ state: 'hidden' });
    await waitText('.schedule-detail h3', /Recovery|Rest/);
    console.log('PASS registration, targets 2–6, workout discard and recovery');

    // # Log a workout, confirm the percentage and undo the log.
    await p.click('#quick-log > summary');
    await submit('.log-btn', 'logs');
    await nav('progress');
    await waitText('#goal-percent', '17%');
    p.once('dialog', (dialog) => dialog.accept());
    await submit('.delete-log', 'logs/');
    await waitText('#goal-percent', '0%');
    console.log('PASS quick log, progress and deletion');

    // # Diet — keep saved meals during edits and rotate mixed lunches.
    await nav('meals');
    const dishes = find('#meal-results .meal-card h3');
    const before = await dishes.allTextContents();
    assert.equal(before.length, 4);
    await diet('meal-settings');
    await p.fill('#calorie-target', '2200');
    await diet('meal-results');
    assert.deepEqual(await dishes.allTextContents(), before);
    await diet('meal-settings');
    await p.click('#discard-diet');
    await find('#meal-results').waitFor();
    const lunches = new Set();
    for (let i = 0; i < 3; i++) {
      await diet('meal-settings');
      if (!i) {
        await p.selectOption('#diet-select', 'non-vegetarian');
        await p.fill('#calorie-target', '2200');
        await p.click('#avoid-title');
        await p.check('.allergen-list input[value=sesame]');
      }
      await submit('#meal-settings .generate-btn', 'meal-plan');
      await find('#meal-results').waitFor();
      lunches.add(await dishes.nth(1).textContent());
    }
    assert.equal(lunches.size, 3);
    // # Simulate a lost connection for one edit, then retry successfully.
    await find('.edit-meal').first().click();
    const portion = find('.meal-macros span').first();
    const original = await portion.textContent();
    const increase = '.meal-controls button:nth-child(2)';
    const errorStart = errors.length;
    await p.route('**/api/plan-edit', (route) => route.abort('failed'), { times: 1 });
    await find(increase).first().click();
    await waitText('#toast', 'Edit not saved');
    assert.equal(await portion.textContent(), original);
    const failures = errors.splice(errorStart);
    assert.ok(failures.includes(url + '/api/plan-edit net::ERR_FAILED'));
    assert.ok(
      failures.every(
        (e) =>
          e === url + '/api/plan-edit net::ERR_FAILED' || e === 'Failed to load resource: net::ERR_FAILED',
      ),
    );
    await submit(increase, 'plan-edit');
    await waitText('#toast', 'Saved to your week');
    assert.equal(
      parseFloat(await portion.textContent()),
      Math.round((parseFloat(original) + 0.25) * 100) / 100,
    );
    console.log('PASS failed serving change and successful retry');
    await diet('food-log');
    await waitText('#diary', '2200 kcal');
    await p.click('.manual-food summary');
    await p.fill('#log-food [name=name]', 'Test food');
    await p.fill('#log-food [name=kcal]', '150');
    await submit('#log-food button', 'intake');
    await waitText('.food-line', 'Test food');
    await submit('.food-line button', 'intake');
    await find('.food-line').waitFor({ state: 'detached' });
    console.log('PASS diet drafts, regeneration, calorie target and intake deletion');

    // # Verify that the saved exclusion hides the previously missed recipe.
    await nav('library');
    await p.click('#lib-tabs button[value=indb]');
    await p.fill('#lib-query', 'Sesame chickpeas');
    await waitText('#lib-status', 'Hidden matches · sesame');
    assert.equal(await find('#lib-items article').count(), 0);
    await nav('meals');
    await diet('meal-settings');
    await p.uncheck('.allergen-list input[value=sesame]');
    await nav('library');
    await p.fill('#lib-query', 'Sesame chickpeas brittle');
    assert.match(await find('#lib-status').textContent(), /Hidden matches · sesame/);
    assert.equal(await find('#lib-items article').count(), 0);
    await nav('meals');
    await submit('#meal-settings .generate-btn', 'meal-plan');
    await find('#meal-results').waitFor();
    await nav('library');
    await waitText('#lib-items', 'Sesame chickpeas brittle');
    console.log('PASS library exclusions change only on save');

    // # Expand each repaired movement and verify its written steps.
    await p.click('#lib-tabs button[value=exercises]');
    for (const name of [
      'Iron Cross',
      'One-Arm Kettlebell Swings',
      'Push Press',
      'Side Bridge',
      'Side Jackknife',
    ]) {
      await p.fill('#lib-query', name);
      const title = find('#lib-items').getByText(name, { exact: true }).first();
      await title.click();
      const card = find('#lib-items details[open]').first();
      const lines = await card.locator('li').allTextContents();
      assert.ok(lines.length >= 3 && lines.every((line) => line.trim()), name);
      assert.ok(await card.locator('.tutorial-btn').isVisible());
    }
    console.log('PASS instructions for all five formerly empty exercises');

    // # Mixed effort history — verify both prediction paths.
    await nav('predictor');
    await p.selectOption('#ml-exercise', 'Bicep Curl (Dumbbell)');
    await p.fill('#ml-weight', '5');
    assert.ok(await find('#ml-rpe').isHidden());
    const light = await submit('#predict-button', 'model/predict');
    assert.ok(light.weightOnly && light.estimatedReps === 10);
    await waitText('#ml-detail', 'Weight-only');
    await p.fill('#ml-weight', '10');
    await p.fill('#ml-rpe', '9');
    await submit('#predict-button', 'model/predict');
    await waitText('#ml-detail', 'Blends');
    await p.fill('#ml-rpe', '1');
    await submit('#predict-button', 'model/predict');
    await waitText('#ml-detail', 'RPE was not used');
    // # Delay the first response until the second prediction has rendered.
    let release;
    const hold = new Promise((resolve) => {
      release = resolve;
    });
    const endpoint = '**/api/model/predict';
    await p.route(
      endpoint,
      async (route) => {
        const response = await route.fetch();
        await hold;
        await route.fulfill({ response });
      },
      { times: 1 },
    );
    await p.fill('#ml-weight', '5');
    const pending = p.waitForRequest(endpoint);
    await p.click('#predict-button');
    const old = await pending;
    await p.selectOption('#ml-exercise', 'Bicep Curl (Cable)');
    await p.fill('#ml-weight', '20');
    assert.equal(await find('#ml-result').textContent(), '—');
    const latest = await submit('#predict-button', 'model/predict');
    await waitText('#ml-result', String(latest.estimatedReps));
    release();
    await (await old.response()).finished();
    await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.equal(await find('#ml-result').textContent(), '≈ ' + latest.estimatedReps);
    console.log('PASS stale dumbbell response cannot overwrite the cable estimate');
    await p.getByText('Import my past sets', { exact: true }).click();
    await p.setInputFiles('#past-file', {
      name: 'history.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'date,exercise,weight_kg,reps,rpe\n2024-01-01,Pushups,0,10,7\n2024-01-02,Pushups,0,11,7\n2024-01-03,Pushups,0,10,7',
      ),
    });
    await submit('#past-save', 'model/history');
    await waitText('#past-status', '3 imported sets');
    await p.selectOption('#ml-exercise', 'Pushups · personal');
    await p.fill('#ml-weight', '0');
    await p.fill('#ml-rpe', '7');
    const imported = await submit('#predict-button', 'model/predict');
    assert.equal(imported.exerciseRecords, 3);
    p.once('dialog', (dialog) => dialog.accept());
    await submit('#past-clear', 'model/history');
    await waitText('#past-status', '0 imported sets');
    assert.equal(await find('#ml-exercise option[value="Pushups · personal"]').count(), 0);
    console.log('PASS private CSV import, personal estimate and removal');
    await p.click('#security-open');
    await p.getByText('Save a recovery key', { exact: true }).click();
    await p.fill('[data-action=backup] input', 'local-test-only');
    await p.click('[data-action=backup] button');
    await waitText('#security-message', 'Save this');
    const key = (await p.textContent('#security-message')).match(/[a-f0-9]{48}/)[0];
    await p.click('#security-close');
    await p.click('#logout');
    await p.waitForURL('**/login.html');
    await p.click('.recovery-tools summary');
    await p.fill('#reset-form [name=code]', key);
    await p.fill('#reset-form [name=password]', 'recovered-pass-14');
    await p.click('#reset-form button');
    await waitText('#recovery-message', 'Password reset');
    await p.fill('#email', 'test@example.org');
    await p.fill('#password', 'recovered-pass-14');
    await p.click('#submit-button');
    await p.waitForURL('**/index.html');
    await p.waitForLoadState('networkidle');
    if (await p.locator('#later-profile').isVisible()) await p.click('#later-profile');
    await p.click('#security-open');
    await p.getByText('Delete my account', { exact: true }).click();
    await p.fill('[data-action=delete] [name=current]', 'recovered-pass-14');
    await p.fill('[data-action=delete] [name=confirm]', 'DELETE');
    await p.click('[data-action=delete] button');
    await p.waitForURL('**/login.html');
    console.log('PASS offline recovery, new password sign-in and self-service deletion');
    assert.deepEqual(errors, []);
    console.log('PASS weight-only, effort, fallback, logout and local console checks');
  } finally {
    await browser?.close();
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
