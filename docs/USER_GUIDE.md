# FORM AI · Profile, meals and training

Run all commands from the FORM folder. Open the [code map](../README.md) for setup and feature locations. Start FORM once to create the local database. Before switching folders, stop the server and back up your own `data/fitlog.sqlite`. Keep that file private.

## Local administration

1. Start FORM and register or sign in using your own account.
2. Double-click `setup-admin.bat` in the same folder and enter that account's email. Alternatively run `node backend/accounts/setup-admin.js` from that folder.
3. Refresh FORM and choose **Admin** in the sidebar. The direct route is `/admin`.
4. To remove the role locally, run `node backend/accounts/setup-admin.js your-email@example.com --revoke` using the registered address.

Only grant the role to a known account. There is no default admin password. Anyone with write access to the project and its local database can control roles. Keep this installation on your own computer.

The admin page lists account names, emails, join dates and access status. Suspending members ends their sessions. Restoring access allows a fresh sign-in. Quick Log visibility affects the entire app and preserves earlier records. The dataset tab shows imported exercise counts and records used by KNN. The seven-day total groups workouts separately per member using the same 90-minute rule as the dashboard.

## Meal planner

Week plan opens on today. Select a date for its planned calories and macros. Use **Edit meal** to adjust portions, swap dishes or rate a meal. Changes to servings and swaps save automatically. Use **Log eaten** to record a meal you ate today. Check **Food log** for recorded totals and **History** for past plans.

Open **Settings** to adjust your goal, eating style, calorie plan, macros and ingredient exclusions. Select **Generate week** to apply your preferences. **Discard changes** reloads the saved settings. The **How your plan was chosen** section shows workout context and the estimated weekly average.

## Exercise preferences

Open Workouts and confirm **Available equipment**. Open **Exercise preferences** to choose one preferred movement each for strength, cardio, warm-up and cool-down. Save with **Update week**. The available list changes with equipment and experience. A preferred strength exercise receives priority on eligible days. Recovery, session limits and the type of day still apply.

The planner offers 619 distinct movements across 544 strength, 17 cardio, 20 mobility and 38 flexibility options. Automatic mode rotates timed movements across days and weeks. Some specialised activities require explicit selection. Lighter days and the existing 65+ routine use the original timed options. Record sets for strength and minutes for timed activities. The rep predictor uses its own smaller dataset and personal strength records.

## Using the dashboard

1. Open Fitness profile in Overview. Sport is optional. The adult estimate requires age, height, weight, usual activity and an equation. The manual option skips the estimate. Apply to meal planner previews the estimate and editable macros. Generate week commits the target. Recomposition uses maintenance as a starting point. Sport is recorded for reference. Activity level includes sports.
2. Food log records consumption separately from plans. Log eaten adds one displayed portion. Use Add food for actual quantities different from the plan, or to log another food. Remove entries to correct mistakes. Remaining calories use the saved target minus recorded intake. Dates outside saved plans fall back to the current target. Missing macros are flagged. No workout calories are automatically added.
3. The week rolls forward by date, preserving eligible saved dishes and manual portions. Regenerating stores the previous selections in Saved meal plans. Ratings from 1 to 5 refit a small per-account linear model from the current rating history on top of 51 meal features. The score affects future rankings. A rating of 1 de-prioritises a dish. Ratings are preferences, not ingredient exclusions. The base model stays fixed. Personal preference accuracy is unvalidated.
4. In Workouts, choose home or gym, experience, current fatigue and actual equipment. Gym preselects common gear. Review selections and instructions before use. A rules-based planner filters 544 strength movements and ranks them using recent feedback. The full library still has 887 exercises. Equipment tags are approximate. The planner uses a 48-hour window for recent muscle groups. Nine recent logged sets or moderate fatigue reduce the shortlist. Eighteen sets or high fatigue trigger a recovery screen. These are software defaults, not medical assessments. Update fatigue before each session. Do not train through pain.
5. Record actual completed sets, with consistent load units and RPE from 1 to 10. A session counts as one workout entry. Do not also quick-log the same exercise. Burn is optional. An unreported value contributes zero to the calorie sum. Two comparable easy sessions separated by at least 48 hours, with low fatigue, matched loads, reps and sets and RPE up to 7, can prompt one extra rep or a small load step after recovery. Difficult feedback prompts a lighter effort. These are conservative heuristics. The UI displays the most recent 30 detailed sessions.
6. The predictor adds each exercise once your account has three recorded sets for it. It uses recorded weight, RPE and repetitions only, with all exact matches or the five nearest neighbours including ties. You can enter any weight from 0 kg up to the highest recorded weight for that exercise. Demo and personal rows remain separate. Three sets enable estimation but do not validate accuracy. Only the predictor uses KNN. The exercise shortlist uses feedback rules.

