"""Real-data evaluation for the PetFinder.my entry (model + numbers lane).

Trains and validates on PetFinder.my's real Adoption Prediction training data
(14,993 profiles). Target: slow adoption (AdoptionSpeed >= 3).
Validation: StratifiedGroupKFold(5) grouped by RescuerID, seed 0, identical folds
for every model so the comparison is paired.

Run: python3 real_eval.py [--csv PATH] [--json OUT]
"""
import argparse, json, sys
import numpy as np, pandas as pd
from scipy.sparse import hstack, csr_matrix
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import roc_auc_score, brier_score_loss, log_loss
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.isotonic import IsotonicRegression

SEED = 0
CATS = ["Type","Breed1","Breed2","Gender","Color1","Color2","Color3","MaturitySize",
        "FurLength","Vaccinated","Dewormed","Sterilized","Health","State"]
NUMS = ["Age","Quantity","Fee","PhotoAmt","VideoAmt"]

def load(path):
    d = pd.read_csv(path)
    d["desc"] = d["Description"].fillna("").astype(str)
    d["has_name"] = (d["Name"].fillna("").astype(str).str.len() > 0).astype(int)
    d["name_len"] = d["Name"].fillna("").astype(str).str.len()
    d["desc_len"] = d["desc"].str.len()
    d["desc_words"] = d["desc"].str.split().str.len()
    d["desc_has_contact"] = d["desc"].str.contains(r"\d{7,}", regex=True).astype(int)
    d["rescuer_n"] = d.groupby("RescuerID")["PetID"].transform("count")
    d["photo_per_pet"] = d["PhotoAmt"] / d["Quantity"].clip(lower=1)
    d["free"] = (d["Fee"] == 0).astype(int)
    d["slow"] = (d["AdoptionSpeed"] >= 3).astype(int)
    return d

def seven_features(d):
    """The notebook's current real-data feature set, reproduced exactly."""
    r = d.copy()
    r["age_months"] = pd.to_numeric(r["Age"], errors="coerce").fillna(r["Age"].median())
    r["vaccinated"] = (pd.to_numeric(r["Vaccinated"], errors="coerce") == 1).astype(int)
    # Health is coded 1-4 (never 0), so "!= 0" is true for every row and the feature is dead.
    # The intended definition is Health >= 2: injured or unhealthy. Live on 3.4% of profiles.
    r["urgent"] = (pd.to_numeric(r["Health"], errors="coerce").fillna(1) >= 2).astype(int)
    r["desc_len"] = r["Description"].fillna("").astype(str).str.len()
    r["photo_score"] = (pd.to_numeric(r["PhotoAmt"], errors="coerce").fillna(0).clip(0, 10) / 10.0)
    r["breed_pop"] = r["Breed1"].map(r["Breed1"].value_counts(normalize=True)).fillna(0)
    share = r["State"].map(r["State"].value_counts(normalize=True)).fillna(0)
    r["city_tier"] = pd.cut(share, [-0.01, 0.03, 0.07, 1.01], labels=[3, 2, 1]).astype(float)
    return r[["photo_score","age_months","urgent","breed_pop","vaccinated","desc_len","city_tier"]].fillna(0.0)

def dense_design(d, cols_num, cats):
    X = d[cols_num].astype(float).copy()
    X = X.fillna(X.median())
    X = (X - X.mean()) / X.std(ddof=0).replace(0, 1)
    D = pd.get_dummies(d[cats].astype(str).fillna("NA"), dtype=float)
    M = np.hstack([X.values, D.values]); names = list(X.columns) + list(D.columns)
    keep = M.std(axis=0) > 0
    return M[:, keep], [n for n, k in zip(names, keep) if k]

def folds_of(d, k=5):
    sgkf = StratifiedGroupKFold(n_splits=k, shuffle=True, random_state=SEED)
    return list(sgkf.split(d, d["slow"].values, groups=d["RescuerID"].values))

