// # Meal planner — day selection, meal cards and preferences

// # Meal planner — restore saved settings
function applyPreferences(p) {
  for (const k of ['protein', 'carbs', 'fat'])
    document.getElementById('target-' + k).value = p.targets?.[k] ?? '';
  document.querySelector('#goal-select').value = p.goal;
  document.querySelector('#diet-select').value = p.diet;
  restoreEnergy(p);
  // # Restore the member’s ingredient exclusions
  document.querySelectorAll('.allergen-list input').forEach((x) => (x.checked = p.avoid.includes(x.value)));
  publishExclusions(p.avoid);
}

// # Library filters reflect only the preferences confirmed by the server.
let savedExclusions = null;
function publishExclusions(avoid) {
  savedExclusions = [...avoid];
  document.dispatchEvent(new Event('filters-ready'));
}

// # Meal planner — show recent training activity
function activityPanel(results, data, add) {
  const a = data.activity,
    today = a.days[6];
  const panel = add(results, 'section', 'training-panel');
  const top = add(panel, 'div', 'training-head');
  add(top, 'b', '', 'Today’s workouts');
  const link = add(top, 'a', '', 'Log workout ↗');
  link.href = '#workouts';
  const metrics = add(panel, 'div', 'training-stats');
  // # Total the calories in today’s plan
  const planned = data.week[0].reduce((n, m) => n + m.calories, 0);
  for (const [title, value] of [
    ['Estimated burn', today.calories],
    ['Meals planned', planned],
    ['Daily target', data.preferences.dailyCalories],
  ]) {
    const col = add(metrics, 'div', '');
    add(col, 'small', '', title);
    add(col, 'b', '', value.toLocaleString() + ' kcal');
  }
  // # Meal ranking — explain how today’s activity affected the choices
  const text =
    a.strength && a.cardio
      ? 'Strength and cardio · Today’s meal ranking balances protein and carbs using each activity’s share of estimated burn.'
      : a.strength || (!a.cardio && a.strengthLogged)
        ? 'Strength · Today’s ranking favours higher protein per calorie.'
        : a.cardio
          ? 'Cardio · Today’s ranking favours higher carbs per calorie.'
          : today.items.length
            ? 'No reported strength or cardio calories. Your usual preferences apply.'
            : 'No sessions logged today. Your usual meal preferences apply.';
  add(panel, 'p', 'training-focus', text);
  add(
    panel,
    'small',
    '',
    'Burn includes quick-log estimates and values you enter. Unreported burn is excluded. Your target stays unchanged. Planned meals are not an intake log.',
  );
  const history = add(panel, 'details', 'training-history');
  history.open = Boolean(data.historyOpen);
  // # Remember whether the activity history was expanded
  history.ontoggle = () => {
    data.historyOpen = history.open;
  };
  add(
    history,
    'summary',
    '',
    `Last 7 days · ${a.sessions} session${a.sessions === 1 ? '' : 's'} · ~${a.calories} kcal burned`,
  );
  for (const d of a.days.slice().reverse()) {
    const row = add(history, 'div', 'training-row');
    add(
      row,
      'b',
      '',
      d === today
        ? 'Today'
        : new Date(d.date + 'T12:00:00').toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
          }),
    );
    // # List exercise names for this date
    add(row, 'span', '', d.items.map((w) => w.name).join(', ') || 'No sessions');
    add(row, 'span', '', d.minutes + ' min · ' + d.calories + ' kcal');
  }
}

// # Ingredient exclusions — show warnings
function addScreening(card, review) {
  const panel = document.createElement('details');
  panel.className = 'screening';
  const label = document.createElement('summary');
  const flags = review.flags;
  label.textContent = flags.length ? 'Check · ' + flags.join(', ') : 'No match found · verify ingredients';
  panel.append(label);
  for (const [title, entries] of [
    ['Ingredient match', review.matched],
    ['Possible source', review.check],
  ]) {
    for (const [group, why] of Object.entries(entries)) {
      const line = document.createElement('p');
      line.textContent = title + ' · ' + group + ' — ' + why;
      panel.append(line);
    }
  }
  const note = document.createElement('p');
  note.textContent =
    'Based on available recipe details or food names only. Check the full label and ask about cross-contact.';
  panel.append(note);
  card.append(panel);
}
let currentDay,
  requestNumber = 0;

