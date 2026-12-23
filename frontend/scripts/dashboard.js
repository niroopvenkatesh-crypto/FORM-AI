// # Profile and food log — shared dashboard controls
'use strict';

let savedProfile = null,
  autoMacros = false,
  pendingEdits = Promise.resolve();
// # Find a shared dashboard control by ID
const byId = (id) => document.getElementById(id);

// # Shared controls — create a text element
function ui(parent, type, text, cls = '') {
  const el = document.createElement(type);
  el.className = cls;
  el.textContent = text;
  parent.append(el);
  return el;
}

// # Shared API — submit changes
function send(path, payload, method = 'PUT') {
  return api(path, {
    method,
    body: JSON.stringify(payload),
    keepalive: true,
  });
}

// # Shared controls — run an action once per click
function action(parent, label, run, cls = 'minor') {
  const b = ui(parent, 'button', label, cls);
  b.type = 'button';
  // # Disable the button until its action finishes
  b.onclick = async () => {
    b.disabled = true;
    try {
      await run(b);
    } catch (e) {
      showToast(e.message);
    } finally {
      b.disabled = false;
    }
  };
  return b;
}

// # Meal planner — queue edits in order
function saveSlot(data, slot, m) {
  const body = {
    slot,
    date: data.activity.dates[data.dayIndex],
    id: m.id,
    portions: m.portions,
  };
  // # Send edits in sequence so later changes win
  const request = pendingEdits.then(() => send('/api/plan-edit', body));
  // Keep the queue usable after a failure. The editor handles this request's error.
  pendingEdits = request.catch(() => {});
  return request;
}

// # Meal planner — rate meals and record intake
function mealActions(card, m, data, quick) {
  const row = ui(card, 'div', '', 'feedback-row');
  const rate = ui(row, 'select', '');
  rate.setAttribute('aria-label', 'Rate ' + m.name);
  // # Build the five-point meal rating menu
  ['Rate meal', '1 · Dislike', '2 · Less often', '3 · Neutral', '4 · Like', '5 · Love'].forEach((v, i) =>
    rate.add(new Option(v, i)),
  );
  rate.value = data.preferences.ratings[m.id] || 0;
  // # Save the new rating for this member
  rate.onchange = async () => {
    rate.disabled = true;
    try {
      data.preferences.ratings = (
        await send('/api/rating', {
          id: m.id,
          stars: +rate.value,
        })
      ).ratings;
      showToast('Preference updated for your next plan');
    } catch (e) {
      rate.value = data.preferences.ratings[m.id] || 0;
      showToast(e.message);
    } finally {
      rate.disabled = false;
    }
  };
  // # Log a planned portion only for today
  if (data.dayIndex === 0)
    action(quick, 'Log eaten', async () => {
      byId('intake-date').value = data.activity.dates[0];
      await intake(
        {
          meal: m.id,
          portions: m.portions,
        },
        'POST',
      );
      showToast('Added ' + m.calories + ' kcal to today’s log');
    });
}

// # Macro goals — convert calorie shares into grams
function calculateMacros() {
  const target = updateEnergy();
  const goal = byId('goal-select').value;
  const pct = goal === 'maintain' ? 20 : 25;
  for (const [key, value] of Object.entries({
    protein: (target * pct) / 400,
    carbs: (target * (70 - pct)) / 400,
    fat: (target * 0.3) / 9,
  })) {
    byId('target-' + key).value = Math.round(value);
  }
  byId('auto-macros').textContent = 'Auto · ' + pct + '% P / ' + (70 - pct) + '% C / 30% F';
}

// # Fitness profile — apply the estimate to meal settings
function useProfile() {
  if (!savedProfile?.estimate) {
    byId('my-profile').open = true;
    location.hash = 'overview';
    showToast('Select an energy equation in your profile.');
    return;
  }
  byId('goal-select').value = savedProfile.goal === 'recomp' ? 'maintain' : savedProfile.goal;
  byId('energy-mode').value = 'maintenance';
  byId('calorie-target').value = savedProfile.estimate;
  autoMacros = true;
  byId('energy-mode').dispatchEvent(
    new Event('input', {
      bubbles: true,
    }),
  );
  showDietView('meal-settings');
  location.hash = 'meals';
  showToast('Check targets, then generate your week.');
}

