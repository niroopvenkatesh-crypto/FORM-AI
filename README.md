# FORM AI · Start here

See [Step 14 setup, security and results](docs/STEP14.md). Run `npm.cmd run evaluate` for the model scores.

Open the **extracted folder containing server.js** in VS Code. Press **Ctrl+Shift+F** and search for a heading such as `# Meal planner`. Use **Ctrl+P** to open a filename and **Ctrl+Shift+O** to jump to a function.

## Run on your laptop

1. With Node.js 24 installed, double-click `start.bat` or run `node server.js` in the extracted folder. Open [localhost:3000](http://localhost:3000).
2. Register or sign in. For admin access, run `setup-admin.bat`, enter your registered email and refresh the dashboard.
3. To keep an existing account, stop the old server, back up the data folder and put a copy of `fitlog.sqlite` and any matching `-wal` and `-shm` files in the new data folder before launch. A fresh installation creates an empty account database.

## Viva shortcuts in VS Code on Windows

| Shortcut | Use |
| --- | --- |
| **Ctrl + Shift + F** | Search the entire project folder for a feature |
| **Ctrl + F** | Search the current file |
| **Ctrl + P** | Open a file by name |
| **Ctrl + Shift + O** | Jump to a function in the current file |
| **F12** | Go to the definition of the selected function |

Open the extracted folder. Search for `# Meal planner`, `# KNN`, `# XGBoost`, `# Workout split`, `# Login` or `# Admin`. To focus on server logic, set **files to include** to `backend/**,server.js`. For training, use `ml/**`.

## Navigate the dashboard

Overview shows today’s workout and meal totals. Select either card to open that plan. The sidebar shows one page at a time. Use Progress for charts and Library for reference data.

In Workouts, choose a location and select **Create my plan**. Expand **Workout settings** to change it later. **Instructions** opens the exercise guidance and video. Choose **Record sets** for a lift or **Log minutes** for a timed activity. **Quick log a workout** is below the planner.

To correct a log, open **Progress → Workout history**. Choose **Delete** next to the exercise and confirm. This permanently removes that entry and its sets. Other exercises stay in the log. Select **Show older entries** for earlier dates.

On the first launch after upgrading, FORM moves the details of older custom workouts into individual logs. It keeps the original log IDs, dates, sets and profile snapshots. The server checks foreign keys before committing each upgrade. If an upgrade fails, keep your backup and check the reported table before retrying.

In Meal planner, select a date and use **Edit meal** to see more nutrition details, adjust servings or swap a dish. In Rep predictor, open **How the estimate works** for the data source.

Search for `# Sidebar navigation` in [app.js](frontend/scripts/app.js) to see how the URL selects a page without clearing forms.

## Find a feature during the demo

| Search in VS Code | Open this file | What to show |
| --- | --- | --- |
| `# Dashboard` | [app.js](frontend/scripts/app.js) | `render` updates weekly totals and progress |
| `# Session counting` | [activity.js](backend/workouts/activity.js) | `groupSessions` starts a session on a new day or after a gap of at least 90 minutes |
| `# Workout planner` | [coach.js](backend/workouts/coach.js) | `suggest` checks recovery, equipment and experience before choosing exercises |
| `# Workout split` | [schedule.js](backend/workouts/schedule.js) | `patterns` and `week` arrange strength, cardio and rest for 2–6 training days |
| `# Workout ranking` | [recurrence.js](backend/models/recurrence.js) and [adaptive.js](backend/models/adaptive.js) | `features` describes past training and `score` applies XGBoost |
| `# KNN` | [model.js](backend/models/model.js) | `predict` compares weight and RPE with all exact matches or the five closest sets including ties, then blends recent matches with the recent exercise trend |
| `# Meal planner` | [planner.js](backend/nutrition/planner.js) | `makePlan` selects and portions meals across a week |
| `# Ingredient exclusions` | [allergens.js](backend/nutrition/allergens.js) | `screen` checks a meal before ranking |
| `# Meal ranking` | [recommend.js](backend/nutrition/recommend.js) | `rankMenu` combines meal type, favourites and ratings |
| `# Food log` | [personal.js](backend/accounts/personal.js) | `personalRoute` keeps recorded intake separate from planned meals |
| `# Login` | [server.js](server.js) | `passwordMatches` checks the password and `createSession` signs the member in |
| `# Admin` | [administration.js](backend/accounts/administration.js) | `report` loads summaries and `change` updates access or visibility |
| `# Database` | [database.js](backend/database.js) | `openDatabase` creates the main SQLite tables and starter records |

**RPE** means **Rating of Perceived Exertion**. The member rates the effort of a set from 1 to 10. The rep predictor uses this rating alongside the load.

## Explain the expanded predictor

Open [rep-library.js](backend/models/rep-library.js) to see how the predictor chooses between three public histories. [model.js](backend/models/model.js) uses weight and RPE where available. For mixed histories, the form hides RPE when only a weight estimate is available at that load. If a supplied RPE is unused, the result explains why. Personal predictions use only that account’s sets. Run `node ml/evaluation/validate-load.js` to compare weight-only KNN with an exercise average on later dates.

## Walk through the meal planner

1. Show the controls in [index.html](frontend/pages/index.html). In [meals.js](frontend/scripts/meals.js), `generatePlan` requests a week.
2. Search [server.js](server.js) for `/api/meal-plan`. The server loads preferences, ratings and recent activity for the signed-in member.
3. Open `makePlan` in [planner.js](backend/nutrition/planner.js). It filters unsuitable meals, ranks eligible choices and scales portions. [personal.js](backend/accounts/personal.js) preserves edits in `planDays`.
4. Go back to `renderPlan` in [meals.js](frontend/scripts/meals.js) to show how the selected day appears.

## Folders and checks

- [frontend](frontend/) contains pages, scripts and styles. [backend](backend/) contains account, workout, nutrition and model code.
- [ml](ml/) separates data preparation, training and evaluation. [data](data/README.md) explains the datasets and saved models.
- [tests](tests/) contains the automated tests. Run `node --test` from the extracted folder. Use `node ml/evaluation/verify-ranking.js` to verify saved ranking results.
- [docs](docs/) contains the [user guide](docs/USER_GUIDE.md) and [validation notes](docs/VALIDATION.md). For a fresh comparison, start the app once, then run `python ml/evaluation/FORM_AI_Benchmark.py` with NumPy and scikit-learn 1.8.0 installed. The demo itself runs with Node.js alone.

## Verification

Run these commands in the extracted folder with Node.js 24.

| Command | Checks |
| --- | --- |
| `npm test` | Automated tests, including HTTP tests on a temporary local server |
| `npm run test:api` | Run the HTTP tests separately with isolated SQLite data |
| `npm run verify` | Reproduce the saved ranking precision on three histories |
| `node ml/evaluation/validate-load.js` | Compare weight-only predictions with the exercise mean |
| `node ml/evaluation/validate-reps.js` | Refresh `data/rep-validation.json` from the original dated sets |
| `npm run test:ui` | Run the headless Chrome walkthrough on a temporary copy |

For development checks, run `npm ci`, `npm run lint` and `npm run format:check`. The check uses installed Google Chrome by default. Set `CHROME_PATH` to select another Chrome executable. The walkthrough creates a temporary member, exercises the dashboard and removes its test database on exit. DM Sans and Manrope load from the local server. The Latin variable fonts and their SIL Open Font Licenses are in `frontend/fonts`. External tutorial links still require internet access.