## Estimate assumptions

The maintenance formula uses Health Canada adult DRI equations (age 19 and over). It is unsuitable for pregnancy or breastfeeding. Estimated maintenance can differ substantially from individual needs. The macro calculator uses illustrative protein/carbohydrate/fat percentages of 20/50/30 for maintenance and 25/45/30 for loss or gain, with 4/4/9 kcal per gram. These are editable planning defaults. The 1200–4000 kcal input limits are software bounds only. No personal medical or dietary suitability is implied.

- https://www.canada.ca/en/health-canada/services/food-nutrition/healthy-eating/dietary-reference-intakes/tables/equations-estimate-energy-requirement.html
- https://www.canada.ca/content/dam/hc-sc/documents/services/food-nutrition/food-nutrition-surveillance/ReferenceGuide2015CCHS-Nutr_Eng_Final_06192017.pdf
- https://acsm.org/resistance-training-guidelines-update-2026/

Run node --test to verify the complete test suite. Node alone suffices for normal use.

## Requirements

- Windows 10 or 11
- Node.js 24 LTS recommended (Node.js 22.13+ supports the built-in SQLite module)
- No npm packages or internet connection are needed to run the app. Google Fonts and YouTube links need internet access for those optional external resources.

## Run on Windows

1. Extract the project ZIP into a normal folder, such as `Documents\FORM-Fitness-Log`.
2. Install Node.js 24 LTS from the official Node.js website if it is not installed. Close and reopen the terminal after installation.
3. Double-click `start.bat`. It opens a server terminal and your browser at `http://localhost:3000`.
4. Click **Create an account**, enter your name, email, and a unique password of at least 8 characters. After registration, you will land on your dashboard.
5. Use **Log workout** to save sessions. Use the arrow beside your profile to sign out. Sign in later with the same email and password to see your saved records.
6. To stop the app, close the server terminal window or press `Ctrl+C` in it.

Alternative: open PowerShell in the extracted `FORM` folder and run `node server.js`, then visit `http://localhost:3000`.

The SQLite database is created automatically at `data/fitlog.sqlite` the first time the server starts. Keep this file to retain accounts and workout history. Back it up by stopping the server and copying the file. Deleting it resets all app data.

## Features

- Create an account with unique email; sign in and sign out.
- Passwords are stored as salted scrypt hashes, never as plain text.
- HTTP-only session cookie, with account-specific workout history.
- Browse and filter strength, cardio, and mobility workouts; search by name or description.
- Log completed sessions and see weekly session, calorie-estimate, and minute totals.
- See the last seven days of activity and progress toward a four-session weekly goal.
- Open YouTube search results for exercise tutorials.
- Show read-only analytics from the supplied Kaggle workout log: exercise counts, set records, average reps/weight/RPE, and session categories.
- Save meal preferences per account: goal, eating style, daily calorie target, and allergen exclusions.
- Generate a week with breakfast, lunch, dinner, and a snack each day matched to the selected calorie target and food preferences.
- Responsive dashboard layout.

The meal planner uses locally trained content features and ranking rules. It is not a connected generative AI model, uses illustrative nutrition estimates, and is not medical advice. Calorie and macro values are approximate examples. Users should set a target with appropriate guidance and verify ingredients and allergens. This feature is a useful base for a future AI API integration after adding a server-side API key and stronger safety checks.

The packaged workout log and ML evaluation are documented in [model evaluation](VALIDATION.md).

## Common API routes

- `POST /api/register` — create account and sign in
- `POST /api/login` — sign in
- `POST /api/logout` — end current session
- `GET /api/session` — current signed-in user
- `GET /api/workouts` — workout catalogue
- `GET /api/logs` — current user's sessions for the current week
- `POST /api/logs` — log a completed workout
- `GET /api/preferences` / `PUT /api/preferences` — read and save meal-planner preferences
- `GET /api/meal-plan` — generate a seven-day plan from the meal library
- `GET /api/dataset/summary` — aggregate insights from the supplied workout dataset