// # Fitness profile — display saved answers
function showProfile(p) {
  savedProfile = p;
  if (!p) {
    startProfile();
    return;
  }
  const f = byId('profile-form');
  f.elements.activity.required = p.sex !== 'manual';
  for (const key of Object.keys(p))
    if (f.elements.namedItem(key)) f.elements.namedItem(key).value = p[key] ?? '';
  byId('profile-status').textContent =
    p.weight +
    ' kg · ' +
    {
      gain: 'Muscle gain',
      lose: 'Fat loss',
      maintain: 'Maintain',
      recomp: 'Recomposition',
    }[p.goal] +
    (p.sport ? ' · ' + p.sport : '');
  const box = byId('estimate');
  box.replaceChildren();
  if (p.estimate) {
    ui(box, 'strong', 'Estimated maintenance · ' + p.estimate.toLocaleString() + ' kcal/day');
    action(box, 'Apply to meal planner', useProfile);
  } else ui(box, 'strong', 'Manual calories selected. Enter a target in Meal planner.');
}

// # Food log — total recorded meals
async function intake(body, method) {
  const date = byId('intake-date'),
    query = date.value ? '?day=' + date.value : '';
  const { day, today, entries, target } = await (body
    ? send('/api/intake' + query, body, method)
    : api('/api/intake' + query));
  date.max = today;
  date.value = day;
  const box = byId('diary');
  box.replaceChildren();
  // # Sum consumed nutrients and round the result
  const sum = (k) => Math.round(entries.reduce((n, r) => n + (r[k] || 0), 0));
  const k = sum('kcal'),
    left = target - k;
  const metrics = ui(box, 'div', '', 'training-stats');
  for (const [label, value] of [
    ['Eaten', k],
    ['Target', target],
    [left < 0 ? 'Over target' : 'Remaining', Math.abs(left)],
  ]) {
    const part = ui(metrics, 'div', '');
    ui(part, 'small', label);
    ui(part, 'b', value + ' kcal');
  }
  const bar = ui(box, 'progress', '');
  bar.max = target;
  bar.value = Math.min(k, target);
  bar.setAttribute('aria-label', 'Calories logged');
  // # Display totals and the foods behind them
  ui(
    box,
    'p',
    'Logged macros · ' +
      sum('protein') +
      ' g protein · ' +
      sum('carbs') +
      ' g carbs · ' +
      sum('fat') +
      ' g fat' +
      (entries.some((e) => [e.protein, e.carbs, e.fat].includes(null)) ? ' · Incomplete values' : ''),
  );
  if (!entries.length) ui(box, 'p', 'Use Log eaten on today’s meals, or add food below.');
  for (const item of entries) {
    const line = ui(box, 'div', '', 'food-line');
    ui(line, 'span', item.name);
    ui(line, 'b', item.kcal + ' kcal');
    // # Remove the selected intake record
    action(line, 'Remove', () =>
      intake(
        {
          id: item.id,
        },
        'DELETE',
      ),
    );
  }
}

// # Meal history — current and archived plans
let archiveVersion = 0;
async function archives(cursor = '', previous = null) {
  const version = ++archiveVersion;
  await pendingEdits;
  const { active, archive, next } = await api('/api/archive' + (cursor ? '?' + cursor : ''));
  if (version !== archiveVersion) return;
  const box = byId('archives');
  if (previous) previous.remove();
  else box.replaceChildren();
  // # Create an expandable summary for a saved day
  const print = (parent, day) => {
    const row = ui(parent, 'details', '');
    // # Calculate calories across the day’s meals
    ui(row, 'summary', day.date + ' · ' + day.meals.reduce((a, m) => a + m.kcal, 0) + ' kcal');
    // # List the saved dish names and serving counts
    day.meals.forEach((m) => ui(row, 'p', m.name + ' × ' + m.portions + ' · ' + m.kcal + ' kcal'));
  };
  if (!cursor) ui(box, 'p', 'Saved dates · Past selections may differ from current dietary exclusions.');
  // # Show the current week first
  active.forEach((d) => print(box, d));
  for (const a of archive) {
    const set = ui(box, 'details', '');
    ui(set, 'summary', 'Previous plan · ' + a.created);
    // # Display each day in an archived week
    a.days.forEach((d) => print(set, d));
  }
  if (next) {
    const more = ui(box, 'button', 'Load older plans', 'filter');
    more.type = 'button';
    more.onclick = async () => {
      more.disabled = true;
      try {
        await archives(next, more);
      } catch (e) {
        showToast(e.message);
        more.disabled = false;
      }
    };
  }
}

