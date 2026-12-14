"""Offline, rolling-origin evaluation, MLflow registry and portable Daymark scorer."""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import tempfile

import lightgbm as lgb
import mlflow
import mlflow.lightgbm
from mlflow import MlflowClient
import numpy as np
import pandas as pd
from pandas.tseries.holiday import USFederalHolidayCalendar
from ingest import atomic_json, sha, SHIFTS

NAME = "Daymark-NYC-pickups"
H = 14
VALID = 6
AUDIT = 4
PARAMS = dict(objective="regression_l1", learning_rate=.055, num_leaves=12,
              min_data_in_leaf=100, lambda_l2=1.5, num_threads=2, seed=192,
              deterministic=True, force_col_wise=True, verbosity=-1)
ROUNDS = 90
FEATURES = ["shift","weekday","month","horizon","holiday","before_holiday","after_holiday",
            "weekend","week_of_year","same_weekday","four_week_mean","two_week_lag",
            "three_week_lag","four_week_lag","recent_avg","change_week","level_ratio",
            "mean_28","week_vs_month","prior_7_vs_28"]
METHODS = ["Last week","Four-week mean","LightGBM"]


def design(dataset):
    days = pd.date_range(dataset["dates"][0], periods=len(dataset["dates"])+H)
    if list(days[:-H].strftime("%Y-%m-%d")) != dataset["dates"] or len(days)<365+H:
        raise ValueError("At least 365 consecutive days required")
    counts = np.array(dataset["counts"], dtype=float)
    if counts.shape != (len(days)-H,4) or not np.isfinite(counts).all() or counts.min()<=0:
        raise ValueError("Invalid shift counts")
    holidays = USFederalHolidayCalendar().holidays(days[0]-dt.timedelta(days=1),days[-1]+dt.timedelta(days=1))
    flags = [days.shift(k).isin(holidays) for k in (0,1,-1)]
    # Origin o is the first unobserved day. Every lag and mean ends before o.
    o,h,s = np.meshgrid(np.arange(56,len(counts)+1), np.arange(H), np.arange(4),indexing="ij")
    o,h,s = [v.ravel() for v in (o,h,s)]
    target = o+h
    base_day = o+(h%7)-7
    lag = np.stack([counts[base_day-7*k,s] for k in range(4)],axis=1)
    anchor = lag.mean(axis=1)
    cumsum = np.vstack((np.zeros((1,4)),counts.cumsum(axis=0)))
    def avg(n):
        return (cumsum[o,s]-cumsum[o-n,s])/n
    recent = avg(7)
    weekday = days.weekday.to_numpy()[target]
    x = np.column_stack([s,weekday,days.month.to_numpy()[target],h+1,
        *[f[target] for f in flags],weekday>=5,days.dayofyear.to_numpy()[target]//7,
        lag[:,0],anchor,lag[:,1],lag[:,2],lag[:,3],recent,
        recent/(2*avg(14)-recent),lag[:,0]/anchor,avg(28),recent/avg(28),recent/anchor])
    y = np.full(len(o),np.nan)
    known=target<len(counts)
    y[known]=counts[target[known],s[known]]
    return x,y,o,target,days.strftime("%Y-%m-%d").tolist()


def fit(data, origin):
    x,y,o,target,_=data
    train = target<origin
    test = o==origin
    # A direct forecast for each horizon, pooled over shifts.
    model = lgb.train(PARAMS,lgb.Dataset(x[train],label=y[train]/x[train,10],feature_name=FEATURES),
                      num_boost_round=ROUNDS)
    matrix=x[test]
    preds=np.column_stack([matrix[:,9],matrix[:,10],matrix[:,10]*model.predict(matrix,num_threads=2)])
    if not np.isfinite(preds).all() or (preds<=0).any():
        raise ValueError("Unsafe forecast")
    return model, matrix, preds, y[test]


def wape(actual, predicted):
    return 100*np.abs(predicted-actual[:,None]).sum(axis=0)/actual.sum()


def evaluate(data, origins):
    details=[]
    for i in origins:
        _,_,pred,y=fit(data,i)
        details.append((pred,y))
    preds,truth=[np.concatenate(seq) for seq in zip(*details)]
    return wape(truth,preds),np.array([wape(y,p) for p,y in details]),preds,truth


def choose(scores, folds):
    baseline=int(np.argmin(scores[:2]))
    # Select once on validation, before seeing the audit period.
    return 2 if scores[2] <= scores[baseline]*.98 and np.sum(folds[:,2]<folds[:,baseline])>=4 else baseline


def compress(node):
    if "leaf_value" in node:
        return node["leaf_value"]
    if node["decision_type"]!="<=": raise ValueError("Unrecognized tree split")
    return [node["split_feature"],node["threshold"],compress(node["left_child"]),compress(node["right_child"])]


def rounded(a):
    return np.round(a,5).tolist()


