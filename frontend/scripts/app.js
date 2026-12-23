// # Dashboard — browser state and API requests
let workouts = [],
  logs = [],
  weekly = [],
  nextPage = null,
  historyVersion = 0,
  historyLimit = 8,
  weeklyTarget = 4,
  filter = 'All',
  query = '';

// # API requests and sign-in redirects
async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(options.body
        ? {
            'Content-Type': 'application/json',
          }
        : {}),
      ...(options.headers || {}),
    },
  });
  if (response.status === 401) {
    location.replace('/login.html');
    throw new Error('Please sign in.');
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// # Local calendar date
function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// # Safe DOM helper — create an element with plain text (never HTML)
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// # Dashboard — Monday through Sunday
function weekDates() {
  const today = new Date(),
    monday = new Date(today);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  // # Generate the seven dates starting on Monday
  return Array.from(
    {
      length: 7,
    },
    (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      return d;
    },
  );
}

// # Dashboard — load the signed-in account
async function initialize() {
  try {
    const [session, workoutData, logData, prefData] = await Promise.all([
      api('/api/session'),
      api('/api/workouts'),
      api('/api/logs'),
      api('/api/preferences'),
    ]);
    if (!session.user) {
      location.replace('/login.html');
      return;
    }
    // # Admin link — the server separately checks permission on every admin request
    if (session.user.isAdmin) {
      const link = document.createElement('a');
      link.href = '/admin';
      link.className = 'nav-link';
      link.title = 'Admin';
      link.setAttribute('aria-label', 'Admin');
      const gear = document.createElement('span');
      gear.textContent = '⚙';
      link.append(gear, ' Admin');
      document.querySelector('.sidebar nav').append(link);
    }
    workouts = workoutData.workouts;
    logs = logData.allLogs;
    weekly = logData.weekly;
    nextPage = logData.next;
    document.querySelector('#profile-name').textContent = session.user.name;
    document.querySelector('#profile-email').textContent = session.user.email;
    document.querySelector('#profile-avatar').textContent = session.user.name.trim().charAt(0).toUpperCase();
    applyPreferences(prefData.preferences);
    render();
    // # Load the profile, meals and dataset together
    await Promise.all([
      personalInit().catch((e) => showToast(e.message)),
      generatePlan().catch((err) => {
        if (!currentDay) field('meal-results').textContent = err.message;
      }),
      loadDataset(),
    ]);
  } catch (e) {
    if (e.message !== 'Please sign in.') showToast(e.message);
  }
}

// # Dashboard — update totals and weekly progress
function render() {
  renderProgress();
  renderCards();
  renderLogHistory();
}

// # Training preferences — update the chart only after settings are saved.
function setWeeklyTarget(days) {
  weeklyTarget = Number.isInteger(days) && days >= 2 && days <= 6 ? days : 4;
  renderProgress();
}

function renderProgress() {
  const target = weeklyTarget;
  document.getElementById('weekly-target').textContent = 'TARGET · ' + target;
  document
    .getElementById('chart-scale')
    .replaceChildren(...Array.from({ length: target + 1 }, (_, i) => el('span', '', target - i)));
  document.getElementById('chart-grid').replaceChildren(
    ...Array.from({ length: target }, (_, i) => {
      const line = el('div', 'grid-line');
      line.style.top = (i * 100) / target + '%';
      return line;
    }),
  );
  // # Combine weekly sessions, calories and minutes
  const days = weekDates(),
    count = weekly.reduce((a, x) => a + x.sessions, 0),
    cals = weekly.reduce((a, x) => a + x.calories, 0),
    mins = weekly.reduce((a, x) => a + x.minutes, 0);
  document.querySelector('#sessions-stat').textContent = count;
  document.querySelector('#calories-stat').textContent = cals.toLocaleString();
  document.querySelector('#minutes-stat').textContent = mins;
  document.querySelector('#chart-total').textContent = `${count} session${count === 1 ? '' : 's'}`;
  const pct = Math.min(100, Math.round((count / target) * 100));
  document.querySelector('#goal-percent').textContent = `${pct}%`;
  document.querySelector('#ring').style.background =
    `conic-gradient(var(--accent) ${pct * 3.6}deg,#323831 0deg)`;
  document.querySelector('#goal-copy').textContent =
    count >= target
      ? 'Weekly goal reached.'
      : count === 0
        ? "Let's get started."
        : `${target - count} more to reach your goal.`;
  document.querySelector('#goal-sub').textContent =
    count >= target
      ? 'That is a strong week. Keep it going.'
      : `${count} of ${target} sessions completed this week.`;
  // # Render one chart bar per day
  document.querySelector('#bars').replaceChildren(
    ...days.map((d) => {
      // # Count unique session IDs for this date
      const n = weekly.find((x) => x.day === dayKey(d))?.sessions || 0,
        h = Math.min(100, (n / target) * 100);
      const day = el('div', 'bar-day'),
        track = el('div', 'bar-track'),
        fill = el('div', n ? 'bar-fill has-workout' : 'bar-fill');
      fill.style.height = `${h}%`;
      track.append(fill);
      day.append(track, el('span', '', d.toLocaleDateString('en', { weekday: 'short' }).slice(0, 2)));
      return day;
    }),
  );
}

// # History — the API returns newest first. Weekly totals filter by date above.
async function refreshLogs() {
  const version = ++historyVersion;
  const page = await api('/api/logs');
  if (historyVersion !== version) return;
  logs = page.allLogs;
  weekly = page.weekly;
  nextPage = page.next;
  historyLimit = 8;
  render();
}

function renderLogHistory() {
  const list = document.getElementById('workout-history');
  list.replaceChildren();
  if (!logs.length) list.append(el('li', 'log-hint', 'No workouts logged yet.'));
  for (const log of logs.slice(0, historyLimit)) {
    const row = el('li', 'log-row');
    const detail = el('div');
    detail.append(
      el('strong', '', log.name),
      el('small', '', `${log.completedAt} · ${log.duration} min · ${log.calories} kcal`),
    );
    const remove = el('button', 'minor delete-log', 'Delete');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Delete ${log.name} logged at ${log.completedAt}`);
    remove.onclick = () => deleteLog(log, remove);
    row.append(detail, remove);
    list.append(row);
  }
  document.getElementById('more-logs').hidden = !nextPage && logs.length <= historyLimit;
}

// # Delete only the selected log, then refresh all derived views.
async function deleteLog(log, button) {
  if (
    !window.confirm(
      `Delete ${log.name} from ${log.completedAt}, including any recorded sets? This cannot be undone.`,
    )
  )
    return;
  button.disabled = true;
  try {
    await api('/api/logs/' + log.id, { method: 'DELETE' });
  } catch (err) {
    button.disabled = false;
    showToast(err.message);
    return;
  }
  try {
    await refreshLogs();
    await Promise.all([window.refreshCoach(), loadPredictor(), currentDay && generatePlan(true)]);
    showToast('Workout entry deleted.');
  } catch {
    showToast('Entry deleted. Reload to refresh the dashboard.');
  }
}

document.getElementById('more-logs').onclick = async function () {
  const version = historyVersion;
  this.disabled = true;
  try {
    if (nextPage && historyLimit >= logs.length) {
      const page = await api('/api/logs?before=' + nextPage);
      if (version !== historyVersion) return;
      logs.push(...page.allLogs);
      nextPage = page.next;
    }
    historyLimit += 8;
    renderLogHistory();
  } catch (e) {
    showToast(e.message);
  } finally {
    this.disabled = false;
  }
};

// # Quick log — render matching workouts
function renderCards() {
  // # Match both the selected category and search text
  const shown = workouts.filter(
      (w) =>
        (filter === 'All' || w.category === filter) &&
        `${w.name} ${w.category} ${w.description}`.toLowerCase().includes(query),
    ),
    grid = document.querySelector('#workout-grid');
  if (!shown.length) {
    grid.replaceChildren(el('div', 'empty-state', 'No workouts found. Try a different search.'));
    return;
  }
  // # Quick log — show the workout details and tutorial link
  grid.replaceChildren(
    ...shown.map((w) => {
      const card = el('article', 'workout-card');
      const art = el(
        'div',
        'workout-art ' +
          String(w.category)
            .toLowerCase()
            .replace(/[^a-z0-9-]/g, ''),
      );
      art.append(el('span', 'art-icon', w.icon), el('span', 'art-label', String(w.category).toUpperCase()));
      const info = el('div', 'workout-info');
      const meta = el('div', 'workout-meta');
      meta.append(el('span', '', w.level), el('span', '', `${w.duration} MIN · ~${w.calories} KCAL`));
      const actions = el('div', 'card-actions');
      const logBtn = el('button', 'log-btn', '+ Log workout');
      logBtn.type = 'button';
      // # Attach logging action directly to the button (no selector needed)
      logBtn.addEventListener('click', () => logWorkout(w.id, logBtn));
      const tutorial = el('a', 'tutorial-btn', 'Tutorial');
      tutorial.href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(w.query);
      tutorial.target = '_blank';
      tutorial.rel = 'noopener noreferrer';
      tutorial.setAttribute('aria-label', `Find ${w.name} tutorial on YouTube`);
      actions.append(logBtn, tutorial);
      info.append(meta, el('h3', '', w.name), el('p', '', w.description), actions);
      card.append(art, info);
      return card;
    }),
  );
}

// # Quick log — save a workout and refresh the dashboard
async function logWorkout(id, button) {
  if (button) button.disabled = true;
  try {
    await api('/api/logs', {
      method: 'POST',
      body: JSON.stringify({
        workoutId: id,
      }),
    });
    await refreshLogs();
    if (window.refreshCoach) await refreshCoach();
    // # Find the saved exercise name for confirmation
    const label = workouts.find((w) => w.id === id)?.name || 'Workout';
    if (currentDay && document.querySelector('#meal-results .week-days')) {
      try {
        await generatePlan(true);
      } catch (err) {
        showToast(label + ' logged. Refresh the meal planner to sync.');
        return;
      }
    }
    showToast(label + ' logged. Manage entries in Progress.');
  } catch (err) {
    showToast(err.message);
  } finally {
    if (button) button.disabled = false;
  }
}

// # Data library — display imported workout statistics
async function loadDataset() {
  const data = await api('/api/dataset/summary');
  if (!data.sets) return;
  document.querySelector('#dataset').hidden = false;
  document.querySelector('#dataset-source').textContent = data.source;
  document.querySelector('#dataset-stats').replaceChildren(
    ...[
      ['SET RECORDS', data.sets],
      ['UNIQUE EXERCISES', data.exercises],
      ['TRAINING SESSIONS', data.sessions],
    ].map(([label, value]) => {
      const stat = el('article', 'dataset-stat');
      stat.append(el('span', '', label), el('b', '', String(value)));
      return stat;
    }),
  );
  const exerciseRoot = document.querySelector('#top-exercises'),
    categoryRoot = document.querySelector('#dataset-categories');
  exerciseRoot.replaceChildren();
  categoryRoot.replaceChildren();
  // # Scale dataset bars by the largest set count
  const maxSets = Math.max(1, ...data.topExercises.map((x) => x.sets));
  for (const item of data.topExercises) {
    const row = document.createElement('div');
    row.className = 'dataset-row';
    const head = document.createElement('div');
    head.className = 'dataset-row-head';
    const name = document.createElement('b');
    name.textContent = item.name;
    const count = document.createElement('span');
    count.textContent = `${item.sets} sets`;
    head.append(name, count);
    const bar = document.createElement('div');
    bar.className = 'dataset-bar';
    const fill = document.createElement('i');
    fill.style.width = `${Math.round((item.sets / maxSets) * 100)}%`;
    bar.append(fill);
    const detail = document.createElement('small');
    detail.textContent = `Avg ${item.averageReps ?? '—'} reps · ${item.averageWeightKg ?? '—'} kg · RPE ${item.averageRpe ?? '—'}`;
    row.append(head, bar, detail);
    exerciseRoot.append(row);
  }
  for (const item of data.categories) {
    const row = document.createElement('div');
    row.className = 'dataset-row';
    const head = document.createElement('div');
    head.className = 'dataset-row-head';
    const name = document.createElement('b');
    name.textContent = item.name;
    const count = document.createElement('span');
    count.textContent = `${item.sessions} sessions`;
    head.append(name, count);
    const detail = document.createElement('small');
    detail.textContent = `${item.sets} set records`;
    row.append(head, detail);
    categoryRoot.append(row);
  }
}

// # Dashboard notifications
let toastTimer = null;
function showToast(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  // # Cancel the previous timer so an older toast cannot hide a newer one
  clearTimeout(toastTimer);
  // # Dismiss a temporary message after 2.5 seconds
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2500);
}

// # Quick log — category filters and search
document.querySelector('#filters').addEventListener('click', (e) => {
  const b = e.target.closest('[data-filter]');
  if (!b) return;
  filter = b.dataset.filter;
  // # Highlight the chosen category
  document.querySelectorAll('.filter').forEach((x) => x.classList.toggle('active', x === b));
  renderCards();
});
// # Refresh cards as the user types
document.querySelector('#search').addEventListener('input', (e) => {
  query = e.target.value.toLowerCase().trim();
  renderCards();
});
document.querySelector('#today').textContent = new Date().toLocaleDateString('en', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

// # Logout — return to sign in
document.querySelector('#logout').addEventListener('click', async () => {
  try {
    await api('/api/logout', {
      method: 'POST',
    });
    location.replace('/login.html');
  } catch (e) {
    showToast(e.message);
  }
});
initialize();

// # Sidebar navigation — one destination at a time
// Keep each section mounted so changing views preserves unsaved form values.
function showPage() {
  const pages = document.querySelectorAll('[data-page]');
  const links = Array.from(document.querySelectorAll('.sidebar nav a[href^="#"]'));
  // # Resolve the URL fragment or default to Overview
  const active = links.find((link) => link.hash === location.hash) || links[0];
  const name = active.hash.slice(1);
  for (const panel of pages) panel.hidden = panel.dataset.page !== name;

  // Match the header, browser tab and keyboard navigation to the visible page.
  for (const link of links) {
    link.classList.toggle('active', link === active);
    if (link === active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const title = active.dataset.title || active.getAttribute('aria-label') || name;
  document.getElementById('page-name').textContent = title;
  document.title = title + ' · FORM';
  window.scrollTo(0, 0);
}

// Use normal links so reloads and browser Back/Forward restore the same view.
window.addEventListener('hashchange', showPage);
showPage();