- `GET /api/training`, `PUT /api/training` and `POST /api/training` — week, preferences and training logs
- `GET /api/model` and `POST /api/model/predict` — exercises and rep estimates
- `GET /api/admin` and `POST /api/admin` — admin reports and controls

## Notes for your submission

Calories are sample estimates per suggested session, not personalized measurements. The tutorial control opens YouTube search results. The current server is intended for a local classroom demo on your laptop; it uses in-memory sessions and is not configured for public internet deployment. To deploy publicly, add HTTPS, secure cookie settings, persistent session storage, rate limits, backups, and production security review. Do not commit your real database or share real user data.

## AI workout predictor
The predictor requires at least three valid sets of the same exercise. It compares weight and RPE, keeping all exact matches or the five closest sets including ties. Recent training days have more influence. It blends the nearby sets with the overall trend for that exercise. Single-day or undated records use distance weighting. Weight-only estimates use the median reps of the selected neighbours. Exercises with effort history accept RPE 1–10, including decimals. Lighter weights and effort outside the recorded range trigger a low-confidence warning. The upper weight limit still applies. The original evaluation covers only recorded weight and effort ranges. No Python, API key or npm dependencies needed.

The expanded predictor uses 10,042 public sets across 144 exercise names. Personal estimates stay separate. Exercises with no usable effort history hide the RPE field. A weight-only result identifies the source and reports low confidence. The effort you enter does not affect that fallback. A dumbbell curl and a barbell curl have different histories.

The package includes data/kaggle/cleaned_workouts.csv. Restart after importing data. Existing databases import the CSV once; retain your original data folder when upgrading. No predictive accuracy claim is made without independent held-out real data. RPE is usually measured after exercise, so this model is a conditional historical estimate using hypothetical effort, not prospective coaching or a personalized prescription.

Run `node --test tests/model.test.js` to check model behavior. These are software tests, not accuracy evaluation.

## Offline data library

Open Data library after signing in. Search for an exercise, muscle, equipment or food. Expand an exercise for its instructions. GET /api/library requires a signed-in session.

- data/exercises.json — 887 exercise records from https://github.com/yuhonas/free-exercise-db (public domain, see data/LICENSE.md). Image paths are metadata only. No images are bundled.
- data/indb.json — 1,014 recipes extracted from INDB.xlsx at https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB- . See https://doi.org/10.1016/j.cdnut.2024.103790 . The authors describe an open-access research resource. No separate workbook redistribution licence was found. Check terms before public redistribution.
- data/usda.json — 352 USDA FoodData Central Foundation Foods with complete energy, protein, carbohydrate and fat values from https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_foundation_food_csv_2025-04-24.zip . Nutrients 1003, 1005, 1004 and energy in priority order 1008, 2048, 2047. IDs are FDC IDs.
- Nutrition values rounded to two decimals per 100 g, with separate INDB serving estimates when available. The food library applies the current planner exclusion checkboxes. The planner now uses selected food records. Workout planner and predictor details appear above. No Kaggle file is bundled. Its insights appear only after records are imported.

Keep data/fitlog.sqlite out of shared copies.

## Meal planner update

The planner ranks 550 meal choices after filtering by diet and listed allergens. Fat loss sorts by protein per calorie, muscle gain by protein per base serving, and maintenance by proximity to each calorie share. These are illustrative ranking rules. They do not calculate individual nutrition needs. Generate again to rotate through compatible alternatives. With one match, the slot stays fixed. With no match, the app displays an error.

Breakfast, lunch, dinner and snack receive 25%, 35%, 30% and 10% of the entered daily target. The app scales sample servings to hundredths and rounds the displayed nutrient amounts. A serving is the original sample entry, without a measured weight. Use quarter-serving controls or swap one meal. Swapping resets that meal to its target share. Portions and swaps are saved by calendar date. Allergen tags are incomplete. Verify ingredients independently.

Run node --test tests/model.test.js tests/planner.test.js.

## Seven-day menu

Open Meal planner. Choose your preferences, optionally enter your own daily protein, carbohydrate and fat targets in grams, then select Generate week. Use Day 1–7 to review and edit individual meals. The star saves a favourite for your account. Favourites receive a ranking bonus. Diet and listed allergen filters take priority. Regenerating rotates the first day when alternatives exist. Reloading restores the saved week. Generating again archives the prior selections.