// # Meal planner — render the selected day
function renderPlan(data) {
  const { preferences, plan } = data;
  const options = data.dayIndex === 0 ? data.todayOptions : data.options;
  const results = document.querySelector('#meal-results');
  // # Sum one nutrient across the selected day
  const sum = (key) => plan.reduce((n, m) => n + m[key], 0);
  const delta = sum('calories') - preferences.dailyCalories;
  const note = {
    lose: 'Fat loss · ranked by protein per calorie',
    gain: 'Muscle gain · ranked by protein per original serving',
    maintain: 'Maintain · ranked by closeness to each meal’s calorie share',
  };
  results.replaceChildren();

  // # Meal planner — create a display element
  function add(parent, tag, cls, text) {
    const node = document.createElement(tag);
    node.className = cls;
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
  }
  // # Overview — today's total stays fixed when previewing another day
  const today = data.week[0];
  // # Calculate today’s planned calories for Overview
  const kcal = today.reduce((total, meal) => total + meal.calories, 0);
  document.getElementById('today-meals').textContent =
    today.length + ' meals · ' + kcal.toLocaleString() + ' kcal';
  const selected = data.dayIndex;

  // # Meal planner — choose a day
  const days = add(results, 'div', 'week-days');
  // # Build one date button per planned day
  data.week.forEach((meals, index) => {
    const date = new Date(data.activity.dates[index] + 'T12:00:00');
    const btn = add(days, 'button', '');
    add(
      btn,
      'span',
      '',
      index === 0
        ? 'Today'
        : date.toLocaleDateString('en-GB', {
            weekday: 'short',
          }),
    );
    add(btn, 'b', '', date.getDate());
    btn.setAttribute(
      'aria-label',
      date.toLocaleDateString('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    );
    btn.setAttribute('aria-pressed', String(index === selected));
    // # Switch the visible day and restore keyboard focus
    btn.onclick = () => {
      data.dayIndex = index;
      data.plan = meals;
      data.openMeal = null;
      renderPlan(data);
      results.querySelector('.week-days [aria-pressed=true]').focus({
        preventScroll: true,
      });
    };
  });

  // # Meal planner — calories and macros
  const summary = add(results, 'div', 'day-summary');
  summary.setAttribute('aria-live', 'polite');
  const energy = add(summary, 'div', 'planned-energy');
  const date = new Date(data.activity.dates[selected] + 'T12:00:00');
  add(
    energy,
    'span',
    '',
    date.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
    }) + ' · Planned',
  );
  add(energy, 'strong', '', sum('calories').toLocaleString() + ' kcal');
  add(
    energy,
    'small',
    '',
    'Target ' +
      preferences.dailyCalories.toLocaleString() +
      ' · ' +
      (delta === 0 ? 'On target' : Math.abs(delta) + (delta > 0 ? ' over' : ' under')),
  );
  for (const key of ['protein', 'carbs', 'fat']) {
    const metric = add(summary, 'div', 'planned-macro');
    add(metric, 'span', '', key[0].toUpperCase() + key.slice(1));
    add(metric, 'strong', '', sum(key) + ' g');
    if (preferences.targets[key]) add(metric, 'small', '', 'Goal ' + preferences.targets[key] + ' g');
  }
  const info = add(results, 'details', 'plan-context');
  info.open = Boolean(data.infoOpen);
  // # Remember the explanation panel across redraws
  info.ontoggle = () => {
    data.infoOpen = info.open;
  };
  add(info, 'summary', '', 'How your plan was chosen');
  // # Average daily energy over the week
  const average = Math.round(data.week.flat().reduce((n, m) => n + m.calories, 0) / 7);
  add(
    info,
    'p',
    'plan-note',
    'Weekly average · ' + average + ' kcal per day. Meal values are estimates for planning only.',
  );
  activityPanel(info, data, add);
  const personalised = preferences.favourites.length || Object.keys(preferences.targets).length;
  add(
    info,
    'p',
    'plan-note',
    note[preferences.goal] +
      (personalised ? ' with preference weighting.' : '.') +
      ' ★ prioritises a meal on future plans. Options may repeat when choices are limited.',
  );
  if (preferences.diet === 'non-vegetarian') {
    // # Count non-vegetarian dishes on this date
    const meat = plan.filter((m) => m.diet === 'non-vegetarian').length;
    add(
      info,
      'p',
      'plan-note',
      meat && meat < plan.length
        ? 'Mixed day · ' +
            meat +
            ' non-vegetarian and ' +
            (plan.length - meat) +
            ' vegetarian or vegan meals.'
        : 'This day has no mix after exclusions or manual swaps. Review the available alternatives.',
    );
  }
  const taste = data.tasteCheck;
  if (taste?.n)
    add(
      info,
      'p',
      'plan-note',
      `First ratings · ${taste.n} dishes. Average error ${taste.mae} stars. Your past average alone missed by ${taste.baseline} stars.`,
    );
  else add(info, 'p', 'plan-note', 'Rate three dishes to start checking predictions on new ratings.');
  if (preferences.avoid.length)
    add(
      results,
      'div',
      'exclusions',
      'Excluded matches · ' +
        preferences.avoid.join(', ') +
        '. Dishes without ingredient lists are hidden. Verify labels and preparation.',
    );

  // # Meal planner — meal cards and editing controls
  const grid = add(results, 'div', 'meal-grid');
  const controls = [];

  // # Meal editor — open one card at a time
  function toggleMeal(index) {
    data.openMeal = data.openMeal === index ? null : index;
    // # Close other editors before opening the selected one
    controls.forEach(({ editor, button }, n) => {
      editor.hidden = n !== data.openMeal;
      button.setAttribute('aria-expanded', String(!editor.hidden));
      button.textContent = editor.hidden ? 'Edit meal' : 'Done';
    });
  }
  // # Build each meal card and its controls
  plan.forEach((m, i) => {
    const card = add(grid, 'article', 'meal-card');
    const head = add(card, 'div', 'meal-card-head');
    add(head, 'span', '', m.meal_type + (preferences.diet === 'non-vegetarian' ? ' · ' + m.diet : ''));
    add(head, 'span', 'meal-kcal', m.calories + ' kcal');
    const heading = add(card, 'div', 'dish-title');
    add(heading, 'h3', '', m.name);
    const fav = add(heading, 'button', 'fav');
    // # Synchronise the star with the favourites list
    const mark = () => {
      const on = preferences.favourites.includes(m.id);
      fav.textContent = on ? '★' : '☆';
      fav.setAttribute('aria-pressed', String(on));
      fav.title = (on ? 'Remove from favourites · ' : 'Add to favourites · ') + m.name;
      fav.setAttribute('aria-label', fav.title);
    };
    mark();
    // # Favourites — update the star after the server accepts the change
    fav.onclick = async () => {
      const on = !preferences.favourites.includes(m.id);
      fav.disabled = true;
      try {
        await api('/api/favourite', {
          method: 'PUT',
          body: JSON.stringify({
            id: m.id,
            on,
          }),
        });
        // # Remove any previous copy before updating the list
        preferences.favourites = preferences.favourites.filter((id) => id !== m.id);
        if (on) preferences.favourites.push(m.id);
        mark();
        showToast(on ? 'Saved to favourites' : 'Removed from favourites');
      } catch (err) {
        showToast(err.message);
      } finally {
        fav.disabled = false;
      }
    };
    // Keep servings and ingredient warnings visible before a meal is logged.
    const macros = add(card, 'div', 'meal-macros');
    add(macros, 'span', '', m.portions + (m.portions === 1 ? ' serving' : ' servings'));
    add(macros, 'span', '', m.protein + ' g protein');
    addScreening(card, m.review);
    const quick = add(card, 'div', 'meal-quick');
    const button = add(quick, 'button', 'minor edit-meal', data.openMeal === i ? 'Done' : 'Edit meal');
    const editor = add(card, 'div', 'meal-editor');
    editor.id = 'meal-editor-' + i;
    editor.hidden = data.openMeal !== i;
    button.setAttribute('aria-controls', editor.id);
    button.setAttribute('aria-expanded', String(!editor.hidden));
    // # Toggle the editor for this meal
    button.onclick = () => toggleMeal(i);
    controls.push({
      editor,
      button,
    });
    add(editor, 'p', '', m.carbs + ' g carbs · ' + m.fat + ' g fat');
    add(editor, 'p', '', m.description);
    if (m.related) add(editor, 'p', 'related', 'Similar to ' + m.related);
    add(editor, 'p', 'portion', m.baseCalories + ' kcal per serving');
    const row = add(editor, 'div', 'meal-controls');

    // # Only display confirmed portions and swaps, even after switching days.
    const key = selected * 4 + i;
    function lockMeal() {
      for (const el of card.querySelectorAll('.meal-controls button, .pick-dish, .meal-quick button')) {
        el.disabled = true;
      }
      card.setAttribute('aria-busy', 'true');
    }
    async function commit(change, control) {
      if (data.saving.has(key)) return;
      data.saving.add(key);
      select.value = m.id;
      lockMeal();
      try {
        await saveSlot(data, i, change);
        plan[i] = change;
        data.edited.add(key);
        showToast('Saved to your week');
      } catch (err) {
        showToast('Edit not saved. ' + err.message);
      } finally {
        data.saving.delete(key);
      }
      if (currentDay !== data || selected !== data.dayIndex) return;
      renderPlan(data);
      if (results.hidden || data.openMeal !== i) return;
      const panel = field(editor.id);
      const next = panel.querySelector(control);
      (next.disabled ? panel.parentElement.querySelector('.edit-meal') : next).focus({
        preventScroll: true,
      });
    }
    for (const step of [-0.25, 0.25]) {
      const button = add(row, 'button', '', step < 0 ? '−¼' : '+¼');
      button.setAttribute(
        'aria-label',
        (step < 0 ? 'Reduce ' : 'Increase ') + m.meal_type + ' by a quarter serving',
      );
      button.disabled = m.portions + step < 0.25 || m.portions + step > 6;
      // # Recalculate the dish after a portion change
      button.onclick = () => {
        // # Get the original serving values before scaling
        const base = options[i].find((x) => x.id === m.id);
        const updated = {
          ...base,
          portions: Math.round((m.portions + step) * 100) / 100,
        };
        for (const key of ['calories', 'protein', 'carbs', 'fat']) {
          updated[key] = Math.round(base.original[key] * updated.portions);
        }
        commit(
          updated,
          step < 0 ? '.meal-controls button:first-child' : '.meal-controls button:nth-child(2)',
        );
      };
    }
    const select = add(editor, 'select', 'pick-dish');
    select.setAttribute('aria-label', 'Choose ' + m.meal_type);
    for (const item of options[i]) select.add(new Option(item.name, item.id));
    select.value = m.id;
    // # Apply the selected replacement dish
    select.onchange = () =>
      commit(
        options[i].find((x) => x.id === select.value),
        '.pick-dish',
      );
    const swap = add(row, 'button', 'swap', options[i].length > 1 ? 'Swap meal' : 'Only match');
    swap.disabled = options[i].length === 1;
    swap.setAttribute('aria-label', 'Swap ' + m.meal_type);
    // # Cycle through eligible alternatives
    swap.onclick = () => {
      const choices = options[i];
      // # Wrap around after the last choice
      commit(choices[(choices.findIndex((x) => x.id === m.id) + 1) % choices.length], '.swap');
    };
    mealActions(editor, m, data, quick);
    if (data.saving.has(key)) lockMeal();
  });
  results.append(info);
  // # Explain when exclusions leave no alternatives
  if (options.every((a) => a.length === 1))
    add(results, 'div', 'plan-note', 'Only one combination matches these preferences.');
}