def generate(root, out):
    dataset=json.loads((root/"dataset.json").read_text())
    data=design(dataset)
    n=len(dataset["dates"])
    vs=n-(VALID+AUDIT)*H
    split=n-AUDIT*H
    valid,folds,vpred,vtruth=evaluate(data,range(vs,split,H))
    selected=choose(valid,folds)
    print("Validation",valid,"wins vs best baseline",int(sum(folds[:,2]<folds[:,int(np.argmin(valid[:2]))])),"selected",METHODS[selected],flush=True)
    audit,afolds,apred,atruth=evaluate(data,range(split,n,H))
    print("Audit", audit,flush=True)
    model,matrix,pred,_=fit(data,n)
    dates=data[-1]
    trees=[compress(t["tree_structure"]) for t in model.dump_model()["tree_info"]]
    policy="demand-v1"
    ingest_hash=sha(root/"dataset.json")
    key=hashlib.sha256((ingest_hash+sha(Path(__file__))+sha(Path(__file__).with_name('ingest.py'))+lgb.__version__).encode()).hexdigest()
    # An independent, reproducible release. The production worker checks parity.
    packed={"policy":policy,"release":key,"selected":selected,"matrix":matrix.tolist(),
            "trees":trees, "expected":np.round(pred[:,2],6).tolist()}
    stats={k:sum(s[k] for s in dataset["sources"]) for k in ("rows","accepted","missing","outside","bytes")}
    report={"policy":policy,"release":key,"datasetHash":ingest_hash,"methods":METHODS,
      "selected":selected,"shifts":SHIFTS,"horizon":H,"stats":stats,"sources":dataset["sources"],
      "from":dates[0],"through":dates[n-1],"days":n,"future":dates[n:],
      "recent":[[dates[i],*dataset["counts"][i]] for i in range(n-28,n)],
      "validation":{"start":dates[vs],"end":dates[split-1],"wape":rounded(valid),"folds":rounded(folds)},
      "audit":{"start":dates[split],"end":dates[n-1],"wape":rounded(audit),"folds":rounded(afolds),
               "rows":[[dates[split+i//4],i%4,int(y),*rounded(p)] for i,(y,p) in enumerate(zip(atruth,apred))]},
      "features":FEATURES,"importance":rounded(model.feature_importance(importance_type='gain')),
      "rounds":len(trees),"params":PARAMS,"trainingRows":int((data[3]<n).sum()),
      "residuals":rounded(np.quantile((vtruth-vpred[:,selected]).reshape(-1,4),[.1,.9],axis=0))}
    out.mkdir(parents=True,exist_ok=True)
    os.environ["MLFLOW_ENABLE_ARTIFACTS_PROGRESS_BAR"]="false"
    mlflow.set_tracking_uri("sqlite:///"+str((root/"tracking.db").resolve()))
    client=MlflowClient()
    exp=client.get_experiment_by_name(NAME)
    eid=exp.experiment_id if exp else client.create_experiment(NAME,artifact_location=(root/"runs").resolve().as_uri())
    with mlflow.start_run(experiment_id=eid,run_name=key[:12]) as active:
        run=active.info.run_id
        mlflow.set_tags({"release":key,"dataset":ingest_hash,"selected":METHODS[selected],"policy":policy})
        mlflow.log_params({**PARAMS,"num_trees":ROUNDS,"horizon":H,"validation_folds":VALID,"audit_folds":AUDIT})
        for i,label in enumerate(["weekly","mean4","lightgbm"]):
            mlflow.log_metric(label+"_validation",valid[i])
            mlflow.log_metric(label+"_audit",audit[i])
            for step,error in enumerate(folds[:,i]):
                mlflow.log_metric(label+"_fold",error,step=step)
        mlflow.log_dict(packed,"scorer.json")
        mlflow.log_dict(report,"evaluation.json")
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"lightgbm"
            mlflow.lightgbm.save_model(model,str(path),pip_requirements=["lightgbm=="+lgb.__version__])
            mlflow.log_artifacts(str(path),"lightgbm")
            restored=mlflow.lightgbm.load_model(str(path))
            np.testing.assert_allclose(restored.predict(matrix,num_threads=2)*matrix[:,10],pred[:,2])
        if not any(m.name==NAME for m in client.search_registered_models()):
            client.create_registered_model(NAME)
        version=client.create_model_version(NAME,source=mlflow.get_artifact_uri("lightgbm"),run_id=run,
                   tags={"release":key,"selected":METHODS[selected]})
        client.set_registered_model_alias(NAME,"candidate",version.version)
        if selected==2:
            client.set_registered_model_alias(NAME,"champion",version.version)
        report["tracking"]={"run":run,"version":str(version.version),"lightgbm":lgb.__version__,
           "mlflow":mlflow.__version__,"name":NAME,"promoted":selected==2}
        with tempfile.TemporaryDirectory() as temp:
            package=Path(temp)
            atomic_json(package/"scorer.json",packed)
            report["scorerSha256"]=sha(package/"scorer.json")
            atomic_json(package/"evaluation.json",report)
            mlflow.log_artifacts(temp,"release")
            mlflow.set_tag("report_hash",sha(package/"evaluation.json"))
        atomic_json(out/"scorer.json",packed)
        atomic_json(out/"evaluation.json",report)
    print("Registered",report["tracking"],flush=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--root",type=Path,default=Path(".daymark"))
    parser.add_argument("--out",type=Path,default=Path("releases"))
    options=parser.parse_args()
    generate(options.root,options.out)
