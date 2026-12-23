// # Workout split — weekly schedules and recovery
'use strict';

const { rankingFeatures: features, context } = require('../models/recurrence');
const predictRank = require('../models/adaptive');
const hour = 3600000;

// # Calendar — convert a local date to a day number
function day(t) {
  const d = new Date(t);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
}

// # Workout ranking — learn from earlier training dates
function ranker(rows, now) {
  const grouped = new Map();
  for (const r of rows) {
    const d = day(r.ms);
    if (!r.exercise || !r.sets.length || d >= day(now)) continue;
    if (!grouped.has(d)) grouped.set(d, Object.create(null));
    const counts = grouped.get(d);
    counts[r.exercise] = (counts[r.exercise] || 0) + r.sets.length;
  }
  // # Sort training days before deriving history features
  const history = [...grouped].sort((a, b) => a[0] - b[0]);
  const ctx = context(history, day(now));
  // # Return a scoring function for each exercise ID
  return (id) => {
    const x = features(history, day(now), id, ctx);
    return x ? predictRank(x) : null;
  };
}

// # Workload — combine duration, sets and effort
function effortLoad(row) {
  // # Combine effort ratings across a session
  const effort = row.sets.length ? row.sets.reduce((n, s) => n + (s.rpe || 5), 0) / row.sets.length : 5;
  return (
    Math.max(row.sets.length, (row.duration || 0) / 6) * (effort / 7) * (row.feedback === 'hard' ? 1.3 : 1)
  );
}

// # Recovery — compare recent effort with the usual workload
function workload(rows, now) {
  const recent = [],
    past = new Map();
  for (const r of rows) {
    const age = now - r.ms;
    if (age < 0 || age >= 30 * 24 * hour) continue;
    if (age < 48 * hour) recent.push(r);
    else if (day(r.ms) < day(now) - 2) {
      const d = day(r.ms);
      past.set(d, (past.get(d) || 0) + effortLoad(r));
    }
  }
  // # Weight the workload by time since training
  const load = recent.reduce((s, r) => s + effortLoad(r) * (now - r.ms < 24 * hour ? 1 : 0.55), 0);
  // # Count recent sets
  const sets = recent.reduce((s, r) => s + r.sets.length, 0);
  // # Sort past daily loads to calculate a median
  const values = [...past.values()].filter((v) => v > 0).sort((a, b) => a - b);
  const n = values.length;
  const typical = n >= 5 ? (values[(n - 1) >> 1] + values[n >> 1]) / 2 : null;
  const reasons = [];
  const high = sets >= 18 || load >= 18;
  if (sets >= 9 || load >= 9) reasons.push('Recent training volume');
  // # Flag difficult session feedback
  if (recent.some((r) => r.feedback === 'hard')) reasons.push('Difficult session');
  // # Check for several high-effort sets within one day
  if (recent.some((r) => now - r.ms < 24 * hour && r.sets.filter((s) => s.rpe >= 9).length >= 3))
    reasons.push('Repeated high effort');
  if (typical && load >= Math.max(5, 1.6 * typical)) reasons.push('Above your usual training day');
  return {
    load: Math.round(load * 10) / 10,
    automatic: high ? 'high' : reasons.length ? 'moderate' : 'fresh',
    observed: recent.length,
    reasons,
    baselineDays: n,
    typical: typical === null ? null : Math.round(typical * 10) / 10,
  };
}
const { timedOptions, compatible } = require('./movement-options');
const activities = {
  'easy-walk': ['Cardio', 'Easy walk', 'Walk at a comfortable pace. Slow down as needed.'],
  march: ['Cardio', 'March in place', 'Use small steps at an easy pace. Pause as needed.'],
  'shoulder-rolls': [
    'Mobility',
    'Shoulder rolls',
    'Slowly circle the shoulders in both directions. Pause between short rounds.',
  ],
  'ankle-circles': [
    'Mobility',
    'Seated ankle circles',
    'Sit on a stable chair and circle one ankle at a time. Change direction and sides.',
  ],
  balance: [
    'Mobility',
    'Supported weight shifts',
    'Hold a stable support and gently shift weight from side to side. Keep both feet down.',
  ],
  'calf-stretch': [
    'Flexibility',
    'Wall calf stretch',
    'With hands on a wall, step one foot back and keep the heel down. Alternate short gentle holds on each side.',
  ],
  'chest-stretch': [
    'Flexibility',
    'Seated chest stretch',
    'Sit tall and gently draw your shoulders back. Release and repeat with rests.',
  ],
};
// # Turn timed activity definitions into planner entries
const activityList = Object.entries(activities).map(([id, [kind, name]]) => ({
  id,
  kind,
  name,
  level: 'beginner',
  gear: [],
}));
for (const item of timedOptions) {
  const { id, kind, name, manual } = item;
  const detail =
    kind === 'Flexibility'
      ? 'Use short, comfortable stretches with pauses. The time includes both sides and rests.'
      : kind === 'Mobility'
        ? 'Move through a comfortable range in short rounds.'
        : manual
          ? 'Use short rounds with breaks. The time includes rest.'
          : 'Use a comfortable pace with breaks as needed.';
  activities[id] = [kind, name, detail];
  activityList.push(item);
}
// # Index timed movements for quick lookup
const timedCatalog = new Map(activityList.map((e) => [e.id, e]));

