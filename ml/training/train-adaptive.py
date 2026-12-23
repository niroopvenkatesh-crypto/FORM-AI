"""Offline training. No Python runtime is required by the app."""
import json, sys, csv, datetime
from pathlib import Path
import numpy as np
from sklearn.metrics import balanced_accuracy_score, confusion_matrix
from sklearn.linear_model import LogisticRegression
from sklearn.neighbors import KNeighborsClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

# Candidate models for ranking and fatigue
def candidates():
    return dict(
        logistic=make_pipeline(StandardScaler(), LogisticRegression(max_iter=500)),
        forest=RandomForestClassifier(
            n_estimators=60,
            min_samples_leaf=12,
            max_depth=6,
            random_state=41,
            n_jobs=1
        ),
        boost=XGBClassifier(n_estimators=55, max_depth=3, learning_rate=0.09, random_state=41, n_jobs=1),
        knn=make_pipeline(StandardScaler(), KNeighborsClassifier(n_neighbors=29, algorithm='brute'))
    )

# Convert a fitted model to the JavaScript scoring format
def pack(model, key):
    if key == 'forest':
        # Random forest — store split rules or the positive class share at a leaf
        def node(t, i):
            if t.children_left[i] < 0:
                return float(t.value[i, 0, 1] / t.value[i, 0].sum())
            return [
                int(t.feature[i]),
                float(t.threshold[i]),
                node(t, t.children_left[i]),
                node(t, t.children_right[i])
            ]
        return dict(kind=key, trees=[node(m.tree_, 0) for m in model.estimators_])
    if key == 'boost':
        # XGBoost — convert branches into JavaScript arrays
        def tree(t):
            if 'leaf' in t:
                return t['leaf']
            return [int(t['split'][1:]), t['split_condition'], *map(tree, t['children'])]
        trees = [tree(json.loads(t)) for t in model.get_booster().get_dump(dump_format='json')]

        # XGBoost — trace an all-zero input to recover the intercept
        def left(t):
            if type(t) != list:
                return t
            return left(t[2 if 0 < t[1] else 3])
        base = float(model.predict(
            np.zeros((1, model.n_features_in_)),
            output_margin=True
        )[0]) - sum(map(left, trees))
        return dict(kind=key, trees=trees, base=base)
    scale, reg = (model.steps[0][1], model.steps[1][1])
    w = reg.coef_[0] / scale.scale_
    return dict(kind=key, w=w.tolist(), base=float(reg.intercept_[0] - scale.mean_ @ w))

# Train on earlier examples and score held-out rows
def train(X, Y, mask, test):
    models = candidates()
    out = {}
    for k, m in models.items():
        m.fit(X[mask], Y[mask])
        out[k] = m.predict_proba(X[test])[:, 1]
    out['ensemble'] = np.mean([out[k] for k in ['logistic', 'forest', 'boost']], axis=0)
    return (models, out)

# Save the selected model or ensemble
def write_model(models, chosen, name):
    keys = ['logistic', 'forest', 'boost'] if chosen == 'ensemble' else [chosen]
    Path('data/' + name + '.json').write_text(json.dumps([pack(models[k], k) for k in keys]))

# Workout ranking — read dated features
a = np.loadtxt(sys.argv[1], delimiter=',')
log, d, y = a[:, :3].T
x = a[:, 3:]

# Precision at five — count matching recommendations per day
def precision(mask, p):
    groups = ids[mask]
    hits = []
    for i in np.unique(groups):
        idx = np.flatnonzero(groups == i)
        if len(idx) >= 5:
            hits.append(y[mask][idx[np.argsort(-p[groups == i], kind='stable')[:5]]].mean())
    return round(float(np.mean(hits)), 5)

# Select the ranker on earlier days
ids = 10000 * log + d
dev = (log == 0) & (d >= 220) & (d < 300)
_, scores = train(x, y, (log == 0) & (d < 220), dev)
valid = {k: precision(dev, v) for k, v in scores.items()}
winner = max((k for k in valid if k != 'knn'), key=valid.get)

# Refit the chosen ranker and compare with previous weights
trainmask = (log == 0) & (d < 300)
models, scores = train(x, y, trainmask, ~trainmask)
write_model(models, winner, 'adaptive-ranking')
old = json.load(open('data/workout-model.json'))['weights']
scores['previous'] = x[~trainmask,:len(old)] @ old
report = dict(
    development=valid,
    selected=winner,
    precision5={
        k: [precision(~trainmask & (log == i), v[log[~trainmask] == i]) for i in range(3)]
        for k, v in scores.items()
    }
)
print(report, flush=True)

# Fatigue experiment — convert timestamps to hours
def time(v):
    return datetime.datetime.fromisoformat(v.replace('Z', '+00:00')).timestamp() / 3600

# Build workload windows before each wellness survey
def load(path):
    rows = []
    for i in range(1, 17):
        prefix = path + f'/p{i:02}-'
        activities = [(
            time(r['end_date_time']),
            float(r['duration_min'] or 0),
            float(r['perceived_exertion'] or 0)
        ) for r in csv.DictReader(open(prefix + 'srpe.csv'))]
        for r in csv.DictReader(open(prefix + 'wellness.csv')):
            if r['fatigue'] not in ['1', '2', '3', '4', '5']:
                continue
            now = time(r['effective_time_frame'])
            prev = [
                (now - t, m, e)
                for t, m, e in activities if 0 < now - t <= 168 and 0 < m <= 360 and (0 < e <= 10)
            ]
            if not prev or min((t for t, m, e in prev)) > 48:
                continue
            values = []
            for h in [24, 48, 168]:
                recent = [(m, e) for t, m, e in prev if t <= h]
                values.extend([
                    sum((m for m, e in recent)),
                    sum((m * e for m, e in recent)),
                    max([e for m, e in recent], default=0)
                ])
            rows.append([i, int(int(r['fatigue']) <= 2), *values, min((t for t, m, e in prev))])
    return np.array(rows)

# Split participants into training and evaluation groups
a = load(sys.argv[2])
group, y = a[:, :2].T
x = a[:, 2:]
print(np.unique(group, return_counts=True))
mask = group <= 12
pred = {}

# Generate out-of-fold probabilities
for k in range(4):
    fold = mask & (group % 4 == k)
    _, out = train(x, y, mask & ~fold, fold)
    for key, v in out.items():
        pred.setdefault(key, np.zeros(len(y)))[fold] = v

# Choose a classification threshold
cv = {}
for k, v in pred.items():
    cv[k] = max(((
        float(balanced_accuracy_score(y[mask], v[mask] >= t)),
        float(t)
    ) for t in np.arange(0.05, 0.81, 0.025)))
    # Sort by day and retain exercises with at least three sets in this log.
winner = max((k for k in cv if k != 'knn'), key=lambda k: cv[k][0])

# Evaluate on held-out participants and export metrics
models, scores = train(x, y, mask, ~mask)
write_model(models, winner, 'experimental-fatigue')
z = y[~mask]
cut = cv[winner][1]
result = dict(
    rows=len(y),
    train=int(mask.sum()),
    test=len(z),
    selected=winner,
    threshold=cut,
    development=cv,
    balancedAccuracy={k: float(balanced_accuracy_score(z, v >= cv[k][1])) for k, v in scores.items()},
    matrix=confusion_matrix(z, scores[winner] >= cut).tolist()
)
print(result)
Path('data/adaptive-validation.json').write_text(json.dumps(dict(ranking=report, fatigue=result), indent=2))
