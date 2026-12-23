// # FORM AI server — start here for API requests
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connect: openDatabase } = require('./backend/schema');
const cfg = require('./backend/config');
const exercises = require('./data/exercises.json');

// # Database — keep account data in the existing data folder
const ROOT = __dirname;
const DB_DIR = path.join(ROOT, 'data');
fs.mkdirSync(DB_DIR, { recursive: true });
const db = openDatabase(path.join(DB_DIR, 'fitlog.sqlite'));

// # Meal planner — combine database meals with the recipe library
const { groups: allowedAllergens, library } = require('./backend/nutrition/allergens');
const foodLibrary = library();
const extraMeals = require('./backend/nutrition/menu');
// # Combine database meals with the recipe catalogue
const getMenu = () => db.prepare('SELECT * FROM meals').all().concat(extraMeals);
const { energy } = require('./backend/nutrition/recommend');

// # Database — set up workout and profile tables
const coach = require('./backend/workouts/coach');

const personal = require('./backend/accounts/personal');

// # Meal planner — load targets, favourites and ratings
function extras(id) {
  const row = db.prepare('SELECT targets FROM meal_targets WHERE user_id=?').get(id);
  // # Collect ratings, calorie settings and favourite meal IDs
  return {
    ratings: personal.ratings(db, id),
    energy: db.prepare('SELECT base,mode,amount FROM energy_settings WHERE user_id=?').get(id),
    targets: JSON.parse(row?.targets || '{}'),
    favourites: db
      .prepare('SELECT meal_id FROM favourite_meals WHERE user_id=?')
      .all(id)
      .map((r) => r.meal_id),
  };
}

// # Dataset import — read quoted CSV fields
function parseCsv(text) {
  const rows = [];
  let row = [],
    field = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field.length || row.length) {
    row.push(field.replace(/\r$/, ''));
    rows.push(row);
  }
  if (rows.length < 2) return [];
  // # Trim CSV column names
  const headers = rows.shift().map((x) => x.trim());
  // # Ignore empty rows and match fields to headers
  return rows
    .filter((r) => r.some((x) => x.trim()))
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] || '').trim()])));
}

// # Dataset import — seed each archive once
function importWorkoutDataset() {
  const source = path.join(ROOT, 'data', 'kaggle', 'cleaned_workouts.csv'),
    key = 'kaggle-workout-archive-v1';
  if (!fs.existsSync(source) || db.prepare('SELECT 1 FROM dataset_imports WHERE dataset_key=?').get(key))
    return;
  const rows = parseCsv(fs.readFileSync(source, 'utf8'));
  const insert = db.prepare(
    'INSERT INTO dataset_workout_sets(session_title,start_time,end_time,exercise_title,superset_id,set_index,set_type,weight_kg,reps,rpe) VALUES(?,?,?,?,?,?,?,?,?,?)',
  );
  // # Keep missing measurements distinct from zero
  const num = (v) => (v === '' ? null : Number(v));
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare('SELECT 1 FROM dataset_imports WHERE dataset_key=?').get(key)) {
      db.exec('COMMIT');
      return;
    }
    for (const x of rows) {
      if (!x.exercise_title) continue;
      insert.run(
        x.title || 'Workout',
        x.start_time || '',
        x.end_time || '',
        x.exercise_title,
        x.superset_id || null,
        num(x.set_index),
        x.set_type || null,
        num(x.weight_kg),
        num(x.reps),
        num(x.rpe),
      );
    }
    const total = db.prepare('SELECT COUNT(*) AS n FROM dataset_workout_sets').get().n;
    db.prepare('INSERT INTO dataset_imports(dataset_key,row_count) VALUES(?,?)').run(key, total);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
importWorkoutDataset();

// # Rep predictor — index imported sets for KNN
const originalPredictor = require('./backend/models/model').buildModel(
  db
    .prepare('SELECT exercise_title,weight_kg,reps,rpe,start_time FROM dataset_workout_sets')
    .all()
    .map((row) => ({
      ...row,
      // Use the calendar date in the imported log, independent of the server zone.
      day: Date.parse(row.start_time.split(', ').slice(0, 2).join(', ') + ' UTC'),
    })),
);
const { expandPredictor } = require('./backend/models/rep-library');
const { publicLogs } = require('./backend/models/history-file');
const predictor = expandPredictor(
  originalPredictor,
  publicLogs(require('./data/rep-logs.json'), process.env.FORM_PUBLIC_LOGS),
);
const admin = require('./backend/accounts/administration');

