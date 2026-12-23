# FORM AI • Step 13

## Run on Windows

1. Extract the ZIP to a new folder. Open FORM, the folder containing server.js.
2. To retain your accounts, close the previous server and back up its data folder. Copy the stopped app’s fitlog.sqlite and any matching -wal and -shm sidecars into the new data folder before first launch. Keep the original backup.
3. With Node.js 24 installed, double-click start.bat and open http://localhost:3000.
4. For a live demonstration, run `npm.cmd run evaluate` in FORM. Run `npm.cmd test` to check the software and `npm.cmd run test:load` to test concurrent access.

## What changed

**Rep predictor.** Open Import my past sets. The private import accepts one plain CSV of up to 500 KB and 5,000 sets. It requires the header below. Use one set per row, dates in YYYY-MM-DD, and names matching logged exercises exactly. Do not include quotation marks or commas in names.

```csv
date,exercise,weight_kg,reps,rpe
```

All dates must precede today and the first strength session already in the account. Use one person's records only. The app validates the complete file before replacing the previous import. Personal estimates require three sets per movement. Imported data stays in the account database and affects personal KNN only. Counts, calories and shared histories are unchanged. Remove import deletes these training rows. Earlier evaluation summaries remain attached to the corresponding completed workouts.

**Testing new sets.** Under How the estimate works, view the number of additional sets needed, prediction coverage, hits within two reps and average error. When recording a workout the app scores it against strictly earlier days before adding its results to the model. It checks only previously observed weight and effort ranges. It uses reported effort, so it cannot forecast unknown future effort. Deleting a log removes its own scores. Later evaluations remain as measured at the time.

**Workouts.** Open Recovery and choose Rested, Tired or Very tired. The daily report can restrict today's session. Existing rest and workload limits still apply. The first check-in stores the earlier workload level. Updating the report changes that day's answer without increasing the sample count. Only days with recent activity count toward agreement. This tracks agreement with a self-report and does not clinically validate fatigue detection.

**Meals.** After three ratings the app compares its estimate of each new rated dish with the first rating submitted for that dish. It also measures the error of predicting the member's previous average. Refresh the plan to see results. Rating edits contribute no additional trials. Clearing a rating deletes that trial. These are preference measurements, not evidence of nutritional outcomes. With active exclusions, the planner and swaps require a recorded ingredient list. The library also hides records based on names alone. Recipe labels may omit ingredients and cross-contact. Always check the source details.

**Performance.** A bounded per-database cache keeps personal models for up to 32 members. SQLite writes invalidate snapshots. A separate cache reuses immutable ingredient evidence without sharing user settings. Unchanged saved plans avoid repeated writes.

## Measured results

| Historical evaluation | Step 12 | Step 13 |
|---|---:|---:|
| Hevy, recurrence precision at five | 73/375 | 76/375 |
| High Intensity, recurrence precision at five | 247/385 | 249/385 |
| Fitness App, recurrence precision at five | 426/1,230 | 426/1,230 |
| Fixed KNN, decimal prediction within two reps | 19/28 | 19/28 |
| Rolling KNN, same 28 sets | 25/28 | 25/28 |
| Rolling KNN, all eligible later sets | 36/41 | 36/41 |

The training split still has 247 rated sets and 61 later sets. Of those 61, the rolling model covered 41. Sixteen lacked three prior examples and four exceeded known loads. Fixed KNN remained at 1.73 reps mean absolute error. With whole-rep display rounding, 22/28 fall within two reps and error is 1.71. This is a display change. KNN tuning candidates with better development scores increased historical error and were rejected. No new independent workout history ships with this release. Tests on these previously inspected histories cannot establish general accuracy.

The ranker averages five XGBoost fits of 80 trees each. It adds 22 earlier-history features to the previous 36. Changes include frequencies, interval patterns and typical gaps. Development windows start at Hevy date indices 120, 180 and 240 and each span 60 dates. The final models fit only the first 300 Hevy dates. Precision at five measures whether the predicted exercises recur. It cannot establish effectiveness or quality of a workout. Scores remain highly variable across people.

To reproduce the candidate model with Python 3.12, NumPy and xgboost-cpu 3.4.1, run the following in FORM on Windows. The candidate stays separate from active files.

```powershell
cmd /c "node ml/evaluation/export-ranking.js > ../examples.csv"
python ml/training/refine-ranking.py ../examples.csv ../candidate
```

To run a separate chronological assessment on an unseen lifter, see the JSON evaluation format in STEP12.md. Never add the evaluation file to the public catalog. The application does not verify dataset provenance.

## Verification

- 102 automated checks passed on Node 24.24.0. These cover HTTP routes, user isolation, migrations, screening, recovery, prediction and private imports.
- Chromium 138 passed the Playwright walkthrough including login, recovery, logging, deletion, meal changes, library filtering, estimates, CSV import and removal, and logout. See README.md for Playwright setup.
- The disposable load test used five separate members and ten concurrent requests. All 100 requests completed with the expected results. The median was 38 ms and the 95th percentile was 645 ms on this host. This small local run does not establish production capacity.