// # Meal planner — fetch a week and preserve edits
async function generatePlan(sync = false, renew = false) {
  if (sync && dirtyDiet) return;
  await pendingEdits;
  const ticket = ++requestNumber;
  const params = new URLSearchParams();
  // # Avoid old selections only when settings still match
  if (
    !sync &&
    currentDay &&
    ['goal', 'diet', 'dailyCalories', 'avoid', 'targets'].every(
      (key) => JSON.stringify(currentDay.preferences[key]) === JSON.stringify(readMealSettings()[key]),
    )
  ) {
    for (const meal of currentDay.week[0]) params.append('previous', meal.id);
  }
  if (sync) params.set('sync', '1');
  const day = await api('/api/meal-plan?' + params, {
    method: renew ? 'POST' : 'GET',
  });
  // # Reuse the full menu for today's activity-specific swap order.
  day.todayOptions = day.todayOrder.map((order, slot) => order.map((index) => day.options[slot][index]));
  await pendingEdits;
  // # Meal requests — discard an older response if a newer request started
  if (ticket !== requestNumber) return;
  // # Discard a response if ingredient exclusions changed
  if (readMealSettings().avoid.some((group) => !day.preferences.avoid.includes(group)))
    throw Error('Exclusions changed. Generate again to apply your selections.');
  day.dayIndex = 0;
  day.edited = new Set(day.locked);
  day.saving = new Set();
  if (sync && currentDay && currentDay.activity.dates[0] === day.activity.dates[0]) {
    day.dayIndex = currentDay.dayIndex;
    day.historyOpen = currentDay.historyOpen;
    day.infoOpen = currentDay.infoOpen;
    day.openMeal = currentDay.openMeal;
    // Logging a workout should not reshuffle the rest of the week.
    const sameFocus =
      currentDay.activity.strengthLogged === day.activity.strengthLogged &&
      currentDay.activity.strength === day.activity.strength &&
      currentDay.activity.cardio === day.activity.cardio;
    const preserve = new Set(currentDay.edited);
    for (let slot = sameFocus ? 0 : 4; slot < 28; slot++) preserve.add(slot);
    for (const key of preserve) {
      const d = Math.floor(key / 4),
        slot = key % 4,
        meal = currentDay.week[d][slot];
      // # Keep eligible manual edits after a workout refresh
      if (
        day.preferences.dailyCalories === currentDay.preferences.dailyCalories &&
        day.options[slot].some((m) => m.id === meal.id)
      ) {
        day.week[d][slot] = meal;
        if (currentDay.edited.has(key)) day.edited.add(key);
      }
    }
  }
  day.plan = day.week[day.dayIndex];
  currentDay = day;
  renderPlan(day);
}

