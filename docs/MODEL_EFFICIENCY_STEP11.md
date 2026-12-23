# FORM AI — Step 11 model efficiency

## Result
No algorithm was swapped. The two KNN prediction paths are faster without changing results. XGBoost and the meal models were retained. There is no verified reduction in prediction error in this step; candidate tuning did not justify a change.

| Repeated prediction workload | Step 10 median batch | Step 11 median batch | Speedup |
|---|---:|---:|---:|
| 3,293 public-log weight-only queries | 99.342 ms | 11.711 ms | 8.48× |
| 300 synthetic weight+RPE queries, 8,000 records | 3849.859 ms | 1860.820 ms | 2.07× |

Both workloads returned identical results, checked across all response fields. Each value is the median of five batches after two warm-ups, measured on this cloud computer. Index/model construction time is excluded; these are repeated-query microbenchmarks, not end-to-end response times or Windows measurements. The large RPE history is a synthetic performance test, not evidence of accuracy.

## Accuracy and model checks

| Metric | Step 10 | Step 11 |
|---|---:|---:|
| KNN fixed history MAE | 1.7286 | 1.7286 |
| KNN rolling MAE | 1.3286 | 1.3286 |
| Fixed within 2 reps | 19/28 (67.86%) | 19/28 |
| Rolling within 2 reps | 23/28 (82.14%) | 23/28 |
| Weight-only Hevy MAE | 1.1908 | 1.1908 |
| Weight-only Fitness App MAE | 3.2160 | 3.2160 |

XGBoost precision@5 was reproduced: 19.47%, 63.38%, 34.47% on the three existing logs. These are exercise recurrence scores, not workout effectiveness. Existing meal classifier grouped-fold accuracy 86.73% was previously reported; it was not reevaluated in this step and is not a nutrition-outcome score. Personal meal preferences lack independent rating evaluation; no fresh independent data were available for any model.

### Training-only development comparisons
- RPE KNN: tested K=3/5/7, recency half-life 1/2/4 and local/trend weighting 25/75, 50/50, 75/25. Two rolling training-only folds: date indices 39–49 and 50–61 (zero-based, 30 and 28 eligible predictions). Baseline pooled MAE 1.966; selected 75% local candidate 1.936. On the previous holdout (dates 62–77), fixed MAE worsened to 2.114 and rolling MAE to 1.371; rejected. The historical holdout was previously examined and is not a new independent test.
- Weight-only KNN: tested K=3/5/7/9 separately per data source, with fixed-history folds at 50–65% and 65–80% of unique dates. Existing K=5 was best or tied across all four folds; retained.
- Do not infer safety, health outcomes or general accuracy from the old 28 eligible RPE predictions.

## Changes
- `backend/models/model.js`: precompute stable per-exercise weight and effort ranges, mean and profile similarity at model build.
- `backend/models/rep-library.js`: index weights once and binary-search the nearest neighbors while preserving all distance ties and source selection.
- `tests/model-efficiency.test.js`: check results against a full-sort reference across public-log weights/midpoints and boundary cases.
- `ml/evaluation/benchmark-efficiency.js`: reproduce both identical-output performance benchmarks against an unmodified Step 10 folder.

## Verification
- 89/89 automated tests passed, including live HTTP/API tests.
- Rep and load validation metrics unchanged; saved XGBoost ranking reproduced.
- Playwright walkthrough could not run: the Chromium executable was not installed in the current shell environment. Prior Step 10 had passed it; that is not a Step 11 UI pass. Run it on a machine with installed Chrome.

From the FORM directory:
```bash
npm test
npm run verify
node ml/evaluation/validate-reps.js
node ml/evaluation/validate-load.js
node ml/evaluation/benchmark-efficiency.js /absolute/path/to/unmodified/FORM
npm run test:ui
```
