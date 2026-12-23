# FORM AI | Workout model evaluation

22 December 2026 • [Step 13 results](STEP13.md)

## Exercise ranking

FORM AI now uses five averaged 80-tree XGBoost models to rank familiar exercises. It learns from gaps, training-day cycles, recent volume and what followed similar sessions. The saved model runs in Node.js. Personal inputs update after logging. Equipment, experience, recovery and skips can override ranking. Users without prior sessions start with profile and catalog preferences.

For the legacy comparison, the first 220 eligible Hevy training days were used for fitting and the next 80 for development. XGBoost led with 21.25% precision at five, versus 21.00% for Random Forest, 20.75% for the three-model average, 20.00% for standardized logistic regression and 19.50% for KNN. The small lead is uncertain. The final models were fitted on the first 300 days. KNN served as an offline benchmark. No participant information is required to run the trained ranker.

| Evaluation log | Days | XGBoost hits / picks | XGBoost | Previous logistic | Forest | Ensemble | KNN |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Hevy later dates | 75 | 76 / 375 | 20.3% | 16.0% | 18.9% | 18.1% | 15.7% |
| High intensity | 77 | 249 / 385 | 64.7% | 56.6% | 62.9% | 61.0% | 59.5% |
| Fitness app | 246 | 426 / 1,230 | 34.6% | 32.1% | 34.9% | 34.4% | 28.9% |

The high-intensity KNN ranking result is 229 matches in 385 picks (59.5%), consistent with `data/adaptive-validation.json`. The rep predictor is evaluated separately below.

Precision at five counts how many of the five predicted movements were logged that day. Each forecast uses only earlier sessions. Evaluation starts when five movements are known. These logs have been used in previous releases. Their results do not establish performance for new populations. The ranking benchmark measures recurrence, not fitness improvement or the full planner. The production JavaScript scorer reproduces all three hit counts.

## Automatic fatigue assessment

The app automatically checks effort, duration, completed sets and difficult feedback in the last 48 hours. After five earlier active days it also compares recent weighted load to the median active day from the previous month, excluding the recent window. Three sets at RPE 9 or above in one entry within 24 hours, or workload at least 1.6 times the personal median and at least five weighted units, trigger a lighter plan. The existing recovery limits remain. These thresholds are design heuristics. No activity data means the estimate is unavailable. Unlogged exertion, illness, sleep and soreness cannot be inferred reliably.

We evaluated a separate experimental classifier using PMData reports of tiredness, scores 1–2 versus 3–5. Inputs used only prior recorded training minutes, minutes times exertion, peak effort in 24/48/168 hours and time since activity. At least one qualifying session in 48 hours was required. Of 16 participants, 15 had eligible records. Participant 16 lacked complete workout effort data. Twelve supplied 722 development examples, and three previously excluded participants supplied 182 test reports. The repeated reports are correlated within each person.

Four participant-grouped folds were used to select thresholds and compare models on the first 12 participants. KNN was a benchmark only. On the final three participants, balanced accuracy was 52.5% for logistic regression, 51.0% for KNN and 50.0% for each of Random Forest, XGBoost and the ensemble. The experimental forest missed all 69 tired reports and correctly classified 113 other reports. No fatigue classifier was deployed. The workload rules in the app have no measured fatigue accuracy. The 80% target remains unmet.

## Rep estimates

The updated predictor uses weight and effort to find all exact matches or the five closest sets including ties. When the exercise has dated history across multiple days, each set gets half as much weight per earlier training day for that exercise. For updated personal histories, weighted medians replace both averages. The fixed estimate equally blends the recent average among neighbours and the recent average across the exercise. Personal results also weight similar measurement snapshots. If dates are missing or all sets are from one day, the previous distance blend remains available.

The original log has 247 training sets from 62 days and 61 later sets from 16 days. The same 28 sets across nine exercises qualified for evaluation based on training history and load and effort ranges. The fixed comparison excludes 33. The broader rolling check covers 41 of 61 and has 36 hits within two reps. MAE is the mean absolute error in reps. Lower values are better.

| Available history | Step 9 MAE | Updated MAE | Exercise mean MAE | Updated predictions within two reps |
| --- | ---: | ---: | ---: | ---: |
| Fixed at the cutoff | 2.24 | 1.73 | 2.15 | 19/28 (67.86%) |
| Updated after each completed day | 2.09 | 0.88 | 2.06 | 25/28 (89.29%) |

The fixed model previously got 18/28 within two reps. On the same fixed split, linear regression had MAE 3.24, ridge regression 3.15 and random forest 2.09. The simple exercise mean also got 19/28 within two reps. The updated model made smaller errors on average.

Run `node ml/evaluation/validate-reps.js` for both history modes. The rolling evaluation uses only strictly earlier dates, excluding same-day outcomes. The public log itself stays fixed during normal app use. A member's recorded sets supply their personal history separately.

These results are exploratory. We tried several weights for the local estimate and several rates of decay. We inspected these evaluation dates while comparing alternatives. Independent logs are needed to estimate performance on new users. Measurement weighting has not been independently evaluated.