// # Settings — read diet, macro and exclusion choices
function readMealSettings() {
  const targets = {};
  for (const k of ['protein', 'carbs', 'fat']) {
    const v = document.getElementById('target-' + k).value;
    if (v !== '') targets[k] = Number(v);
  }
  // # Collect goals, calories, macros and ingredient exclusions
  return {
    targets,
    goal: document.querySelector('#goal-select').value,
    diet: document.querySelector('#diet-select').value,
    energy: energyState(),
    dailyCalories: updateEnergy(),
    avoid: [...document.querySelectorAll('.allergen-list input:checked')].map((x) => x.value),
  };
}
// # Look up a meal settings field by ID
const field = (id) => document.getElementById(id);

// # Calories — read target or adjustment
function energyState() {
  const mode = field('energy-mode').value;
  const chosen = field('amount-choice').value;
  const amount = ['deficit', 'surplus'].includes(mode)
    ? Number(chosen === 'custom' ? field('amount-value').value : chosen)
    : 0;
  return {
    base: Number(field('calorie-target').value),
    mode,
    amount,
  };
}

// # Calories — calculate and validate the daily target
function updateEnergy() {
  const { base, mode, amount } = energyState();
  const adjust = ['deficit', 'surplus'].includes(mode),
    custom = adjust && field('amount-choice').value === 'custom';
  field('offset-fields').hidden = !adjust;
  field('custom-line').hidden = !custom;
  field('amount-value').required = custom;
  field('amount-value').disabled = !custom;
  field('energy-label').textContent = mode === 'direct' ? 'Daily target (kcal)' : 'Maintenance (kcal)';
  const total = base + (mode === 'deficit' ? -amount : amount);
  const valid = total >= 1200 && total <= 4000;
  field('net-target').textContent =
    (adjust ? base + (mode === 'deficit' ? ' − ' : ' + ') + amount + ' = ' : '') +
    total +
    ' kcal/day' +
    (valid ? '' : ' · supported range 1,200–4,000');
  field('calorie-target').setCustomValidity(valid ? '' : 'Check the final calorie target.');
  return total;
}