// # Timed activity — assemble a schedule entry
function timed(id, minutes) {
  const [kind, name, detail] = activities[id];
  const item = timedCatalog.get(id);
  return {
    id,
    kind,
    name,
    detail,
    minutes,
    instructions: item.instructions,
  };
}
// Use a date-based rotation so opening a preview or logging a set cannot
// change the other slots. Keep strenuous choices out of automatic rotation.

// # Timed activity — choose a favourite or rotate options
function chooseTimed(kind, p, date, slot, fallback, limited) {
  if (limited) return fallback;
  const preferred = timedCatalog.get(p.preferred?.[kind]);
  if (preferred?.kind === kind && compatible(preferred, p)) return preferred.id;
  // # Keep timed choices compatible with the selected settings
  const choices = timedOptions.filter((e) => e.kind === kind && !e.manual && compatible(e, p));
  const cycle = Math.floor((date - (p.anchor ?? date)) / 7);
  // # Include the default movement in the rotation
  const ids = [fallback, ...choices.map((e) => e.id)];
  return ids[(((cycle + slot) % ids.length) + ids.length) % ids.length];
}

// # Workout split — S is strength, C is cardio, a dash is rest
const patterns = {
  2: 'S--S---',
  3: 'S-C-S--',
  4: 'SC-S-C-',
  5: 'SCS-CS-',
  6: 'SCSCSC-',
};
const lower = ['glutes', 'quadriceps', 'hamstrings', 'calves', 'adductors', 'abductors'];