// # Login — browser sessions and response types
const { sessions, cleanExpired, wait } = require('./backend/accounts/access').store(db);
const security = require('./backend/accounts/security').accounts(db, {
  passwordHash,
  passwordMatches,
  sessions,
});
const { cookie: COOKIE, ttl: SESSION_TTL, minute: AUTH_WINDOW } = cfg;
function allowAttempt(req, res, route, email) {
  const seconds = wait(req, route, email);
  if (!seconds) return true;
  sendJson(
    res,
    429,
    { error: 'Too many attempts. Try again in ' + seconds + ' seconds.' },
    { 'Retry-After': String(seconds) },
  );
  return false;
}
// # Allow only local HTTP authorities. Port 80 may be implicit or explicit.
function localOrigin(host, port) {
  const match = /^(localhost|127[.]0[.]0[.]1)(?::([0-9]{1,5}))?$/i.exec(host || '');
  if (!match || Number(match[2] || 80) !== port) return null;
  return 'http://' + match[1].toLowerCase() + (port === 80 ? '' : ':' + port);
}

// # Browser writes must match the local site. Command-line clients may omit Origin.
function allowedWrite(req, port) {
  if (cfg.site)
    return (
      cfg.trusted(req) &&
      req.headers.origin === cfg.site.origin &&
      req.headers['sec-fetch-site'] !== 'cross-site'
    );
  const expected = localOrigin(req.headers.host, port);
  const origin = req.headers.origin;
  if (!expected || req.headers['sec-fetch-site'] === 'cross-site') return false;
  if (origin === undefined) return true;
  return /^http:\/\//i.test(origin) && localOrigin(origin.slice(7), port) === expected;
}

const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.woff2': 'font/woff2',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

// # API responses — return JSON without caching
function sendJson(res, status, data, extra = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extra,
  });
  res.end(JSON.stringify(data));
}

// # Login — read the session cookie
function cookieValue(req, name) {
  // # Find the session token in the cookie list
  const item = (req.headers.cookie || '')
    .split(';')
    .map((x) => x.trim())
    .find((x) => x.startsWith(name + '='));
  if (!item) return null;
  try {
    return decodeURIComponent(item.slice(name.length + 1));
  } catch {
    throw clientError(400, 'Malformed session cookie.');
  }
}

// # Login — check current role and suspension
function currentUser(req) {
  const token = cookieValue(req, COOKIE);
  const session = token && sessions.get(token);
  if (!session) return null;
  // Check on every request as well as in the periodic cleanup.
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  const { id, name, email } = session;
  const status = admin.status(db, id);
  if (status === 'suspended') {
    sessions.delete(token);
    return null;
  }
  return {
    id,
    name,
    email,
    isAdmin: status === 'admin',
  };
}

// # Login — require an active session
function requireUser(req, res) {
  const user = currentUser(req);
  if (!user)
    sendJson(res, 401, {
      error: 'Please sign in to continue.',
    });
  return user;
}

// # Request errors — expose only messages intended for the client.
function clientError(status, message) {
  return Object.assign(new Error(message), { status });
}

// # Reject malformed escapes before URL normalization, including in the query.
function parseRequestUrl(target) {
  try {
    decodeURIComponent(target);
    return new URL(target, 'http://localhost');
  } catch {
    throw clientError(400, 'Malformed request URL.');
  }
}

// # API requests — cap bytes before decoding, including chunked uploads.
function readBody(req, limit = 20_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    function tooLarge() {
      // Discard the rest without closing the socket before the 413 is sent.
      req.off('data', collect);
      req.off('end', finish);
      req.resume();
      reject(clientError(413, 'Request too large.'));
    }
    function collect(chunk) {
      size += chunk.length;
      if (size > limit) return tooLarge();
      chunks.push(chunk);
    }
    function finish() {
      try {
        const body = size
          ? JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)))
          : {};
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return reject(clientError(400, 'Expected a JSON object.'));
        }
        resolve(body);
      } catch {
        reject(clientError(400, 'Invalid JSON.'));
      }
    }
    req.on('error', reject);
    if (Number(req.headers['content-length']) > limit) return tooLarge();
    req.on('data', collect);
    req.once('end', finish);
  });
}