// # Calories — reload saved targets
function restoreEnergy(p) {
  const { base, mode, amount } = p.energy || {
    base: p.dailyCalories,
    mode: 'direct',
    amount: 0,
  };
  field('energy-mode').value = mode;
  field('calorie-target').value = base;
  field('amount-choice').value = [100, 200, 300].includes(amount)
    ? String(amount)
    : amount
      ? 'custom'
      : '100';
  field('amount-value').value = amount || 100;
  updateEnergy();
}
const mealForm = document.querySelector('#meal-settings');
let dirtyDiet = false;
const dietViews = [...document.querySelectorAll('[data-diet-view]')];

// # Meal planner — switch between plan, log, history and settings
function showDietView(id) {
  for (const btn of dietViews) {
    const panel = field(btn.getAttribute('aria-controls'));
    panel.hidden = panel.id !== id;
    btn.setAttribute('aria-pressed', String(!panel.hidden));
  }
  if (id === 'week-archive') {
    field('archives').textContent = 'Loading history…';
    // # Show an error if saved weeks cannot load
    archives().catch((e) => {
      field('archives').textContent = e.message;
    });
  }
}
// # Connect each navigation button to its panel
for (const btn of dietViews) btn.onclick = () => showDietView(btn.getAttribute('aria-controls'));