// # Workout planner — build the next seven days
function week(settings, rows, profile, now, suggest) {
  // # Weekly cycle — saved start date keeps the split stable between logins.
  const anchor = settings.anchor ?? day(now);
  const pattern = patterns[settings.days || 4];
  const used = new Map(),
    out = [];
  for (let i = 0; i < 7; i++) {
    const time = new Date(now);
    time.setDate(time.getDate() + i);
    const date = day(time),
      slot = (((date - anchor) % 7) + 7) % 7;
    let type = pattern[slot];
    const current = i === 0;
    const p = {
      ...settings,
      fatigue: current && settings.checkDay === date ? settings.fatigue : 'fresh',
    };
    const live = suggest(p, rows, +time, profile);
    // Keep today's original slots after logging. New fatigue and overlap can only remove work.
    const done = current ? rows.filter((r) => day(r.ms) === date && r.exercise) : [];
    // Rebuild today's original slots so skipping cannot silently insert another lift.
    const skipped = new Set((settings.skips || []).filter((s) => s.day === date).map((s) => s.exercise));
    // # Remove today’s skips when reconstructing the original schedule
    const original = {
      ...p,
      skips: (p.skips || []).filter((s) => s.day !== date),
    };
    // # Rebuild the original plan without today’s completed entries
    const plan =
      done.length || skipped.size
        ? suggest(
            original,
            rows.filter((r) => !done.includes(r)),
            +time,
            profile,
          )
        : live;
    const recovery = live.rest || type === '-';
    const entry = {
      date: new Date(date * 86400000).toISOString().slice(0, 10),
      title: 'Rest',
      items: [],
      minutes: 0,
    };
    // # Sum actual minutes already recorded
    entry.logged = done.reduce((s, r) => s + (r.duration || 0), 0);
    entry.minutes = entry.logged;
    entry.remaining = 0;
    out.push(entry);
    if (recovery) {
      if (type !== '-') entry.title = 'Recovery';
      continue;
    }
    const limit = Math.min(settings.minutes || 30, plan.lighter ? 20 : 60);
    const senior = profile?.age >= 65;
    const defaultWalk =
      (profile?.sport && /run|football|athletic/i.test(profile.sport)) || senior
        ? 'easy-walk'
        : p.place === 'home'
          ? 'march'
          : 'easy-walk';
    const limited = senior || plan.lighter;
    const walk = chooseTimed('Cardio', p, date, slot, defaultWalk, limited);
    const warm = chooseTimed(
      'Mobility',
      p,
      date,
      slot,
      senior ? 'balance' : slot % 2 ? 'ankle-circles' : 'shoulder-rolls',
      limited,
    );
    const stretch = chooseTimed(
      'Flexibility',
      p,
      date,
      slot,
      slot % 2 ? 'chest-stretch' : 'calf-stretch',
      limited,
    );
    const extra = profile?.goal === 'lose' || settings.days === 2;

    // # Strength day — prioritise the split and avoid repeating muscles
    if (type === 'S') {
      const nth = pattern.slice(0, slot).split('S').length - 1;
      const split = pattern.split('S').length > 3 ? ['Upper', 'Lower', 'Full body'][nth] : 'Full body';
      // # Balance movement priority, preferences and muscle split
      const score = (e) =>
        e.priority -
        (used.get(e.id) || 0) * 2 +
        (e.id === p.preferred?.Strength && !used.has(e.id) && !plan.lighter ? 100 : 0) +
        (split === 'Full body' ? 0 : lower.includes(e.muscle) === (split === 'Lower') ? 2 : 0);
      // # Rank only available exercises
      const options = plan.pool.filter((e) => e.available).sort((a, b) => score(b) - score(a));
      const picks = [],
        muscles = new Set();
      const count = limit <= 20 ? 1 : limit <= 30 || settings.days === 2 ? 2 : 3;
      for (const e of options) {
        // # Avoid overlap with previously selected muscles
        if (muscles.has(e.muscle) || e.secondary.some((m) => muscles.has(m))) continue;
        picks.push(e);
        muscles.add(e.muscle);
        used.set(e.id, (used.get(e.id) || 0) + 1);
        if (picks.length === count) break;
      }
      if (picks.length) {
        entry.title = plan.lighter ? 'Light strength' : split + ' strength';
        const cardio =
          extra && picks.length < 3 ? Math.min(8, Math.floor(limit / 4), limit - 6 - 4 * picks.length) : 0;
        const block = Math.min(12, Math.floor((limit - 6 - cardio) / picks.length));
        entry.items.push(timed(warm, 3));
        for (const e of picks)
          entry.items.push({
            kind: 'Strength',
            id: e.id,
            name: e.name,
            minutes: block,
            reason: e.reason,
            next: e.next,
            steps: e.steps,
            muscle: e.muscle,
          });
        if (cardio) entry.items.push(timed(walk, cardio));
        entry.items.push(timed(stretch, 3));
      } else {
        entry.title = 'Recovery';
        continue;
      }
    } else {
      entry.title = 'Cardio + mobility';
      entry.items = [
        timed(warm, 3),
        timed(walk, Math.min(limit - 6, plan.lighter ? 10 : profile?.goal === 'lose' ? 35 : 25)),
        timed(stretch, 3),
      ];
    }

    // # Workout duration — count completed work and exclude skips
    if (done.length || skipped.size) {
      let remaining = limit - entry.logged;
      // # Track completed movements by ID
      const complete = new Set(done.map((r) => r.exercise));
      // # Check whether strength work has already been logged
      const loggedStrength = done.some((r) => r.sets.length);
      for (const e of entry.items) {
        e.done = complete.has(e.id);
        if (e.done) {
          // # Replace planned time with actual minutes
          e.minutes = done.filter((r) => r.exercise === e.id).reduce((s, r) => s + r.duration, 0);
          continue;
        }
        if (skipped.has(e.id)) {
          e.skip = true;
          e.manualSkip = true;
          continue;
        }
        // # Find the movement in the updated recovery assessment
        const lift = e.kind === 'Strength' ? live.pool.find((c) => c.id === e.id) : null;
        if (remaining < e.minutes || (lift && !lift.available) || (live.lighter && loggedStrength && lift)) {
          e.skip = true;
        } else {
          remaining -= e.minutes;
          if (lift) e.next = lift.next;
        }
      }
    }
    // # Count remaining time only for unfinished, unskipped items
    entry.remaining = entry.items.filter((e) => !e.skip && !e.done).reduce((n, e) => n + e.minutes, 0);
    entry.minutes = entry.logged + entry.remaining;
  }
  return out;
}

module.exports = {
  day,
  ranker,
  week,
  workload,
  activities,
  activityList,
  timedCatalog,
};