The default database has 16 sample meals. At runtime backend/nutrition/menu.js adds 446 INDB choices and 88 USDA combinations using the bundled JSON records. The source IDs and quantities in that file identify each component. INDB ingredients were checked against recipes.xlsx from the INDB repository linked above. Assume vegetable cooking fats for vegetarian recipes. Diet tags are manual. Allergen screening is described below. The full search library remains available separately.

With optional targets the planner compares daily combinations by relative macro deviations, with adjustments for favourites and ranking. It rotates choices for variety. Goals can conflict, so inspect actual vs target values. See the profile and feedback sections for the estimate and learned ranking methods.

## Ingredient and allergen screening

In Meal planner, select exclusions and generate a week to save them. The same selections filter the food library immediately. Expand Check on a meal or food to see the evidence. The 15 filters include both wheat and gluten, with a conservative gluten flag for oats. Shellfish groups crustaceans and molluscs. Support varies by ingredient and language.

The server combines recipe tags with word and phrase rules in backend/nutrition/allergens.js. The 16 original meals use their short descriptions and manual tags. The 446 INDB meal combinations use source ingredient lists for every component. data/ingredients.json contains trimmed, deduplicated ingredient names from the ingredient_name_org field of recipes.xlsx, grouped by recipe_code from https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB- . USDA entries use food names only. Composite ingredients such as bread can trigger additional possible-source flags. Both kinds of flags exclude matching meals before weekly ranking, favourites and swaps. The planner stops if there are no choices for a slot.

These are screening hints only. Recipes, labels, brands, processing and preparation vary. Text rules can miss ingredients and overflag others. Cross-contact cannot be detected. Never use an empty match list as allergy clearance. Check ingredient labels and preparation independently. For background see https://www.fda.gov/food/nutrition-food-labeling-and-critical-foods/food-allergies and https://www.food.gov.uk/business-guidance/labelling-guidance-for-prepacked-for-direct-sale-ppds-food-products . No regulatory compliance claim is made.

Run node --test tests/allergens.test.js tests/planner.test.js tests/model.test.js.

## Workout history in the meal planner

Log a session under Workouts. The meal planner shows the signed-in account’s last seven local calendar days, including today. Expand Last 7 days to see names, minutes and estimated calories. The dashboard summary uses a Monday–Sunday week instead. Run locally with the browser and server on the same time zone.

The menu starts today. The server ranks today's eligible meals by the selected preferences and adds a protein-density preference for strength or carbohydrate-density preference for cardio. Mixed days weight these signals by the relative estimated calories logged in each category. The score is a software heuristic. Mobility contributes to activity totals only. The previous six days are for review. They do not assume a future workout or change calorie needs. Reopen the dashboard after midnight to roll the calendar forward.

Quick logs use catalogue calorie values. Detailed sessions use entered calorie estimates, if any. They are never added to the daily calorie target. Planned calories represent the menu, not actual intake. No food prices or spending controls are included. Logging within the dashboard keeps changes to portions and swaps for eligible meals, and preserves the remaining days. Only explicit regeneration replaces the entire week.

Run node --test to run all tests.

## 550-choice release

Use Meal planner and Generate week. Open the selector under a meal to choose an eligible dish. The unfiltered menu offers 137 breakfasts, 121 lunches, 190 dinners and 102 snacks. These include variations using common ingredients. Base quantities refer to the unscaled serving. Multiply by the displayed portion. The calorie plan accepts a direct target or a user-supplied maintenance estimate with an optional deficit or surplus. These are arithmetic settings, not personal recommendations.

The app runs with Node alone. The menu combines 16 original meals, 44 original combinations in backend/nutrition/base-menu.js, 338 selected recipes in data/expanded.json and 152 additional combinations in backend/nutrition/combinations.js. The latter are assembled from INDB and USDA nutrient records with measured gram amounts. Food names and dietary classifications need verification before use. The screening vocabulary includes terms from Open Food Facts contributors, https://github.com/openfoodfacts/openfoodfacts-server/blob/main/taxonomies/allergens.txt . The optional ml/prepare/import-taxonomy.py script regenerates aliases from that online source.

### Training and evaluation

The packaged data/ranker.json contains precomputed meal features and scores. To rebuild locally after menu edits, run python ml/training/train.py from the FORM folder with NumPy and scikit-learn 1.8.0 installed and Node on PATH. Run node ml/prepare/expand.js only to regenerate the selected INDB subset from the original bundled data. No user records are used for training. The script reads the meals table only.