// # Login — derive a salted password hash
function passwordHash(password, salt = crypto.randomBytes(16).toString('hex')) {
  // # Derive a salted hash asynchronously
  return new Promise((resolve, reject) =>
    crypto.scrypt(password, salt, 64, (err, key) =>
      err ? reject(err) : resolve(`${salt}:${key.toString('hex')}`),
    ),
  );
}

// # Login — compare password hashes
async function passwordMatches(password, stored) {
  const [salt, keyHex] = stored.split(':');
  const expected = Buffer.from(keyHex, 'hex');
  // # Repeat the hash with the saved salt for comparison
  const actual = Buffer.from(await passwordHash(password, salt).then((x) => x.split(':')[1]), 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

// # Login — create the browser session
function createSession(user, res) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {
    expiresAt: Date.now() + SESSION_TTL,
    id: user.id,
    name: user.name,
    email: user.email,
  });
  res.setHeader('Set-Cookie', `${COOKIE}=${token}${cfg.attributes}; Max-Age=${SESSION_TTL / 1000}`);
}
const { activityFor } = require('./backend/workouts/activity');

// # Public files — only these browser assets can be served.
const publicFiles = new Map([
  ['index.html', 'pages'],
  ['admin.html', 'pages'],
  ['login.html', 'pages'],
  ['style.css', 'styles'],
  ['dm-sans.woff2', 'fonts'],
  ['manrope.woff2', 'fonts'],
  ['admin.css', 'styles'],
  ['app.js', 'scripts'],
  ['admin.js', 'scripts'],
  ['account.js', 'scripts'],
  ['login.js', 'scripts'],
  ['dashboard.js', 'scripts'],
  ['meals.js', 'scripts'],
  ['predictor.js', 'scripts'],
  ['training.js', 'scripts'],
  ['library.js', 'scripts'],
]);

