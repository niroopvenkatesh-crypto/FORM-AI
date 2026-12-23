// # Workout planner — preferences, schedule and logging
'use strict';

// # Exercise instructions — preserve order and skip empty entries.
function exerciseSteps(exercise) {
  for (const source of [exercise.steps, exercise.instructions]) {
    const steps = (Array.isArray(source) ? source : [source]).filter(
      (step) => typeof step === 'string' && step.trim(),
    );
    if (steps.length) return steps;
  }
  return [];
}

// # Workout planner — isolate form state and connect the exercise controls
(() => {
  const $ = byId,
    lift = $('lift'),
    rows = $('set-rows'),
    gear = $('gear');
  let state,
    feedback = '',
    pendingSettings = false,
    editing = false;
  const effort = {
    easy: 'Easy',
    right: 'Just right',
    hard: 'Difficult',
  };
  const selectors = [...document.querySelectorAll('#movement-choices select')];
  // # Collect one preferred movement per category
  const selected = () => Object.fromEntries(selectors.map((el) => [el.dataset.kind, el.value]));
  // # Build the settings request from current form values
  const read = () => ({
    preferred: selected(),
    days: +$('training-days').value,
    minutes: +$('training-time').value,
    place: $('place').value,
    level: $('experience').value,
    fatigue: $('tired').value,
    gear: [...gear.querySelectorAll(':checked')].map((el) => el.value),
  });

  // # Workout planner — filter by gear and experience
  function refreshChoices(saved = selected()) {
    if (!state) return;
    const { gear, level } = read();
    const levels = ['beginner', 'intermediate', 'expert'];
    // # Filter movements by skill level and available gear
    const matches = state.choices.filter(
      (e) => levels.indexOf(e.level) <= levels.indexOf(level) && e.gear.every((x) => gear.includes(x)),
    );
    $('gear-count').textContent = gear.length ? gear.length + ' selected' : 'Bodyweight';
    $('choice-count').textContent = matches.length + ' matching';
    for (const el of selectors) {
      const kind = el.dataset.kind;
      // # Populate each category from eligible choices
      const entries = matches.filter((e) => e.kind === kind);
      el.replaceChildren(new Option('Automatic · ' + entries.length + ' options', ''));
      for (const e of entries) el.add(new Option(e.name, e.id));
      // # Restore a saved preference only if still allowed
      if (entries.some((e) => e.id === saved[kind])) el.value = saved[kind];
    }
  }

  // # Equipment checkboxes
  function setGear(options, chosen) {
    // # Remove old checkboxes before rebuilding the gear list
    gear.querySelectorAll('label').forEach((el) => el.remove());
    for (const key of options) {
      const label = ui(gear, 'label', '');
      const input = ui(label, 'input', '');
      input.type = 'checkbox';
      input.value = key;
      input.checked = chosen.includes(key);
      label.append(' ' + key);
    }
  }

  // # Workout logging — add a set
  function addRow() {
    if (rows.children.length >= 12) return;
    const row = ui(rows, 'div', '', 'set-row');
    for (const [key, label, min, max, step] of [
      ['kg', 'Load (kg)', 0, 600, 0.01],
      ['reps', 'Reps', 1, 200, 1],
      ['rpe', 'RPE', 1, 10, 0.5],
    ]) {
      const input = ui(ui(row, 'label', label), 'input', '');
      Object.assign(input, {
        type: 'number',
        min,
        max,
        step,
        required: true,
        name: key,
      });
      if (key === 'kg') input.value = 0;
    }
    // # Remove an unwanted set row
    action(row, 'Remove', () => {
      if (rows.children.length > 1) row.remove();
      else showToast('Keep one set.');
    });
  }

  // # Workout logging — capture feedback
  function selectEffort(key) {
    feedback = key;
    // # Mark the selected feedback option
    document
      .querySelectorAll('[data-effort]')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.effort === key)));
  }

  // # Workout logging — never carry one exercise's draft into another.
  let draftExercise = '';
  function resetSetDraft() {
    rows.replaceChildren();
    addRow();
    selectEffort('');
    $('duration').value = '';
    $('burn').value = '';
    editing = false;
  }

  function selectLift() {
    if (draftExercise !== lift.value) {
      resetSetDraft();
      draftExercise = lift.value;
    }
    explain();
  }

  // # Workout logging — show the last result and movement details
  function explain() {
    // # Find movement information for the selected lift
    const e = state.pool.find((x) => x.id === lift.value);
    const box = $('lift-info');
    box.replaceChildren();
    if (!e) return;
    ui(box, 'p', e.muscle + ' · ' + e.level + ' · ' + (e.gear.join(', ') || 'bodyweight'));
    // # Show the last recorded reps, load and effort
    if (e.last)
      ui(
        box,
        'p',
        'Last session · ' +
          e.last.sets.map((s) => s.kg + ' kg × ' + s.reps).join(', ') +
          ' · ' +
          effort[e.last.feedback],
      );
    ui(box, 'p', e.next, 'hint');
    const tutorial = ui(box, 'a', 'YouTube tutorial ↗', 'hint');
    tutorial.href =
      'https://www.youtube.com/results?search_query=' +
      encodeURIComponent(e.name + ' proper form exercise tutorial');
    tutorial.target = '_blank';
    tutorial.rel = 'noopener noreferrer';
  }

  // # Restore saved controls without replacing the visible workout or set draft.
  function restoreWorkoutSettings() {
    const p = state.settings;
    $('coach-settings').reset();
    setGear(state.equipment, p?.gear || []);
    if (p) {
      $('place').value = p.place;
      $('experience').value = p.level;
      $('tired').value = p.fatigue;
      $('training-days').value = p.days;
      $('training-time').value = p.minutes;
    }
    refreshChoices(p?.preferred || {});
    markDraft(false);
  }

  // # Workout planner — display workload and the weekly schedule
  function show(data, preserve = false) {
    state = data;
    const p = data.settings,
      result = $('coach-result'),
      past = $('past-sessions');
    result.replaceChildren();
    past.replaceChildren();
    setWeeklyTarget(p?.days);
    if (!pendingSettings) restoreWorkoutSettings();
    if (!data.history.length) ui(past, 'p', 'Your recorded sets will appear here.');
    for (const h of data.history) {
      const block = ui(past, 'div', '', 'history-entry');
      if (!h.sets.length) {
        ui(block, 'b', h.name + ' · ' + h.duration + ' min');
        ui(block, 'p', h.time);
        continue;
      }
      ui(block, 'b', h.name + ' · ' + effort[h.feedback]);
      // # Format sets in the training history
      ui(
        block,
        'p',
        h.time + ' · ' + h.sets.map((s) => s.kg + ' kg × ' + s.reps + ' (RPE ' + s.rpe + ')').join(' / '),
      );
    }
    // # Workout settings — new members see setup first, returning members see their week
    const settingsPanel = $('plan-options');
    const setupButton = settingsPanel.querySelector('button.primary');
    setupButton.textContent = p ? 'Update week' : 'Create my plan';
    if (!pendingSettings && (!p || !preserve)) settingsPanel.open = !p;
    if (!p) {
      $('record-box').hidden = true;
      ui(result, 'p', 'Choose home or gym to build a plan from ' + data.choices.length + ' movements.');
      return;
    }
    // # Overview — always use the first day, even when another day is selected
    const today = data.week[0];
    $('today-workout').textContent = today.title + (today.minutes ? ' · ' + today.minutes + ' min' : '');

    // # Recovery — surface restrictions immediately and keep the explanation optional
    const auto = data.fatigue;
    const limit = [p.reported, p.fatigue, auto.automatic].includes('high')
      ? 'high'
      : [p.reported, p.fatigue, auto.automatic].includes('moderate')
        ? 'moderate'
        : 'fresh';
    const label =
      !auto.observed && limit === 'fresh'
        ? 'No recent logs'
        : {
            high: 'Recovery',
            moderate: 'Lighter',
            fresh: 'Low workload',
          }[limit];
    const status = ui(result, 'details', '', 'recovery-summary');
    ui(status, 'summary', 'Recovery · ' + label);
    status.open = ['moderate', 'high'].includes(limit);
    const checkin = ui(status, 'div', '', 'feedback-row');
    ui(checkin, 'span', 'How do you feel today?');
    const labels = { fresh: 'Rested', moderate: 'Tired', high: 'Very tired' };
    for (const [value, text] of Object.entries(labels)) {
      const button = ui(checkin, 'button', text, 'secondary');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(p.reported === value));
      button.onclick = async () => {
        const buttons = checkin.querySelectorAll('button');
        buttons.forEach((b) => (b.disabled = true));
        try {
          const updated = await send('/api/training', { action: 'recovery', value }, 'POST');
          show(updated, editing || Boolean(feedback));
          $('coach-result').querySelector('.recovery-summary').open = true;
        } catch (e) {
          showToast(e.message);
        } finally {
          buttons.forEach((b) => (b.disabled = false));
        }
      };
    }
    ui(
      status,
      'p',
      p.reported
        ? 'Today · ' + labels[p.reported]
        : 'Optional check-in. Tired limits today’s plan. Very tired sets a rest day.',
      'hint',
    );
    if (data.agreement?.days)
      ui(
        status,
        'p',
        'Workload level matched your check-in on ' +
          data.agreement.same +
          ' of ' +
          data.agreement.days +
          ' days with recent logs. This compares labels only.',
        'hint',
      );
    ui(status, 'p', data.volume + ' sets in the last 48 hours');
    ui(
      status,
      'p',
      auto.reasons.join(' · ') ||
        (!auto.observed ? 'No recent activity to estimate fatigue.' : 'No workload limits triggered.'),
    );
    if (auto.typical !== null)
      ui(status, 'p', 'Compared with ' + auto.baselineDays + ' earlier training days.');
    if (data.blocked.length) ui(status, 'p', 'Resting ' + data.blocked.join(', '));
    for (const item of data.skipped || []) {
      // # Restore a skipped movement and reload the week
      action(result, 'Undo skip · ' + item.name, async () =>
        show(
          await send(
            '/api/training',
            {
              action: 'undo-skip',
              exercise: item.id,
            },
            'POST',
          ),
          editing || Boolean(feedback),
        ),
      );
    }
    // # Count earlier strength days for the ranking explanation
    const previousDays = new Set(
      data.history
        .filter((r) => r.sets.length)
        .map((r) => r.time.slice(0, 10))
        .filter((date) => date < data.week[0].date),
    );
    ui(
      status,
      'p',
      previousDays.size
        ? 'Exercise ranking considers past training sequences, timing and feedback.'
        : 'First sessions use your settings. Log strength sets to teach the planner your routine.',
      'hint',
    );

    // # Workout planner — seven-day navigation
    const nav = ui(result, 'div', '', 'schedule-days'),
      panel = ui(result, 'div', '', 'schedule-detail');
    // # Create a navigation button for each day
    const buttons = data.week.map((d, i) => {
      const date = new Date(d.date + 'T12:00:00');
      const b = ui(nav, 'button', '');
      b.type = 'button';
      ui(
        b,
        'small',
        i
          ? date.toLocaleDateString('en-GB', {
              weekday: 'short',
            })
          : 'Today',
      );
      ui(b, 'b', date.getDate());
      ui(b, 'span', d.minutes ? d.minutes + 'm' : d.items.length ? '0m' : 'Rest');
      b.setAttribute('aria-label', d.date + ' ' + d.title);
      // # Display a day without changing the saved plan
      b.onclick = () => select(i);
      return b;
    });

    // # Workout planner — show a selected training day
    function select(i) {
      // # Highlight only the selected training day
      buttons.forEach((b, n) => b.setAttribute('aria-pressed', String(i === n)));
      panel.replaceChildren();
      const d = data.week[i];
      // The form records today's sets only, never a preview or a rest day.
      $('record-box').hidden =
        i !== 0 || !d.items.length || !data.pool.length || d.title === 'Rest' || d.title === 'Recovery';
      // # Summarise time and count unskipped exercises
      ui(
        panel,
        'h3',
        d.title +
          (d.items.length
            ? ' · ' + d.minutes + ' min · ' + d.items.filter((e) => !e.skip).length + ' exercises'
            : d.logged
              ? ' · ' + d.logged + ' min logged'
              : ''),
      );
      if (!d.items.length) {
        ui(
          panel,
          'p',
          d.title === 'Recovery' ? 'No training suggested. Reassess when rested.' : 'Scheduled rest day.',
        );
        return;
      }
      if (i) ui(panel, 'p', 'Preview · Your logs can change this plan.');
      if (!i) ui(panel, 'p', d.logged + ' min logged · ' + d.remaining + ' min remaining', 'hint');
      const cards = ui(panel, 'div', '', 'training-grid');
      for (const e of d.items) {
        const card = ui(cards, 'article', '');
        // # Daily exercise list — keep the main action aligned across all rows
        const heading = ui(card, 'div', '', 'movement-name');
        ui(heading, 'small', e.kind.toUpperCase() + (e.skip ? ' · SKIPPED' : ' · ' + e.minutes + ' MIN'));
        ui(heading, 'h3', e.name);
        if (e.done || e.skip) {
          ui(
            card,
            'p',
            e.done ? '✓ Recorded' : e.manualSkip ? 'Skipped today' : 'Time or recovery limit',
            'hint',
          );
          continue;
        }
        // # Exercise details — expand the set guidance and tutorial together
        const more = ui(card, 'details', '');
        ui(more, 'summary', 'Instructions');
        if (e.detail || e.next) ui(more, 'p', e.detail || e.next);
        if (e.reason) ui(more, 'p', e.reason, 'hint');
        // # Use alternate instructions when steps are missing or blank.
        const steps = exerciseSteps(e);
        if (steps.length) {
          const ol = ui(more, 'ol', '');
          steps.forEach((step) => ui(ol, 'li', step));
        } else if (!e.detail) {
          ui(more, 'p', 'No written steps available. See the tutorial below.', 'hint');
        }
        const link = ui(more, 'a', 'Tutorial ↗', 'hint');
        link.href =
          'https://www.youtube.com/results?search_query=' +
          encodeURIComponent(e.name + ' proper form tutorial');
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        if (i) continue;
        const actions = ui(card, 'div', '', 'move-actions');
        // # Save a skip and recalculate remaining minutes
        action(actions, 'Skip', async () => {
          const updated = await send(
            '/api/training',
            {
              action: 'skip',
              exercise: e.id,
            },
            'POST',
          );
          show(updated, editing || Boolean(feedback));
          showToast('Skipped for today');
        });

        // # Workout logging — strength uses sets and timed work uses minutes
        if (e.kind === 'Strength')
          action(actions, 'Record sets', () => {
            lift.value = e.id;
            selectLift();
            editing = true;
            // Reveal the form before moving focus to the selected lift.
            $('record-box').open = true;
            lift.focus();
            $('record-box').scrollIntoView();
          });
        else {
          const log = ui(actions, 'div', '', 'time-log');
          const input = ui(log, 'input', '');
          Object.assign(input, {
            type: 'number',
            min: 1,
            max: 180,
            value: e.minutes,
            required: true,
          });
          input.setAttribute('aria-label', e.name + ' completed minutes');
          // # Validate and save completed minutes
          action(log, 'Log minutes', async () => {
            if (!input.reportValidity()) return;
            const updated = await send(
              '/api/training',
              {
                exercise: e.id,
                minutes: +input.value,
              },
              'POST',
            );
            show(updated, true);
            showToast('Minutes recorded');
            await refreshLogs();
            if (currentDay) await generatePlan(true);
          });
        }
      }
    }
    select(0);
    ui(
      status,
      'p',
      'The plan automatically adjusts to logged effort, duration and sets. Skipping a lift lowers its priority for two weeks.',
      'hint',
    );
    ui(result, 'small', 'Check your equipment. Rest if unusually tired. Stop if you feel pain.');
    // # Workout logging — keep the current lift selected when the weekly plan refreshes
    const prior = lift.value;
    lift.replaceChildren();
    // # Sort the exercise selector alphabetically
    for (const e of [...data.pool].sort((a, b) => a.name.localeCompare(b.name)))
      lift.add(new Option(e.name + (e.recovering ? ' · recovering' : ''), e.id));
    lift.value = (preserve && prior) || data.recommendations[0] || prior || data.pool[0]?.id || '';
    if (!lift.value && lift.options.length) lift.selectedIndex = 0;
    selectLift();
  }

  // # Workout planner — mark unsaved settings
  function markDraft(dirty) {
    pendingSettings = dirty;
    $('discard-workout').hidden = !dirty;
    $('workout-status').hidden = !dirty;
    $('workout-status').textContent = dirty
      ? 'Unsaved workout settings. Save or discard changes in Workout settings.'
      : '';
  }
  $('discard-workout').onclick = restoreWorkoutSettings;
  // # Apply equipment defaults when the location changes
  $('place').onchange = () => {
    setGear(
      state.equipment,
      $('place').value === 'gym' ? ['dumbbell', 'bench', 'machine', 'cable', 'barbell', 'rack'] : [],
    );
    refreshChoices();
  };
  // # Recheck preferred movements after gear changes
  gear.onchange = () => refreshChoices();
  // # Refresh choices for the new experience level
  $('experience').onchange = () => refreshChoices();
  $('coach-settings').oninput = () => markDraft(true);

  // # Workout planner — save settings and refresh the week
  $('coach-settings').onsubmit = async (e) => {
    e.preventDefault();
    const draft = read();
    const controls = [...$('coach-settings').elements];
    controls.forEach((control) => (control.disabled = true));
    try {
      const saved = await send('/api/training', draft);
      markDraft(false);
      show(saved);
      showToast('Workout plan saved');
    } catch (err) {
      showToast(err.message);
    } finally {
      controls.forEach((control) => (control.disabled = false));
    }
  };
  $('more-sets').onclick = addRow;
  addRow();
  lift.onchange = selectLift;
  // # Track unsaved changes in the logging form
  $('completed').addEventListener('input', () => {
    editing = true;
  });
  // # Connect feedback buttons to the effort selection
  document
    .querySelectorAll('[data-effort]')
    .forEach((b) => (b.onclick = () => selectEffort(b.dataset.effort)));

  // # Workout logging — save sets and refresh progress
  $('completed').onsubmit = async (e) => {
    e.preventDefault();
    if (!feedback) {
      showToast('Choose Easy, Just right or Difficult.');
      return;
    }
    // # Read each completed set into the session request
    const body = {
      exercise: lift.value,
      minutes: +$('duration').value,
      kcal: +$('burn').value,
      feedback,
      sets: [...rows.children].map((r) =>
        Object.fromEntries([...r.querySelectorAll('input')].map((n) => [n.name, +n.value])),
      ),
    };
    $('save-session').disabled = true;
    let saved = false;
    try {
      const data = await send('/api/training', body, 'POST');
      saved = true;
      $('record-box').open = false;
      resetSetDraft();
      show(data);
      await refreshLogs();
      await loadPredictor();
      if (currentDay && document.querySelector('#meal-results .week-days')) await generatePlan(true);
      showToast('Session saved. Training history updated.');
      $('coach-result').scrollIntoView();
    } catch (err) {
      showToast(saved ? 'Saved. Reload the dashboard to refresh.' : err.message);
    } finally {
      $('save-session').disabled = false;
    }
  };
  // # Refresh recommendations after a profile update
  window.addEventListener('fitness-profile-saved', async () => {
    try {
      const updated = await api('/api/training');
      if (!pendingSettings) show(updated, editing || Boolean(feedback));
    } catch (err) {
      showToast('Profile saved. Reload to update your workout.');
    }
  });
  // # Allow the dashboard to request a fresh plan
  window.refreshCoach = async () => show(await api('/api/training'));
  // # Load the initial workout state and report errors
  refreshCoach().catch((e) => showToast(e.message));
})();