// # Settings — flag pending changes
function updateDietState(dirty) {
  dirtyDiet = dirty;
  field('discard-diet').hidden = !dirty;
  field('menu-notice').hidden = !dirty;
  field('menu-notice').textContent = dirty
    ? 'Showing the saved plan. New settings and exclusions apply after you generate a week.'
    : '';
  field('diet-status').textContent = dirty ? 'Generate a week to save changes.' : '';
  const count = mealForm.querySelectorAll('.allergen-list input:checked').length;
  field('avoid-title').textContent = 'Ingredient exclusions · ' + (count || 'None');
}
// # Check for pending changes after preferences load
document.addEventListener('filters-ready', () => updateDietState(false));

// # Settings — track unsaved changes
mealForm.addEventListener('input', () => {
  updateEnergy();
  if (autoMacros) calculateMacros();
  if (currentDay) requestNumber++;
  updateDietState(true);
});
// # Restore the last saved settings
field('discard-diet').onclick = async () => {
  try {
    const { preferences } = await api('/api/preferences');
    autoMacros = false;
    field('auto-macros').textContent = 'Calculate macro targets';
    applyPreferences(preferences);
    await generatePlan(true);
    showDietView('meal-results');
  } catch (err) {
    field('diet-status').textContent = err.message;
  }
};

// # Settings — save preferences and regenerate the week
mealForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const settings = readMealSettings();
  const controls = [...mealForm.elements];
  // # Prevent further changes while saving
  controls.forEach((x) => (x.disabled = true));
  field('diet-status').textContent = 'Preparing meals…';
  try {
    await pendingEdits;
    await api('/api/preferences', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    publishExclusions(settings.avoid);
    await generatePlan(false, true);
    updateDietState(false);
    if (!mealForm.hidden) {
      showDietView('meal-results');
      field('meals').scrollIntoView({
        block: 'start',
      });
    }
    showToast('Your meal preferences are saved.');
    // # Refresh the intake log after plan generation
    await intake().catch((err) => showToast(err.message));
  } catch (err) {
    field('diet-status').textContent = err.message;
    field('menu-notice').hidden = false;
    field('menu-notice').textContent = currentDay
      ? 'Week not updated. The previous menu may not match your new exclusions.'
      : err.message;
  } finally {
    // # Re-enable controls even if saving failed
    controls.forEach((x) => (x.disabled = false));
    updateEnergy();
  }
});