def cv_auc(make_fit_predict, d, folds):
    aucs, briers, lls, oof = [], [], [], np.zeros(len(d))
    for tr, va in folds:
        p = make_fit_predict(tr, va)
        oof[va] = p
        aucs.append(roc_auc_score(d["slow"].values[va], p))
        briers.append(brier_score_loss(d["slow"].values[va], p))
        lls.append(log_loss(d["slow"].values[va], np.clip(p,1e-6,1-1e-6)))
    return dict(auc=float(np.mean(aucs)), auc_sd=float(np.std(aucs)),
                brier=float(np.mean(briers)), logloss=float(np.mean(lls)),
                folds=[round(a,4) for a in aucs]), oof

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", default="/workspace/pf/data/train.csv")
    ap.add_argument("--json", default="/workspace/pf/results.json")
    a = ap.parse_args()
    d = load(a.csv); y = d["slow"].values
    folds = folds_of(d)
    out = {"rows": int(len(d)), "rescuers": int(d.RescuerID.nunique()),
           "base_rate": float(y.mean()), "models": {}}

    # B0 base rate
    out["models"]["B0 base rate"] = dict(auc=0.5, auc_sd=0.0,
        brier=float(brier_score_loss(y, np.full(len(y), y.mean()))),
        logloss=float(log_loss(y, np.full(len(y), y.mean()))), folds=[0.5]*5)

    # B1 notebook's 7-feature logistic
    F7 = seven_features(d)
    Z = (F7 - F7.mean()) / F7.std(ddof=0).replace(0, 1)
    dead = [c for c in F7.columns if F7[c].std(ddof=0) == 0]
    Z = Z.drop(columns=dead)
    X7 = Z.values
    out["notebook_dead_features"] = dead
    def f_b1(tr, va):
        m = LogisticRegression(C=1.0, max_iter=2000).fit(X7[tr], y[tr])
        return m.predict_proba(X7[va])[:, 1]
    out["models"]["B1 notebook 7-feature logistic"], _ = cv_auc(f_b1, d, folds)

    # M1 logistic on full real feature set
    Xd, names = dense_design(d, NUMS + ["has_name","name_len","desc_len","desc_words",
                                        "desc_has_contact","photo_per_pet","free"], CATS)
    def f_m1(tr, va):
        m = LogisticRegression(C=0.5, max_iter=3000).fit(Xd[tr], y[tr])
        return m.predict_proba(Xd[va])[:, 1]
    out["models"]["M1 logistic, full feature set"], _ = cv_auc(f_m1, d, folds)

    # M2 gradient boosting on same design (ordinal cats declared categorical)
    Xo = d[NUMS + ["has_name","name_len","desc_len","desc_words","desc_has_contact",
                   "photo_per_pet","free"]].astype(float).values
    cat_codes = np.column_stack([pd.Categorical(d[c].astype(str)).codes for c in CATS])
    Xg = np.hstack([Xo, cat_codes])
    cat_mask = [False]*Xo.shape[1] + [True]*cat_codes.shape[1]
    def f_m2(tr, va):
        m = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.06,
            max_leaf_nodes=31, l2_regularization=1.0, categorical_features=cat_mask,
            random_state=SEED).fit(Xg[tr], y[tr])
        return m.predict_proba(Xg[va])[:, 1]
    out["models"]["M2 gradient boosting, full feature set"], oof_m2 = cv_auc(f_m2, d, folds)

    # M3 logistic on numeric + one-hot + TF-IDF description
    tf = TfidfVectorizer(min_df=3, max_features=30000, ngram_range=(1,2), sublinear_tf=True,
                         stop_words="english")
    def f_m3(tr, va):
        T = tf.fit_transform(d["desc"].values[tr])
        Tv = tf.transform(d["desc"].values[va])
        A = hstack([csr_matrix(Xd[tr]), T]).tocsr()
        Av = hstack([csr_matrix(Xd[va]), Tv]).tocsr()
        m = LogisticRegression(C=1.0, max_iter=3000, solver="liblinear").fit(A, y[tr])
        return m.predict_proba(Av)[:, 1]
    out["models"]["M3 logistic + description TF-IDF"], oof_m3 = cv_auc(f_m3, d, folds)

    # ---- calibration of the best model, measured with cross-fitted isotonic
    best_name = max(["M1 logistic, full feature set","M2 gradient boosting, full feature set",
                     "M3 logistic + description TF-IDF"],
                    key=lambda k: out["models"][k]["auc"])
    oof = {"M2 gradient boosting, full feature set": oof_m2, "M3 logistic + description TF-IDF": oof_m3}.get(best_name)
    if oof is None:
        _, oof = cv_auc(f_m1, d, folds)
    cal = {}
    logit = np.log(np.clip(oof,1e-6,1-1e-6)/(1-np.clip(oof,1e-6,1-1e-6)))
    m = LogisticRegression(C=1e6).fit(logit.reshape(-1,1), y)
    cal["slope"] = float(m.coef_[0][0]); cal["intercept"] = float(m.intercept_[0])
    iso_oof = np.zeros(len(y))
    for tr, va in folds:
        iso = IsotonicRegression(out_of_bounds="clip").fit(oof[tr], y[tr])
        iso_oof[va] = iso.predict(oof[va])
    cal["brier_raw"] = float(brier_score_loss(y, oof))
    cal["brier_isotonic"] = float(brier_score_loss(y, iso_oof))
    bins = np.quantile(oof, np.linspace(0,1,11))
    bins[-1] += 1e-9
    idx = np.clip(np.digitize(oof, bins[1:-1]), 0, 9)
    cal["reliability"] = [dict(bin=i, n=int((idx==i).sum()),
                               pred=float(oof[idx==i].mean()), obs=float(y[idx==i].mean()))
                          for i in range(10) if (idx==i).sum() > 0]
    out["calibration"] = {"model": best_name, **cal}

    # ---- error analysis on the best model's out-of-fold predictions
    err = {}
    err["by_adoption_speed"] = [dict(speed=int(s), n=int(n), mean_pred=float(oof[d.AdoptionSpeed==s].mean()))
                                for s, n in d.AdoptionSpeed.value_counts().sort_index().items()]
    d["_p"] = oof
    def bucket(col, edges, labels):
        b = pd.cut(d[col], edges, labels=labels, include_lowest=True)
        rows = []
        for lab in labels:
            sel = b == lab
            if sel.sum() < 50: continue
            rows.append(dict(bucket=str(lab), n=int(sel.sum()),
                             auc=float(roc_auc_score(y[sel], oof[sel])) if len(np.unique(y[sel]))>1 else None,
                             mean_pred=float(oof[sel].mean()), obs=float(y[sel].mean())))
        return rows
    err["by_age_months"] = bucket("Age", [-1,6,12,24,60,1000], ["0-6","7-12","13-24","25-60","60+"])
    err["by_photo_count"] = bucket("PhotoAmt", [-1,0,2,5,10,100], ["0","1-2","3-5","6-10","10+"])
    err["by_desc_len"] = bucket("desc_len", [-1,0,150,300,600,10**6], ["none","1-150","151-300","301-600","600+"])
    err["by_fee"] = bucket("Fee", [-1,0,1,10**6], ["free","1-99","100+"])
    err["by_type"] = [dict(bucket=("dog" if t==1 else "cat"), n=int((d.Type==t).sum()),
                           auc=float(roc_auc_score(y[d.Type==t], oof[d.Type==t])),
                           mean_pred=float(oof[d.Type==t].mean()), obs=float(y[d.Type==t].mean()))
                      for t in (1,2)]
    top = d.State.value_counts().head(6).index.tolist()
    def state_row(sel, lab):
        return dict(bucket=lab, n=int(sel.sum()),
                    auc=float(roc_auc_score(y[sel], oof[sel])) if len(np.unique(y[sel]))>1 else None,
                    mean_pred=float(oof[sel].mean()), obs=float(y[sel].mean()))
    err["top_states"] = [state_row(d.State==s, f"state {s}") for s in top]
    err["state_other"] = state_row(~d.State.isin(top), "other states")
    out["error_analysis"] = err
    out["best_model"] = best_name
    json.dump(out, open(a.json,"w"), indent=1)
    print(json.dumps({k: out["models"][k] for k in out["models"]}, indent=1))
    print("\nbest:", best_name)
    print("calibration:", {k: out["calibration"][k] for k in ("slope","brier_raw","brier_isotonic")})

if __name__ == "__main__":
    main()
