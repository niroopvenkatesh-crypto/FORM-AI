# FORM AI data

The app and training scripts expect the filenames in this folder. Open the [project guide](../README.md) to find the code that reads them.

| Files | Purpose |
| --- | --- |
| `fitlog.sqlite` | Local accounts, history and preferences. The first launch creates this private file. |
| `exercises.json`, `kaggle/cleaned_workouts.csv` | Exercise catalogue and example workout sets |
| `rep-logs.json` | Public sets grouped by source. Each row contains relative day, exercise, kg, reps, optional effort and session index. |
| `training-days.json`, `check-days.json` | Relative dates and movement counts for evaluation |
| `indb.json`, `usda.json`, `ingredients.json`, `aliases.json`, `expanded.json` | Food records, ingredient checks and menu choices |
| `ranker.json` | Meal vectors, meal type scores and metrics |
| `adaptive-ranking.json` | Active exercise ranking trees |
| `previous-ranking.json`, `workout-model.json` | Previous ranking baselines |
| `rep-validation.json`, `adaptive-validation.json` | Saved evaluation results |
| `experimental-fatigue.json` | Experimental model kept for offline evaluation |

See [dataset credits](../docs/USER_GUIDE.md) and [training sources](../docs/VALIDATION.md). Keep the original data formats intact.
