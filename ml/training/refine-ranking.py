"""Fit XGBoost on the first log. Select only on historical, expanding folds."""
from pathlib import Path
import json, sys
import numpy as np
import xgboost as xgb

def fit(params, n, train, valid,seed):
    model = xgb.XGBClassifier(n_estimators=n, random_state=seed, n_jobs=1,colsample_bytree=.75,subsample=.85, **params)
    model.fit(X[train], y[train])
    return model, model.predict_proba(X[valid])[:,1]

def precision(valid, p):
    groups = (source*10000 + day)[valid]
    order = np.split(np.arange(len(p)), np.flatnonzero(np.diff(groups))+1)
    return np.mean([y[valid][g[np.argsort(-p[g],kind='stable')[:5]]].mean() for g in order if len(g)>=5])

def pack(model):
    def node(t):
        if 'leaf' in t: return t['leaf']
        return [int(t['split'][1:]), t['split_condition'], *map(node,t['children'])]
    trees = [node(json.loads(t)) for t in model.get_booster().get_dump(dump_format='json')]
    def left(t):
        return left(t[2 if 0<t[1] else 3]) if isinstance(t,list) else t
    base = float(model.predict(np.zeros((1,X.shape[1])), output_margin=True)[0])-sum(map(left,trees))
    return dict(kind='boost',trees=trees,base=base)

data = np.loadtxt(sys.argv[1],delimiter=',')
source,day,y = data[:,:3].T
X = data[:,3:]
first = source==0
# Average five XGBoost fits to reduce sensitivity to row and column sampling.
seeds=[41,42,43,44,45]
n=80
params=dict(max_depth=2,learning_rate=.09,min_child_weight=5)
scores=[]
for start in (120,180,240):
    valid=first & (day>=start) & (day<start+60)
    predictions=[fit(params,n,first & (day<start),valid,seed)[1] for seed in seeds]
    scores.append(float(precision(valid,np.mean(predictions,axis=0))))
print('Development',scores)
best=(np.mean(scores)+min(scores))/2
train=first & (day<300)
models,preds=zip(*(fit(params,n,train,~train,seed) for seed in seeds))
p=np.mean(preds,axis=0)
dev=scores
scores=[round(float(precision(~train & (source==i),p[source[~train]==i])),5) for i in range(3)]
print('historical scores',scores)
dest=Path(sys.argv[2])
dest.mkdir(exist_ok=True)
(dest/'adaptive-ranking.json').write_text(json.dumps([pack(m) for m in models],separators=(',',':')))
report=json.loads(Path('data/adaptive-validation.json').read_text())
ranking=report['ranking']
ranking['precision5']['boost']=scores
ranking['robustDevelopmentScore']=round(float(best),5)
ranking['foldPrecision']=dev
ranking['boostDevelopmentMean']=round(float(np.mean(dev)),5)
ranking['seeds']=seeds
ranking['developmentProtocol']='Legacy single split, including Step 11 boost. See robustDevelopmentScore for Step 13.'
ranking['boostFolds']=[120,180,240]
ranking['boostParams']=dict(**params,n_estimators=n,colsample_bytree=.75,subsample=.85)
(dest/'adaptive-validation.json').write_text(json.dumps(report,indent=2))