TF-IDF, 48-component truncated SVD and standardised per-calorie nutrition features produce vectors for comparing eligible dishes to favourites. A logistic regression model trained on names and ingredients contributes a meal-slot score. Diet and ingredient exclusions are applied before ranking. The macro search tests up to 16 candidates per slot to keep response times manageable. All eligible choices remain available for manual selection.

Five-fold classification evaluation groups the new combination families and treats earlier records as individual groups. Accuracy 86.73%, macro F1 0.858, majority baseline 34.55%. These metrics evaluate assigned meal types only. Similar recipes and ingredients can occur across folds. They cannot establish personal preference accuracy, allergen detection accuracy or nutritional outcomes. Personal recommendations are unvalidated.

This is a private local copy. If you have newer account data on your PC, stop the server, back up your existing data/fitlog.sqlite and use that database in the extracted folder before starting. Keep the other new files in data.

## First visit
Accounts without a saved fitness profile see age (19+), height, weight, goal and optional sport. Set up later postpones the prompt until the next dashboard load. Saved answers can be changed under Fitness profile. Energy estimates are optional. Select an equation and activity level in Fitness profile to enable them. Meal settings remain unchanged.

## Profile-aware workouts
Goal and recognized sport keywords adjust strength exercise ranking after equipment and experience filters. Unrecognized sports use the general goal ranking. Recovery exclusions remain in force. These preferences are heuristics, not a sport-specific training prescription.

Each new logged strength session stores a private snapshot of age, height and weight in SQLite. Profile edits do not rewrite past measurements. Personal ranking and KNN use relative similarity to these snapshots to weight prior feedback and sets. External load and RPE still define the nearest sets. Missing snapshots use neutral weights. Imported exercise examples remain separate. This weighting is experimental and has not been validated for accuracy. Three sets of the same exercise unlock a personal estimate. No lifting load is inferred from body size.

When updating an existing installation, back up and retain your own data/fitlog.sqlite. Stop the server before updating. The server adds the measurements column on startup.
## Weekly workouts
Select Workouts, set your location, available equipment, days per week and time limit, then select Update week. The seven-day cycle starts today and repeats. Changing frequency restarts the cycle. Your saved settings persist in SQLite. Future sessions are previews recalculated from logs. A new visit refreshes the date. Time is an upper limit, including transitions and pauses. Sessions include three to five movements counting mobility, flexibility and cardio. Strength days can include one to three lifts. The split is a preference subject to availability.

Your current age, height and weight inform movement ranking immediately. Age 65+ favors beginner movements and supported balance work. A continuous body-size heuristic based on kg divided by squared height in metres gives adjustable equipment a small ranking bonus. These are product assumptions. They cannot assess physical limitations or prescribe weights. Recent effort, difficult feedback and duration reduce planned work. Timed logs add minutes with zero calories because there is no measured burn. Each movement stays in history. Successive logs on the same local day count as one workout until a gap of 90 minutes or more. Calories and minutes are summed for all entries.

Keep your existing SQLite database when updating. Copy the new application files and data files except data/fitlog.sqlite into the stopped app after backing it up. Start with Node.js 22.13+ using node server.js. Run node --test for software checks. See [model evaluation](VALIDATION.md) for model results and source attribution.

## Adaptive training update

Training uses XGBoost for exercise recurrence. The automatic workload check runs when the planner loads, changes or receives a log. Session limit defaults to Automatic. Optional lighter and rest limits can only reduce training. No daily fatigue questionnaire is required. Skip today removes a strength movement from today's recommendations and lowers its ranking for 14 days. Undo skip is available on the same day. Skips are account-specific and never count as training. If no compatible exercises remain the planner can show recovery.

See [model evaluation](VALIDATION.md) for model comparisons, limitations and reproduction. The experimental fatigue classifier is excluded from runtime decisions.

## Session and meal update
- Dashboard totals, the weekly chart and meal planner activity summary use the same grouping rule, including past records. Quick logs also count toward the current session. The time gap is inferred from log timestamps.
- Skip today works for strength, cardio, mobility and flexibility. Undo restores the activity when recovery permits. The time estimate adds actual logged minutes and remaining planned minutes. Skipped movements contribute zero minutes.
- Non-vegetarian + veg targets one non-vegetarian main per day, alternating lunch and dinner when eligible. Remaining meals favor vegetarian and vegan choices. Exclusions take priority. Manual swaps and locked portions stay in effect. Old automatic non-vegetarian suggestions refresh when next loaded.
