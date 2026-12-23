"""Run from the FORM directory, or pass its path as argument 1.
Requires Node.js 22.13+ and Python with scikit-learn 1.8.0 and numpy.
Read-only. No updates to app weights, accounts or settings.
"""
import os, sys, subprocess, json, sqlite3, csv, datetime, collections
from pathlib import Path

# Limit CPU threads for reproducible comparisons
for key in ['OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS']:
    os.environ[key] = '1'
import numpy as np
import sklearn
from sklearn.metrics import accuracy_score, f1_score
from sklearn.linear_model import LogisticRegression, Ridge, LinearRegression
from sklearn.ensemble import RandomForestRegressor, RandomForestClassifier
from sklearn.naive_bayes import MultinomialNB
from sklearn.neighbors import KNeighborsClassifier
from sklearn.svm import LinearSVC
from sklearn.model_selection import StratifiedGroupKFold, cross_val_predict
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.dummy import DummyClassifier
from io import StringIO

# Locate FORM and run the app’s JavaScript models
os.chdir(Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[2]).resolve())

# Run the same JavaScript used by the app
def node(code, params=None):
    return subprocess.check_output(['node', '-e', code], input=json.dumps(params), text=True)

# KNN — compare rep estimates on later training dates
def rep_test():
    rows = []
    for r in csv.DictReader(open('data/kaggle/cleaned_workouts.csv', encoding='utf-8-sig')):
        if not r['weight_kg'] or not r['rpe'] or (not r['reps']):
            continue
        d = datetime.datetime.strptime(', '.join(r['start_time'].split(', ')[:2]), '%b %d, %Y').date()
        kg, eff, n = map(float, [r['weight_kg'], r['rpe'], r['reps']])
        if kg >= 0 and 1 <= eff <= 10 and (n > 0):
            rows.append(dict(
                day=d.isoformat(),
                exercise_title=r['exercise_title'],
                weight_kg=kg,
                rpe=eff,
                reps=n
            ))

    # Chronological 80/20 split
    dates = sorted(set((r['day'] for r in rows)))
    cutoff = dates[int(len(dates) * 0.8)]
    train = [r for r in rows if r['day'] < cutoff]
    test = [r for r in rows if r['day'] >= cutoff]

    # Measure the deployed predictor on eligible examples
    result = json.loads(node(
        "require('./ml/evaluation/benchmark-reps.js')",
        dict(train=train, test=test, rows=rows)
    ))
    out = dict(
        train=len(train),
        test=len(test),
        eligible=len(result['pairs']),
        cutoff=cutoff,
        trainDays=sum((d < cutoff for d in dates)),
        totalDays=len(dates),
        microseconds=result['us'],
        node=result['node']
    )
    out['exercises'] = len(set((pair[0]['exercise_title'] for pair in result['pairs'])))

    # Compare a fixed model with one updated after each day
    for mode in ['fixed', 'rolling']:
        errors = collections.defaultdict(list)
        cache = {}
        for row, fixed, rolling in result['pairs']:
            chosen = fixed if mode == 'fixed' else rolling
            until = cutoff if mode == 'fixed' else row['day']
            key = (row['exercise_title'], until)

            # Rep prediction — use load and RPE as regression inputs
            def features(r):
                return [r['weight_kg'], r['rpe']]
            if key not in cache:
                history = [r for r in rows if r['day'] < until and r['exercise_title'] == key[0]]
                X = [features(r) for r in history]
                y = [r['reps'] for r in history]
                models = {
                    'Linear regression': LinearRegression(),
                    'Ridge': make_pipeline(StandardScaler(), Ridge(alpha=1.0)),
                    'Random forest': RandomForestRegressor(
                        n_estimators=100,
                        min_samples_leaf=2,
                        random_state=41,
                        n_jobs=1
                    )
                }
                cache[key] = {k: m.fit(X, y) for k, m in models.items()}
            pred = {
                'FORM KNN': chosen['estimatedReps'],
                'Plain KNN': np.floor(chosen['knn'] * 10 + 0.5) / 10,
                'Exercise mean': chosen['mean']
            }
            for k, m in cache[key].items():
                pred[k] = m.predict([features(row)])[0]
            for k, v in pred.items():
                errors[k].append(abs(v - row['reps']))
        out[mode] = {
            k: dict(
                MAE=float(np.mean(e)),
                RMSE=float(np.sqrt(np.mean(np.square(e)))),
                within2=sum((float(x) <= 2 for x in e))
            )
            for k, e in errors.items()
        }
    return out

