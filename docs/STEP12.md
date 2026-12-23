> Historical results for the preceding release. See [Step 13](STEP13.md) for current scores and training commands.

# FORM AI • Step 12

Run `npm.cmd run evaluate` in the FORM folder on Windows to reproduce the historical results. Use `npm.cmd test` for regression checks. No Python installation is needed to run the app.

## What changed

| Historical check | Step 11 | Step 12 |
|---|---:|---:|
| Fixed KNN, 28 sets, mean absolute error in reps | 1.73 | 1.73 |
| Rolling KNN on the same 28, mean absolute error | 1.33 | 0.88 |
| Rolling predictions within two reps, same group | 23/28 | 25/28 |
| All 41 eligible rolling sets, mean absolute error | 1.54 | 1.09 |
| Longer walk-forward test, 150 estimates, mean absolute error | 1.84 | 1.48 |
| Hevy weight-only error, 747 estimates | 1.19 | 1.19 |
| Fitness App weight-only error, 854 estimates | 3.22 | 2.69 |
| XGBoost precision at five, Hevy | 19.47% | 19.47% |
| XGBoost precision at five, High Intensity | 63.38% | 64.16% |
| XGBoost precision at five, Fitness App | 34.47% | 34.63% |

The original 247/61 split remains intact. The fixed history covered 28 later sets. Rolling history adds only completed earlier dates. Of 61 later sets, 41 were predictable, 16 had too few prior examples and 4 exceeded the recorded load maximum. Of those 41, 36 were within two reps. Step 11 could also predict these 41 when its evaluation mask was expanded. The longer historical check starts after the first fifth of dates. Of 250 subsequent sets it produced 150 estimates, including three flagged estimates. These overlapping tests must not be added together.

The weighted median helped with outliers on updated personal histories. Applying it to frozen data raised error to 2.39, so fixed public histories still use weighted means. Personal profile weighting was not tested on independent lifters. For Fitness App, the most recent day among the nearest neighbors reduced error in both preliminary time windows (3.62 to 3.46 and 2.80 to 2.50). Hevy did not show consistent gains and retains its original median.

XGBoost uses 100 trees, depth 3, minimum child weight 15 and learning rate 0.09. Seven configurations were evaluated on expanding windows of the first 300 Hevy dates. Mean development precision was 23.22%, tied with the old configuration before rounding. Historical gains amounted to three additional correct picks in one log and two in another. Precision measures recurrence only. The three histories were previously inspected. No fresh independent accuracy claim is supported.

For offline reproduction, use Python with NumPy and xgboost-cpu 3.4.1. From FORM use `cmd /c "node ml/evaluation/export-ranking.js > ../examples.csv"` on Windows, then `python ml/training/refine-ranking.py ../examples.csv ../candidate`. The script writes separate candidate files. The older train-adaptive.py rebuilds the legacy experiment.

## Check a new history locally

Use one JSON file per person containing complete rated sets. Each item is an array of five fields in this order, with no header.

```json
[[0,"Row",20,10,8],[0,"Row",20,9,8],[2,"Row",20,10,8],[5,"Row",20,9,8]]
```

The example illustrates the format only. Supply integer day offsets, exercise name, weight in kilograms, repetitions and RPE from 1 to 10. Exclude identifying details. Keep a new evaluation file outside the project and out of training. Run `node ml/evaluation/coverage.js "C:\logs\held-out.json"`. The tool scores each file separately and uses its first 80% of unique dates for initial history. The remaining dates are scored in order. The XGBoost check covers only exercises in the supplied rated sets. It needs five familiar movements. Empty metrics are null.

To expand the shared catalog with separate approved public training logs, use PowerShell before starting the server.

```powershell
$env:FORM_PUBLIC_LOGS = ConvertTo-Json -InputObject @("C:\logs\public-training.json") -Compress
node server.js
```

All accounts can query supplemental public histories. Never use private logs in that setting. Use a different file per lifter and keep evaluation records separate. Each exercise needs three valid sets per source. Existing covered public predictions keep priority. Remove the setting with `Remove-Item Env:FORM_PUBLIC_LOGS` and restart. No new external training data ships with this release.

## Ingredient screening

The checker recognizes shoyu, tamari, joined terms such as milkpowder, underscore separators and common Unicode variants. It distinguishes plant products from separately listed dairy. Recipe tags and possible-source warnings still apply. Missing ingredients, unexpected spellings and cross-contact remain outside the guarantees of text matching.
