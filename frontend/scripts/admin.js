// # Admin — member and exercise controls
'use strict';

// # Find an admin control by ID
const $ = (id) => document.getElementById(id);
let report,
  tab = 'users',
  pending = false;
// # Admin navigation — each tab owns its search hint and table headings
const tabs = {
  users: [
    'Member accounts',
    'Suspending a member signs them out.',
    'Search name or email',
    ['Member', 'Joined', 'Access', 'Action'],
  ],
  workouts: [
    'Quick Log exercises',
    'Visibility changes apply on refresh. Existing workout history is preserved.',
    'Search exercises',
    ['Exercise', 'Category', 'Visibility', 'Action'],
  ],
  imported: [
    'Imported workout sets',
    'Public sets only · 3 valid sets needed per exercise.',
    'Search dataset',
    ['Exercise', 'Imported', 'KNN records', 'Prediction'],
  ],
};

// # Admin — create a text element
function node(parent, tag, text, cls) {
  const child = document.createElement(tag);
  if (text !== undefined) child.textContent = text;
  if (cls) child.className = cls;
  parent.append(child);
  return child;
}

// # Admin — platform totals and weekly activity
function metrics() {
  $('stats').replaceChildren();
  const { users, days, imported, menuCount, librarySize } = report;

  // # Admin — build a summary card
  function metric(label, n, detail) {
    const block = node($('stats'), 'article');
    node(block, 'p', label);
    node(block, 'strong', n.toLocaleString());
    node(block, 'p', detail);
    return block;
  }
  // # Count accounts and display their roles
  metric(
    'Accounts',
    users.length,
    users.filter((x) => x.status === 'admin').length +
      ' admin · ' +
      users.filter((x) => x.status === 'suspended').length +
      ' suspended',
  );
  // # Add daily sessions for the week
  const total = days.reduce((s, x) => s + x.count, 0);
  const chart = node(metric('Workouts', total, 'Last 7 days'), 'div', undefined, 'chart');
  // # Scale chart bars against the busiest day
  const max = Math.max(1, ...days.map((x) => x.count));
  for (const d of days) {
    const bar = node(chart, 'i');
    bar.style.height = Math.max(4, (d.count / max) * 100) + '%';
    bar.style.opacity = d.count ? '1' : '0.25';
    bar.title = d.day + ' · ' + d.count + ' workouts';
  }
  metric('Exercise library', librarySize, menuCount + ' meals in planner');
  // # Summarise imported records and eligible lifts
  metric(
    'Imported sets',
    imported.reduce((s, x) => s + x.sets, 0),
    imported.filter((x) => x.usable).length + ' of ' + imported.length + ' lifts in KNN',
  );
}

// # Admin — search accounts, workouts and dataset entries
function render() {
  if (!report) return;
  const [title, help, placeholder, columns] = tabs[tab];
  $('search').placeholder = placeholder;
  $('help').textContent = help;
  const q = $('search').value.trim().toLowerCase();
  // # Apply the search text to the active tab
  const items = report[tab].filter((x) =>
    [x.name, x.email, x.category].some((v) => v?.toLowerCase().includes(q)),
  );
  $('title').textContent = title + ' (' + items.length + ')';
  const list = $('list');
  list.replaceChildren();
  const labels = node(list, 'div', undefined, 'row labels');
  // # Create column headings for the selected table
  columns.forEach((label) => node(labels, 'span', label));
  if (!items.length)
    node(list, 'p', q ? 'No matches. Try another search.' : 'No records available.', 'empty');
  for (const item of items) {
    const row = node(list, 'div', undefined, 'row');
    const first = node(row, 'div', undefined, 'person');
    if (tab === 'users') node(first, 'span', item.name[0].toUpperCase(), 'avatar');
    const info = node(first, 'div');
    node(info, 'b', item.name);

    // # Admin — confirm a change
    function action(label, detail, payload) {
      const btn = node(row, 'button', label);
      btn.setAttribute('aria-label', label + ' ' + item.name);
      // # Request confirmation before changing access or visibility
      btn.onclick = () => {
        if (pending) return;
        const dialog = document.querySelector('dialog');
        $('confirm-title').textContent = label + ' ' + item.name + '?';
        $('detail').textContent = detail;
        $('confirm').textContent = label;
        dialog.returnValue = '';
        // # Apply only confirmed changes
        dialog.onclose = () => {
          if (dialog.returnValue === 'ok') load(payload, label + ' applied to ' + item.name + '.');
        };
        dialog.showModal();
      };
    }
    if (tab === 'users') {
      node(info, 'p', item.email);
      node(row, 'span', item.joined, 'muted');
      const held = item.status === 'suspended';
      node(
        row,
        'span',
        held ? 'Suspended' : item.status === 'admin' ? 'Admin' : 'Member',
        held ? 'warn' : 'good',
      );
      if (item.status === 'admin') node(row, 'span', 'Protected', 'muted');
      else
        action(
          held ? 'Restore' : 'Suspend',
          item.email +
            (held
              ? ' will be able to sign in again.'
              : ' will be signed out immediately. Saved records will be kept.'),
          {
            action: 'account',
            id: item.id,
            suspended: !held,
          },
        );
    } else if (tab === 'workouts') {
      node(info, 'p', item.duration + ' min · ' + item.level);
      node(row, 'span', item.category);
      node(row, 'span', item.visible ? 'Visible' : 'Hidden', item.visible ? 'good' : 'muted');
      action(item.visible ? 'Hide' : 'Show', 'This changes Quick Log for all members.', {
        action: 'workout',
        id: item.id,
        visible: !item.visible,
      });
    } else {
      node(row, 'span', item.sets + ' sets');
      node(row, 'span', item.usable + ' usable');
      node(row, 'span', item.usable ? 'Ready' : 'Too few sets', item.usable ? 'good' : 'warn');
    }
  }
}

// # Admin — send an authenticated request
async function request(payload) {
  const r = await fetch(
    '/api/admin',
    payload
      ? {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Form-Admin': '1',
          },
          body: JSON.stringify(payload),
        }
      : {
          cache: 'no-store',
        },
  );
  if ([401, 403].includes(r.status)) {
    location.replace('/');
    throw Error('Access denied.');
  }
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
}

// # Admin — refresh after changes
async function load(payload, message = '') {
  if (pending) return;
  pending = true;
  $('refresh').disabled = true;
  try {
    if (payload) await request(payload);
    report = await request();
    metrics();
    render();
    $('message').textContent = message;
  } catch (err) {
    $('message').textContent = err.message + ' Refresh to check the current state.';
  } finally {
    pending = false;
    $('refresh').disabled = false;
  }
}
// # Switch between members, workouts and datasets
document.querySelectorAll('[data-tab]').forEach(
  (btn) =>
    (btn.onclick = () => {
      tab = btn.dataset.tab;
      // # Expose the selected tab to assistive technology
      document.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-pressed', x === btn));
      $('search').value = '';
      $('message').textContent = '';
      render();
    }),
);
$('search').oninput = render;
// # Refresh the report on demand
$('refresh').onclick = () => load(null, 'Updated just now.');
// # End the admin session
$('logout').onclick = async () => {
  try {
    await fetch('/api/logout', {
      method: 'POST',
    });
    location.replace('/');
  } catch {
    $('message').textContent = 'Sign out failed. Try again.';
  }
};
// # Refresh access when returning from browser history
window.onpageshow = (e) => {
  if (e.persisted) location.reload();
};
load();