// # First visit — show profile setup
function startProfile() {
  const dialog = byId('welcome-profile'),
    form = byId('profile-form');
  byId('intro-fields').append(form);
  // Only the dashboard's optional energy calculator needs these answers.
  form.elements.sex.value = 'manual';
  form.elements.activity.required = false;
  byId('save-profile').textContent = 'Continue to dashboard →';
  dialog.showModal();
  form.elements.age.focus();
}

// # First visit — return the form to the dashboard
function finishIntro() {
  const dialog = byId('welcome-profile');
  if (!dialog.open) return;
  dialog.close();
  const form = byId('profile-form');
  byId('my-profile').querySelector('summary').after(form);
  byId('save-profile').textContent = 'Save profile';
  byId('my-profile').querySelector('summary').focus({
    preventScroll: true,
  });
}

// # Fitness profile — connect forms and controls
async function personalInit() {
  const form = byId('profile-form'),
    dialog = byId('welcome-profile');
  const save = byId('save-profile'),
    later = byId('later-profile');
  // # Require activity only when estimating energy
  form.elements.sex.onchange = () => {
    form.elements.activity.required = form.elements.sex.value !== 'manual';
  };
  // # Skip the optional sport field
  byId('skip-sport').onclick = () => {
    form.elements.sport.value = '';
    save.focus();
  };
  later.onclick = finishIntro;
  // # Return the profile form when Escape closes setup
  dialog.oncancel = (e) => {
    e.preventDefault();
    if (!save.disabled) finishIntro();
  };
  // # Profile form — convert input text to numbers before saving
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    const data = Object.fromEntries(new FormData(form));
    for (const k of ['age', 'weight', 'height']) data[k] = Number(data[k]);
    data.activity = data.activity === '' ? null : Number(data.activity);
    data.sport = data.sport.trim();
    save.disabled = later.disabled = true;
    byId('intro-error').textContent = '';
    try {
      showProfile((await send('/api/profile', data)).profile);
      finishIntro();
      window.dispatchEvent(new Event('fitness-profile-saved'));
      showToast('Profile saved');
    } catch (err) {
      if (dialog.open) byId('intro-error').textContent = err.message;
      else showToast(err.message);
    } finally {
      save.disabled = later.disabled = false;
    }
  };
  byId('apply-profile').onclick = useProfile;
  // # Calculate macro targets automatically
  byId('auto-macros').onclick = () => {
    autoMacros = true;
    byId('goal-select').dispatchEvent(
      new Event('input', {
        bubbles: true,
      }),
    );
  };
  // # Switch to manual targets after a direct edit
  document.querySelector('.macro-inputs').oninput = () => {
    autoMacros = false;
    byId('auto-macros').textContent = 'Calculate macro targets';
  };
  // # Refresh intake for the selected date
  byId('intake-date').onchange = () => intake().catch((e) => showToast(e.message));

  // # Food log — record a custom entry
  byId('log-food').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const b = Object.fromEntries(new FormData(f));
    for (const k of ['kcal', 'protein', 'carbs', 'fat']) b[k] = b[k] ? Number(b[k]) : null;
    const btn = f.querySelector('button');
    btn.disabled = true;
    try {
      await intake(b, 'POST');
      f.reset();
    } catch (e) {
      showToast(e.message);
    } finally {
      btn.disabled = false;
    }
  };
  showProfile((await api('/api/profile')).profile);
  await intake();
}