# Meal planner — compare classifiers by recipe family
def meals_test():
    con = sqlite3.connect('file:data/fitlog.sqlite?mode=ro', uri=True)
    con.row_factory = sqlite3.Row
    menu = [dict(r) for r in con.execute('SELECT * FROM meals ORDER BY id')] + json.loads(
        node('console.log(JSON.stringify(require("./backend/nutrition/menu")))')
    )
    con.close()
    texts = [m['name'] + ' ' + ' '.join(m.get('parts', [m['description']])) for m in menu]
    y = np.array([m['meal_type'] for m in menu])
    groups = [m.get('family', m['id']) for m in menu]
    cv = list(StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=41).split(texts, y, groups))
    models = {
        'Logistic regression': LogisticRegression(
            max_iter=900,
            C=6,
            class_weight='balanced',
            random_state=41
        ),
        'Linear SVM': LinearSVC(C=1, random_state=41),
        'Naive Bayes': MultinomialNB(),
        'Random forest': RandomForestClassifier(n_estimators=150, random_state=41, n_jobs=1),
        'Majority': DummyClassifier(strategy='most_frequent')
    }
    out = {'n': len(menu), 'families': len(set(groups))}
    for k, m in models.items():
        tfidf = TfidfVectorizer(
            ngram_range=(1, 2),
            sublinear_tf=True,
            strip_accents='unicode',
            stop_words=['and', 'the', 'of', 'with', 'water', 'salt', 'oil', 'or', 'powder']
        )
        pred = cross_val_predict(make_pipeline(tfidf, m), texts, y, cv=cv)
        out[k] = {
            'accuracy': accuracy_score(y, pred),
            'macroF1': f1_score(y, pred, average='macro'),
            'correct': int(sum(y == pred))
        }
    return out

# Workout ranking — compare top-five matches on three logs
def rank_test():
    data = np.loadtxt(
        StringIO(subprocess.check_output(['node', 'ml/evaluation/export-ranking.js'], text=True)),
        delimiter=','
    )
    log, idx, y = data[:, :3].T
    X = data[:, 3:]
    train = (log == 0) & (idx < 300)
    models = {
        'Logistic regression': make_pipeline(StandardScaler(), LogisticRegression(max_iter=500)),
        'Random forest': RandomForestClassifier(
            n_estimators=60,
            min_samples_leaf=12,
            max_depth=6,
            random_state=41,
            n_jobs=1
        ),
        'KNN classifier': make_pipeline(
            StandardScaler(),
            KNeighborsClassifier(n_neighbors=29, algorithm='brute')
        )
    }
    out = {'XGBoost': [list(map(int, l.split()[1:3])) for l in subprocess.check_output(
        ['node', 'ml/evaluation/verify-ranking.js'],
        text=True
    ).splitlines()]}
    for k, m in models.items():
        m.fit(X[train], y[train])
        out[k] = []
        for j in range(3):
            mask = (log == j) & ~train
            days = idx[mask]
            labels = y[mask]
            proba = m.predict_proba(X[mask])[:, 1]
            hits = n = 0
            for day in np.unique(days):
                same = np.flatnonzero(days == day)
                if len(same) < 5:
                    continue
                chosen = same[np.argsort(-proba[same], kind='stable')[:5]]
                hits += int(labels[chosen].sum())
                n += 5
            out[k].append([hits, n])
    return out

# Print all three comparisons as JSON
report = {'sklearn': sklearn.__version__, 'reps': rep_test(), 'meals': meals_test(), 'ranking': rank_test()}
print(json.dumps(report, indent=2))
