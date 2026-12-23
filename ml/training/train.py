"""Offline reproducible training. The app loads precomputed vectors and slot scores."""
import json, sqlite3, subprocess, os
from pathlib import Path

# Run from the project root
os.chdir(Path(__file__).resolve().parents[2])
import numpy as np
import sklearn
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD
from sklearn.preprocessing import normalize, StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedGroupKFold, cross_val_predict
from sklearn.metrics import accuracy_score, f1_score
from sklearn.pipeline import make_pipeline

# Meal planner — read recipes and combinations
con = sqlite3.connect('file:data/fitlog.sqlite?mode=ro', uri=True)
con.row_factory = sqlite3.Row
menu = [dict(r) for r in con.execute('SELECT * FROM meals ORDER BY id')] + json.loads(subprocess.check_output([
    'node',
    '-p',
    'JSON.stringify(require("./backend/nutrition/menu"))'
]))
assert len({r['id'] for r in menu}) == len(menu)

# Meal names, ingredients and target meal slots
texts = [m['name'] + ' ' + ' '.join(m.get('parts', [m['description']])) for m in menu]
y = np.array([m['meal_type'] for m in menu])

# Text features — words and word pairs
def tfidf():
    return TfidfVectorizer(
        ngram_range=(1, 2),
        sublinear_tf=True,
        strip_accents='unicode',
        stop_words=['and', 'the', 'of', 'with', 'water', 'salt', 'oil', 'or', 'powder']
    )

# Meal classification — logistic regression
def classifier():
    return LogisticRegression(max_iter=900, C=6, class_weight='balanced', random_state=41)

# Evaluation — keep related recipes in the same fold
pipeline = make_pipeline(tfidf(), classifier())
folds = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=41)
pred = cross_val_predict(pipeline, texts, y, cv=folds, groups=[m.get('family', m['id']) for m in menu])
metrics = {
    'sklearn': sklearn.__version__,
    'meals': len(menu),
    'task': 'meal slot classification from names and ingredients',
    'folds': 5,
    'accuracy': round(accuracy_score(y, pred), 4),
    'macroF1': round(f1_score(y, pred, average='macro'), 4),
    'majority': round(max((np.mean(y == k) for k in set(y))), 4)
}
print(metrics)

# Fit the final classifier on the complete menu
matrix = tfidf().fit_transform(texts)
clf = classifier().fit(matrix, y)
prob = clf.predict_proba(matrix)

# Meal ranking — combine text and nutrient features
svd = TruncatedSVD(n_components=48, random_state=41, n_iter=10)
embedding = normalize(svd.fit_transform(matrix))
nutrients = StandardScaler().fit_transform([[r[k] / r['calories'] for k in ('protein', 'carbs', 'fat')] for r in menu])
vectors = normalize(np.hstack([embedding, 0.14 * nutrients.clip(-3, 3)]))

# Save meal vectors and slot probabilities
data = {
    m['id']: {
        'vector': np.round(vec, 5).tolist(),
        'fit': round(float(p[list(clf.classes_).index(m['meal_type'])]), 5)
    }
    for m, p, vec in zip(menu, prob, vectors)
}
Path('data/ranker.json').write_text(json.dumps({'metrics': metrics, 'meals': data}, separators=(',', ':')))