// Compute aggregates once after loading the immutable bundled records.
const datasetSummary = (() => {
  const totals = db
    .prepare(
      `SELECT COUNT(*) AS sets,COUNT(DISTINCT exercise_title) AS exercises,COUNT(DISTINCT session_title || '|' || start_time) AS sessions FROM dataset_workout_sets`,
    )
    .get();
  const topExercises = db
    .prepare(
      `SELECT exercise_title AS name,COUNT(*) AS sets,ROUND(AVG(reps),1) AS averageReps,ROUND(AVG(weight_kg),1) AS averageWeightKg,ROUND(AVG(rpe),1) AS averageRpe FROM dataset_workout_sets GROUP BY exercise_title ORDER BY sets DESC,name LIMIT 8`,
    )
    .all();
  const categories = db
    .prepare(
      `SELECT session_title AS name,COUNT(DISTINCT start_time) AS sessions,COUNT(*) AS sets FROM dataset_workout_sets GROUP BY session_title ORDER BY sessions DESC LIMIT 8`,
    )
    .all();
  return {
    source: 'Original workout log only · All three logs are counted in the AI predictor.',
    ...totals,
    topExercises,
    categories,
  };
})();
const privateHistory = require('./backend/models/private-history');
const { makePlan, compactPlan } = require('./backend/nutrition/planner');
// # API routes — match each request to its handler
const server = http.createServer(async (req, res) => {
  try {
    cfg.headers(res);
    if (!cfg.trusted(req) || (!cfg.site && !localOrigin(req.headers.host, server.address().port))) {
      req.resume();
      return sendJson(res, 403, { error: 'Untrusted host or proxy.' });
    }
    const url = parseRequestUrl(req.url);
    if (url.pathname === '/favicon.ico' && ['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(204);
      return res.end();
    }
    const writing = url.pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (writing && !allowedWrite(req, server.address().port)) {
      req.resume();
      return sendJson(res, 403, { error: 'Use the same local origin as FORM.' });
    }
    // Validate once, including optional bodies on logout and meal generation.
    const importing = url.pathname === '/api/model/history' && req.method === 'PUT' && currentUser(req);
    const payload = writing ? await readBody(req, importing ? 1050000 : 20000) : {};

    // # Login — check the current session
    if (req.method === 'GET' && url.pathname === '/api/session') {
      const user = currentUser(req);
      return sendJson(res, 200, {
        user: user || null,
      });
    }

    if (req.method === 'POST' && ['/api/forgot', '/api/reset'].includes(url.pathname)) {
      if (
        !allowAttempt(
          req,
          res,
          url.pathname,
          url.pathname === '/api/forgot' && typeof payload.email === 'string' ? payload.email : null,
        )
      )
        return;
      return sendJson(res, 200, await security.run(url.pathname.slice(5), null, payload));
    }
    // # Registration — validate a new account
    if (req.method === 'POST' && url.pathname === '/api/register') {
      const body = payload;
      if (
        typeof body.name !== 'string' ||
        typeof body.email !== 'string' ||
        typeof body.password !== 'string'
      ) {
        return sendJson(res, 400, { error: 'Provide name, email and password as text.' });
      }
      const name = body.name.trim();
      const email = body.email.trim().toLowerCase();
      const password = body.password;
      if (name.length < 2 || name.length > 60)
        return sendJson(res, 400, {
          error: 'Name must be between 2 and 60 characters.',
        });
      if (/[<>,;\x00-\x1f]/.test(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
        return sendJson(res, 400, {
          error: 'Enter a valid email address.',
        });
      if (password.length < 8 || password.length > 128)
        return sendJson(res, 400, {
          error: 'Password must be at least 8 characters.',
        });
      if (!allowAttempt(req, res, url.pathname, email)) return;
      const hashed = await passwordHash(password);
      try {
        const result = db
          .prepare('INSERT INTO users(name,email,password_hash) VALUES(?,?,?)')
          .run(name, email, hashed);
        const user = {
          id: Number(result.lastInsertRowid),
          name,
          email,
        };
        createSession(user, res);
        return sendJson(res, 201, {
          user,
        });
      } catch (e) {
        if (String(e.message).includes('UNIQUE'))
          return sendJson(res, 409, {
            error: 'An account with that email already exists. Sign in instead.',
          });
        throw e;
      }
    }

    // # Login — verify credentials
    if (req.method === 'POST' && url.pathname === '/api/login') {
      const body = payload;
      if (typeof body.email !== 'string' || typeof body.password !== 'string') {
        return sendJson(res, 400, { error: 'Provide email and password as text.' });
      }
      const email = body.email.trim().toLowerCase();
      const password = body.password;
      if (!email || email.length > 254 || !password || password.length > 128) {
        return sendJson(res, 400, { error: 'Enter a valid email and password.' });
      }
      if (!allowAttempt(req, res, url.pathname, email)) return;
      const user = db.prepare('SELECT id,name,email,password_hash FROM users WHERE email=?').get(email);
      const matches = await passwordMatches(
        password,
        user?.password_hash || '0'.repeat(32) + ':' + '0'.repeat(128),
      );
      if (
        !user ||
        !matches ||
        !db.prepare('SELECT 1 FROM users WHERE id=? AND password_hash=?').get(user.id, user.password_hash)
      )
        return sendJson(res, 401, {
          error: 'Email or password is incorrect.',
        });
      if (admin.status(db, user.id) === 'suspended')
        return sendJson(res, 403, {
          error: 'This account is suspended.',
        });
      createSession(user, res);
      return sendJson(res, 200, {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
        },
      });
    }

    // # Logout — clear the session
    if (req.method === 'POST' && url.pathname === '/api/logout') {
      const token = cookieValue(req, COOKIE);
      if (token) sessions.delete(token);
      return sendJson(
        res,
        200,
        {
          ok: true,
        },
        {
          'Set-Cookie': `${COOKIE}=${cfg.attributes}; Max-Age=0`,
        },
      );
    }

    // # Access control — require a signed-in account below
    if (url.pathname.startsWith('/api/')) {
      const user = requireUser(req, res);
      if (!user) return;

      if (url.pathname.startsWith('/api/account/')) {
        const action = url.pathname.slice('/api/account/'.length);
        const method = {
          status: 'GET',
          send: 'POST',
          verify: 'POST',
          backup: 'POST',
          password: 'PUT',
          delete: 'DELETE',
        };
        if (!Object.hasOwn(method, action) || method[action] !== req.method)
          return sendJson(res, 405, { error: 'Invalid account request.' });
        if (action !== 'status' && !allowAttempt(req, res, 'account/' + action, user.email)) return;
        const result = await security.run(action, user, payload);
        if (result.logout) res.setHeader('Set-Cookie', COOKIE + '=' + cfg.attributes + '; Max-Age=0');
        return sendJson(res, 200, result);
      }
      // # Admin — verify permissions before reading or changing accounts
      if (url.pathname === '/api/admin') {
        if (!user.isAdmin)
          return sendJson(res, 403, {
            error: 'Admin access required.',
          });
        if (req.method === 'GET') return sendJson(res, 200, admin.report(db, predictor, getMenu().length));
        if (req.method !== 'POST')
          return sendJson(res, 405, {
            error: 'Method not allowed.',
          });
        if (req.headers['x-form-admin'] !== '1')
          return sendJson(res, 403, {
            error: 'Open the local admin page to make changes.',
          });
        const body = payload;
        if (!currentUser(req)?.isAdmin)
          return sendJson(res, 403, {
            error: 'Admin access required.',
          });
        if (!admin.change(db, body, sessions))
          return sendJson(res, 400, {
            error: 'Invalid change or protected account.',
          });
        return sendJson(res, 200, {
          ok: true,
        });
      }

      // # Profile and food log — route private account data
      if (req.method === 'GET' && ['/api/archive', '/api/logs'].includes(url.pathname)) {
        const page = await readHistory(user.id, url);
        if (currentUser(req)?.id !== user.id) return sendJson(res, 401, { error: 'Sign in again.' });
        return sendJson(res, 200, page);
      }
      if (['/api/profile', '/api/intake', '/api/plan-edit', '/api/rating'].includes(url.pathname)) {
        const body = payload;
        return sendJson(
          res,
          200,
          personal.personalRoute(db, user.id, url.pathname, req.method, body, url, getMenu),
        );
      }

      // # Data library — list exercises and foods
      if (req.method === 'GET' && url.pathname === '/api/library') {
        return sendJson(res, 200, {
          exercises,
          ...foodLibrary,
        });
      }

      // # Workout planner — generate weeks and record completed activity
      if (url.pathname === '/api/training' && ['GET', 'PUT', 'POST'].includes(req.method)) {
        const body = payload;
        return sendJson(res, 200, coach.route(db, user.id, req.method, body));
      }

      if (url.pathname === '/api/model/history') {
        if (req.method === 'PUT') return sendJson(res, 200, privateHistory.replace(db, user.id, payload.csv));
        if (req.method === 'DELETE') {
          db.prepare('DELETE FROM private_history WHERE user_id=?').run(user.id);
          return sendJson(res, 200, { count: 0 });
        }
        return sendJson(res, 405, { error: 'Use PUT or DELETE.' });
      }
      // # Rep predictor — list imported and personal exercises
      if (req.method === 'GET' && url.pathname === '/api/model') {
        const own = coach.personalModel(db, user.id);
        return sendJson(res, 200, {
          algorithm: 'Recency-weighted KNN with median weight-only estimates',
          source: predictor.source,
          records: predictor.records,
          personal: own.records,
          pending: own.pending,
          imported: own.imported,
          checks: own.checks,
          exercises: [...own.exercises, ...predictor.exercises],
          k: 5,
        });
      }

      // # KNN — estimate reps using the selected history
      if (req.method === 'POST' && url.pathname === '/api/model/predict') {
        const body = payload;
        const own = coach.personalModel(db, user.id);
        // # History selection — personal exercise labels use only the signed-in member’s sets.
        const selected = own.exercises.some((x) => x.name === body.exercise) ? own : predictor;
        try {
          return sendJson(res, 200, {
            source: selected === own ? 'Your recorded sets' : 'Imported workout records',
            ...selected.predict(body.exercise, body.weight, body.rpe),
          });
        } catch (e) {
          return sendJson(res, 400, {
            error: e.message,
          });
        }
      }

      // # Quick log — visible workouts and grouped session history
      if (req.method === 'GET' && url.pathname === '/api/workouts')
        return sendJson(res, 200, {
          workouts: db.prepare(`SELECT * FROM workouts WHERE ${admin.visible} ORDER BY category,name`).all(),
        });
      // # Undo one entry only. The foreign key also removes its saved sets.
      if (req.method === 'DELETE' && url.pathname.startsWith('/api/logs/')) {
        const value = url.pathname.slice('/api/logs/'.length);
        const logId = Number(value);
        if (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(logId)) {
          return sendJson(res, 400, { error: 'Invalid workout log ID.' });
        }
        const result = db.prepare('DELETE FROM workout_logs WHERE id=? AND user_id=?').run(logId, user.id);
        if (!result.changes) return sendJson(res, 404, { error: 'Workout entry not found.' });
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'POST' && url.pathname === '/api/logs') {
        const body = payload,
          workoutId = String(body.workoutId || '');
        if (!db.prepare(`SELECT id FROM workouts WHERE id=? AND ${admin.visible}`).get(workoutId))
          return sendJson(res, 404, {
            error: 'Workout not found.',
          });
        const result = db
          .prepare('INSERT INTO workout_logs(user_id,workout_id) VALUES(?,?)')
          .run(user.id, workoutId);
        return sendJson(res, 201, {
          ok: true,
          id: Number(result.lastInsertRowid),
        });
      }

      // # Meal planner — save favourites
      if (req.method === 'PUT' && url.pathname === '/api/favourite') {
        const { id, on } = payload;
        // # Validate the favourite flag and meal ID
        if (typeof on !== 'boolean' || !getMenu().some((m) => m.id === id))
          return sendJson(res, 400, {
            error: 'Invalid meal.',
          });
        db.prepare(
          on
            ? 'INSERT OR IGNORE INTO favourite_meals VALUES(?,?)'
            : 'DELETE FROM favourite_meals WHERE user_id=? AND meal_id=?',
        ).run(user.id, id);
        return sendJson(res, 200, extras(user.id));
      }

      // # Meal planner — read or save diet preferences
      if (req.method === 'GET' && url.pathname === '/api/preferences') {
        const prefs = db
          .prepare(
            'SELECT goal,diet,daily_calories AS dailyCalories,avoid FROM user_preferences WHERE user_id=?',
          )
          .get(user.id);
        return sendJson(res, 200, {
          preferences: {
            ...extras(user.id),
            ...(prefs
              ? {
                  ...prefs,
                  avoid: JSON.parse(prefs.avoid),
                }
              : {
                  goal: 'maintain',
                  diet: 'any',
                  dailyCalories: 2000,
                  avoid: [],
                }),
          },
        });
      }
      if (req.method === 'PUT' && url.pathname === '/api/preferences') {
        const body = payload,
          goal = String(body.goal || 'maintain'),
          diet = String(body.diet || 'any'),
          calories = Number(body.dailyCalories),
          allowedGoals = ['lose', 'maintain', 'gain'],
          allowedDiets = ['any', 'vegetarian', 'vegan', 'non-vegetarian'];
        // # Reject unknown exclusion groups
        if (!Array.isArray(body.avoid) || body.avoid.some((x) => !allowedAllergens.includes(x)))
          return sendJson(res, 400, {
            error: 'Unrecognised or missing allergen selection. Preferences unchanged.',
          });
        const avoid = [...new Set(body.avoid)];
        if (
          !allowedGoals.includes(goal) ||
          !allowedDiets.includes(diet) ||
          !Number.isInteger(calories) ||
          calories < 1200 ||
          calories > 4000
        )
          return sendJson(res, 400, {
            error: 'Choose valid planner preferences and a daily target from 1,200 to 4,000 kcal.',
          });
        const e = body.energy ?? {
          base: calories,
          mode: 'direct',
          amount: 0,
        };
        try {
          if (energy(e.base, e.mode, e.amount) !== calories) throw Error('Target does not match adjustment.');
        } catch (err) {
          return sendJson(res, 400, {
            error: err.message,
          });
        }
        const targets = {};
        for (const k of ['protein', 'carbs', 'fat']) {
          const value = body.targets?.[k];
          if (value == null) continue;
          if (!Number.isInteger(value) || value < 1 || value > 1000)
            return sendJson(res, 400, {
              error: 'Use positive whole grams for macro targets.',
            });
          targets[k] = value;
        }
        db.exec('BEGIN');
        try {
          db.prepare('INSERT OR REPLACE INTO energy_settings VALUES(?,?,?,?)').run(
            user.id,
            e.base,
            e.mode,
            e.amount,
          );
          db.prepare('INSERT OR REPLACE INTO meal_targets VALUES(?,?)').run(user.id, JSON.stringify(targets));
          db.prepare(
            `INSERT INTO user_preferences(user_id,goal,diet,daily_calories,avoid) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET goal=excluded.goal,diet=excluded.diet,daily_calories=excluded.daily_calories,avoid=excluded.avoid`,
          ).run(user.id, goal, diet, calories, JSON.stringify(avoid));
          db.exec('COMMIT');
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
        return sendJson(res, 200, {
          ok: true,
        });
      }

      // # Meal planner — generate or restore the seven-day plan
      if (['GET', 'POST'].includes(req.method) && url.pathname === '/api/meal-plan') {
        const saved = db
            .prepare(
              'SELECT goal,diet,daily_calories AS dailyCalories,avoid FROM user_preferences WHERE user_id=?',
            )
            .get(user.id),
          prefs = saved
            ? {
                ...saved,
                avoid: JSON.parse(saved.avoid),
              }
            : {
                goal: 'maintain',
                diet: 'any',
                dailyCalories: 2000,
                avoid: [],
              };
        const activity = activityFor(db, user.id);

        const day = makePlan(
          getMenu(),
          {
            ...prefs,
            ...extras(user.id),
            requireIngredients: prefs.avoid.length > 0,
          },
          url.searchParams.getAll('previous'),
          activity,
        );
        if (day.error) return sendJson(res, 422, day);
        day.tasteCheck = personal.tasteCheck(db, user.id);
        personal.planDays(db, user.id, day, req.method === 'POST', url.searchParams.has('sync'));
        return sendJson(res, 200, compactPlan(day));
      }

      // # Data library — summarise imported sets
      if (req.method === 'GET' && url.pathname === '/api/dataset/summary') {
        return sendJson(res, 200, datasetSummary);
      }
      return sendJson(res, 404, {
        error: 'API route not found.',
      });
    }

    // # Pages — serve browser files and protect the admin page
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end('Method not allowed');
    }
    const requested =
      url.pathname === '/'
        ? 'login.html'
        : url.pathname === '/admin'
          ? 'admin.html'
          : decodeURIComponent(url.pathname.slice(1));
    const folder = publicFiles.get(requested);
    if (!folder)
      return sendJson(res, 404, {
        error: 'Not found',
      });
    const file = path.join(ROOT, 'frontend', folder, requested);
    if (requested === 'admin.html') {
      const viewer = currentUser(req);
      if (!viewer) {
        res.writeHead(302, {
          Location: '/login.html',
          'Cache-Control': 'no-store',
        });
        return res.end();
      }
      if (!viewer.isAdmin)
        return sendJson(res, 403, {
          error: 'Admin access required.',
        });
      res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    }
    if (requested === 'index.html' || requested === 'login.html') {
      res.setHeader('Content-Security-Policy', PAGE_CSP);
    }
    // # Read only an approved browser asset
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404, {
          'Content-Type': 'text/plain',
        });
        return res.end('Not found');
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') return res.end();
      res.end(data);
    });
  } catch (error) {
    if (error.status === 413) res.setHeader('Connection', 'close');
    if ([400, 404, 413, 503].includes(error.status))
      return sendJson(res, error.status, {
        error: error.message,
      });
    console.error(error);
    if (!res.headersSent)
      sendJson(res, 500, {
        error: 'Something went wrong. Please try again.',
      });
    else res.end();
  }
});

const readHistory = require('./backend/history').reader(path.join(DB_DIR, 'fitlog.sqlite'), server);
// # Tie background cleanup to the lifetime of the local listener.
server.once('listening', () => {
  const timer = setInterval(() => {
    try {
      cleanExpired();
    } catch (e) {
      console.error('Cleanup failed', e.code);
    }
  }, AUTH_WINDOW);
  timer.unref();
  server.once('close', () => clearInterval(timer));
});
server.once('close', () => db.close());

// # Start the app only when launched directly. Tests use a temporary copy.
if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '127.0.0.1', () =>
    console.log(`FORM Fitness Log is running at http://localhost:${port}`),
  );
  process.once('SIGINT', () => server.close());
  process.once('SIGTERM', () => server.close());
}

module.exports = { server, allowedWrite };