## Reproduce the legacy adaptive models

Use a separate copy for the legacy commands below. They overwrite the active model. For the current model follow [Step 13](STEP13.md).

The app needs Node.js only. Run `node --test` and `node ml/evaluation/verify-ranking.js` in FORM to check the application and production rankings. Keep participant data outside the application. For offline retraining use Python 3.12 with NumPy, scikit-learn 1.8.0 and xgboost-cpu 3.4.1. Run these commands in FORM.

```sh
python ml/prepare/download-pmdata.py ../pmdata
node ml/evaluation/export-ranking.js > ../examples.csv
python ml/training/train-adaptive.py ../examples.csv ../pmdata
node ml/evaluation/verify-ranking.js
```

The historical baseline is stored in workout-model.json. The active model is adaptive-ranking.json. Experimental fatigue weights are kept separately. Changes to the ranker should be tested with new logs. Actual improvements require prospective voluntary monitoring over several weeks, including adherence, comparable rep performance and recovery outcomes. No longitudinal FORM AI user trial has taken place.

- Thambawita et al., [PMData sports logging dataset](https://datasets.simula.no/pmdata/), [data mirror](https://huggingface.co/datasets/aai530-group6/pmdata), [paper and rating scale](https://doi.org/10.1145/3339825.3394926). Only the PMSys exercise and wellness tables were used for offline evaluation. The raw tables are excluded from the app.

## Reproduction and credits

To rebuild the earlier logistic baseline and rep report, run node ml/training/train-workouts.js and node ml/evaluation/validate-reps.js from FORM. Run python ml/prepare/prepare-check.py kaggle_flattened_sets.csv to regenerate the third log from the Fitness App source. The generated JSON includes the test counts. To rebuild the daily counts from scratch, run python ml/prepare/prepare-training.py PATH_TO_HEVY_CSV first. Warm-ups and rows without positive reps were excluded from daily counts. Individual calendar dates were converted to offsets. Exercise titles were preserved. The application runs without Python.

- TejaswiniMukesh, [Hevy App Workout Dataset](https://www.kaggle.com/datasets/tejaswinimukesh/hevy-app-workout-dataset-from-dumbbells-to-data), CC0. Source for the first series in data/training-days.json.
- Aritra Mukherjee, [High Intensity Strength Training Data](https://www.kaggle.com/datasets/aridoge13/high-intensity-strength-training-data), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Includes the original cleaned_workouts.csv and derived daily counts in the second series. Body measurement file omitted.
- Anirban Sikdar, [Fitness App Dataset](https://www.kaggle.com/datasets/jg7fujhfydhgc/fitness-app-dataset), CC0. Derived daily counts for the third ranking check only.
- General movement references include [CDC older adult activity guidance](https://www.cdc.gov/physical-activity-basics/guidelines/older-adults.html) and [NHS flexibility exercises](https://www.nhs.uk/live-well/exercise/flexibility-exercises/). Neither source validates this algorithm.

## Added weight-only histories

The predictor adds 9,738 normal weighted sets from two public logs. These sources previously supplied exercise frequencies. Their original set exports now also supply weights and reps. Each exercise requires three valid sets in one log. We keep positive loads and whole rep counts from 1 through 50, excluding assisted and band movements. Session identifiers are local numbers, dates are relative and missing effort is null. Only seven of these additional sets include RPE.

| CC0 source | Accepted sets | Eligible later sets | Weight-only MAE | Exercise mean MAE |
| --- | ---: | ---: | ---: | ---: |
| [Hevy](https://www.kaggle.com/datasets/tejaswinimukesh/hevy-app-workout-dataset-from-dumbbells-to-data) | 5,480 | 747 of 907 | 1.19 | 1.53 |
| [Fitness App](https://www.kaggle.com/datasets/jg7fujhfydhgc/fitness-app-dataset) | 4,258 | 854 of 959 | 2.69 | 3.57 |

Run `node ml/evaluation/validate-load.js` from FORM. The final fifth of unique dates in each log is held out. Each prediction uses earlier sets of the same exercise from that log only. Eligibility requires three training examples and an in-range weight. Errors are measured in repetitions. This checks the weight-only method within each history. It does not establish accuracy for a new person, the automatic choice between logs or a particular 5 kg curl.

When the original model covers both inputs, it retains priority. Otherwise the app checks for effort records in each extra log. The weight-only method prefers an in-range log, then the nearest weight, then the larger matching sample. It uses the median rep count of the exact matches or the five closest sets including ties. Fitness App uses the latest matching day within those neighbors. This reduced MAE from 1.24 to 1.19 for Hevy and from 3.30 to 2.69 for Fitness App. Predictions within two reps rose from 636 to 668 of 747 and from 324 to 433 of 854, respectively. Sets from different lifters are never averaged together. Different logs can give very different results.

To reproduce the extra data, download the two original ZIPs in table order. Run `python ml/prepare/prepare-reps.py HEVY.zip FITNESS_APP.zip` from FORM. Hevy pounds are multiplied by 0.45359237 and rounded to two decimal places in kilograms. Fitness App provides kilograms directly.
