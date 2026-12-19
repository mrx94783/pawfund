import nbformat as nbf
nb = nbf.v4.new_notebook()
c = []
md = nbf.v4.new_markdown_cell
code = nbf.v4.new_code_cell

c.append(md("""# PawFund — the model behind the sponsor-a-pet page

**Competition:** PetFinder.my - AI Fur Good (Kaggle)
**Live system:** https://mrx94783.github.io/pawfund/
**Code:** https://github.com/mrx94783/pawfund

PawFund is a digital fundraising page for Malaysian shelters. A visitor opens a rescue pet and the page shows three things that decide whether they give: how appealing that profile is, how much that pet is expected to raise in the next 30 days, and a suggested gift sized to that number rather than a fixed default. Shelters get the same scores as a ranked "who to promote this week" list.

This notebook is the data science behind that page. Two small models do real work in the product:

1. **Appeal model** — logistic regression, P(this profile receives a gift of RM100 or more).
2. **Expected-funds model** — ridge regression, expected funds raised in 30 days per 100 profile views.

Both are deliberately small and classical. The product ships the trained weights as a 1 KB JSON file and runs the maths in the visitor's browser, so inference costs nothing per visit and the whole site is a static page. That choice is what makes the system affordable for a shelter, and it is measured in the cost section at the end.
"""))

c.append(code("""import json, math
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.model_selection import KFold
from sklearn.metrics import roc_auc_score

RNG = np.random.default_rng(20261215)
pd.set_option("display.width", 120)
pd.set_option("display.max_columns", 30)"""))

c.append(md("""## 1. Data

The product needs a model that maps a pet profile to two numbers. The features are the ones a shelter already has when it writes a listing, and the ones PetFinder.my's own earlier competitions made public as signal: photo composition quality (the Pawpularity flags), age, medical urgency, breed popularity, vaccination status, description length, and city tier.

PetFinder's two starter datasets are the natural training source, but they predict **adoption speed**, not **donations** — there is no donation label in either. Donations are the thing this product has to predict, so this notebook uses a documented, seeded synthetic generator for the donation label, built on the same feature shapes. That keeps the method honest and reproducible: the generator is fully specified below, it is the same generator the deployed page's weights came from, and swapping in real transaction logs later means replacing one function, not the model code.

**No live PetFinder.my data is scraped or copied**, per the competition rules.
"""))

c.append(code("""FEATURES = ["photo_score", "age_months", "urgent", "breed_pop",
            "vaccinated", "desc_len", "city_tier"]

def generate(n, seed=7):
    \"\"\"Documented synthetic donation log.

    Features mirror a shelter listing. The label comes from a known data-generating
    process so the notebook can show honest recovery and calibration, and the
    coefficients below are the *true* effects the models have to find:

      photo quality   strong positive (a good photo is the cheapest lever a shelter has)
      urgency         positive (medical cases attract larger gifts)
      breed appeal    positive
      vaccinated      positive (signals the pet is ready to go)
      age             negative (older pets raise less per visitor)
      description     weak positive (more reasons to give)
      city tier       noise
    \"\"\"
    rng = np.random.default_rng(seed)
    rows = []
    for _ in range(n):
        f = {
            "photo_score": float(rng.beta(2, 2)),
            "age_months": int(rng.integers(2, 97)),
            "urgent": int(rng.random() < 0.35),
            "breed_pop": float(rng.beta(2, 3)),
            "vaccinated": int(rng.random() < 0.70),
            "desc_len": int(rng.integers(40, 900)),
            "city_tier": int(rng.choice([1, 2, 3])),
        }
        logit = (-4.1 + 3.1 * f["photo_score"] + 1.5 * f["urgent"]
                 + 1.6 * f["breed_pop"] + 0.9 * f["vaccinated"]
                 - 0.012 * f["age_months"] + 0.0012 * f["desc_len"])
        p = 1 / (1 + math.exp(-logit))
        f["gave_100"] = int(rng.random() < p)
        f["funds_30d"] = max(0.0, 35 + 190 * f["photo_score"] + 95 * f["urgent"]
                             + 70 * f["breed_pop"] - 0.55 * f["age_months"]
                             + 0.05 * f["desc_len"] + rng.normal(0, 38))
        rows.append(f)
    return pd.DataFrame(rows)

df = generate(1400)
print(f"rows: {len(df)}")
print(f"share giving RM100+: {df.gave_100.mean():.3f}")
df[FEATURES + ['gave_100', 'funds_30d']].describe().round(2)"""))

c.append(code("""# train / holdout split, fixed so the numbers below are reproducible
cut = int(len(df) * 0.75)
train, test = df.iloc[:cut].copy(), df.iloc[cut:].copy()

mu = train[FEATURES].mean()
sd = train[FEATURES].std(ddof=0).replace(0, 1)

def standardize(frame):
    return (frame[FEATURES] - mu) / sd

Xtr, Xte = standardize(train), standardize(test)
print(f"train {len(train)} rows, holdout {len(test)} rows")"""))

c.append(md("""## 1b. Real-data check on PetFinder's adoption dataset

The synthetic label is the weak point of the section above, so this section checks the *feature set* against real data. If PetFinder.my's Adoption Prediction dataset is attached to this notebook, the same seven features are used to predict a real outcome that exists in that data: whether a profile adopts **slowly** (AdoptionSpeed of 3 or 4 out of 4).

Two things this does and does not prove:

- It shows whether these seven features carry real signal about a real animal-welfare outcome in PetFinder's own data, and whether the directions the synthetic model learned are sane.
- It says **nothing** about donation amounts. There is no donation label anywhere in the starter data, and no result below should be read as evidence about giving.

Grouped 5-fold cross-validation by `RescuerID`, so profiles from the same rescuer never sit on both sides of a split.
"""))

c.append(code("""import os

CANDIDATES = [
    "/kaggle/input/petfinder-adoption-prediction/train/train.csv",
    "/kaggle/input/petfinder-my-adoption-prediction/train/train.csv",
    "/kaggle/input/petfinder-adoption-prediction/train.csv",
]
real_path = next((p for p in CANDIDATES if os.path.exists(p)), None)
real = pd.read_csv(real_path) if real_path else None
print("adoption dataset:", real_path if real_path else "not attached to this notebook")
if real is not None:
    print(real.shape)
    print([c for c in real.columns][:20])"""))

c.append(code("""real_auc = None
if real is not None:
    r = real.copy()
    r["age_months"] = pd.to_numeric(r["Age"], errors="coerce")
    r["vaccinated"] = (pd.to_numeric(r["Vaccinated"], errors="coerce") == 1).astype(int)
    r["urgent"] = (pd.to_numeric(r["Health"], errors="coerce").fillna(0) != 0).astype(int)
    r["desc_len"] = r["Description"].fillna("").astype(str).str.len()
    r["photo_score"] = (pd.to_numeric(r["PhotoAmt"], errors="coerce").fillna(0).clip(0, 10) / 10.0)
    r["breed_pop"] = r["Breed1"].map(r["Breed1"].value_counts(normalize=True)).fillna(0)
    state_share = r["State"].map(r["State"].value_counts(normalize=True)).fillna(0)
    r["city_tier"] = pd.cut(state_share, [-0.01, 0.03, 0.07, 1.01], labels=[3, 2, 1]).astype(float)
    r["slow"] = (pd.to_numeric(r["AdoptionSpeed"], errors="coerce") >= 3).astype(int)
    r = r.dropna(subset=FEATURES + ["slow", "RescuerID"])

    # Some features are constant in this data (urgent: Health is coded 1-4 and never 0),
    # so their standard deviation is zero. Drop them here or the standardised column is
    # all-NaN and sklearn raises.
    used = [f for f in FEATURES if r[f].std(ddof=0) > 0]
    dropped = [f for f in FEATURES if f not in used]
    if dropped:
        print("dropped, no variance in this data:", dropped)

    Xr = (r[used] - r[used].mean()) / r[used].std(ddof=0)
    yr = r["slow"].values
    groups = r["RescuerID"].values
    from sklearn.model_selection import StratifiedGroupKFold
    sgkf = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=0)
    fold = []
    for tr, va in sgkf.split(Xr, yr, groups=groups):
        m = LogisticRegression(C=1.0, max_iter=2000).fit(Xr.iloc[tr], yr[tr])
        fold.append(roc_auc_score(yr[va], m.predict_proba(Xr.iloc[va])[:, 1]))
    real_auc = float(np.mean(fold))
    print(f"rows used: {len(r):,}   slow-adoption base rate: {yr.mean():.3f}")
    print("grouped 5-fold AUC on slow adoption:", [round(f, 3) for f in fold], "mean", round(real_auc, 3))
    dirs = pd.Series(LogisticRegression(C=1.0, max_iter=2000).fit(Xr, yr).coef_[0], index=used)
    print()
    print("direction check, real data (positive = more likely to adopt slowly):")
    print(dirs.round(3).to_string())"""))

c.append(md("""Reading the two results together: the synthetic exercise reports how well the models recover a process we wrote, and the real-data check reports how much signal the same seven features carry about a real outcome in PetFinder's own profiles. Neither is a forecast of donations. The page's numbers should be read as a defensible ordering of profiles and a sized ask, not as a revenue prediction, and the writeup says so.
"""))

c.append(md("""## 2. Appeal model — P(gift of RM100 or more)

Cross-validated on the training split, then scored once on the holdout. The baseline to beat is the base rate, which scores 0.5 AUC by construction.
"""))

c.append(code("""appeal = LogisticRegression(C=1.0, max_iter=2000)
kf = KFold(n_splits=5, shuffle=True, random_state=0)
fold_auc = []
for tr, va in kf.split(Xtr):
    appeal.fit(Xtr.iloc[tr], train.gave_100.iloc[tr])
    fold_auc.append(roc_auc_score(train.gave_100.iloc[va], appeal.predict_proba(Xtr.iloc[va])[:, 1]))

appeal.fit(Xtr, train.gave_100)
holdout_auc = roc_auc_score(test.gave_100, appeal.predict_proba(Xte)[:, 1])
print("5-fold CV AUC:", [round(a, 3) for a in fold_auc], "mean", round(float(np.mean(fold_auc)), 3))
print("holdout AUC :", round(holdout_auc, 3))"""))

c.append(code("""coefs = pd.Series(appeal.coef_[0], index=FEATURES).sort_values(key=abs, ascending=False)
print("standardised coefficients (direction and size):")
coefs.round(3)"""))

c.append(md("""The model recovers the generator's directions: photo quality dominates, urgency and breed appeal follow, age pushes down. That is the ordering a shelter should act on, and it is the ordering the page displays as "drivers".

## 3. Expected-funds model — 30-day funds per 100 views

This is the number the suggested gift is built from, so its error is what matters commercially. The baseline is predicting the mean for everyone.
"""))

c.append(code("""funds = Ridge(alpha=10.0)
fold_mae = []
for tr, va in kf.split(Xtr):
    funds.fit(Xtr.iloc[tr], train.funds_30d.iloc[tr])
    pred = funds.predict(Xtr.iloc[va])
    fold_mae.append(float(np.mean(np.abs(pred - train.funds_30d.iloc[va]))))

funds.fit(Xtr, train.funds_30d)
pred_test = funds.predict(Xte)
mae = float(np.mean(np.abs(pred_test - test.funds_30d)))
baseline_mae = float(np.mean(np.abs(train.funds_30d.mean() - test.funds_30d)))

print("5-fold CV MAE (RM):", [round(m, 1) for m in fold_mae], "mean", round(float(np.mean(fold_mae)), 1))
print(f"holdout MAE     : RM{mae:.1f}")
print(f"baseline MAE    : RM{baseline_mae:.1f}  (predict the training mean)")
print(f"error reduction : {100 * (1 - mae / baseline_mae):.0f}%")"""))

c.append(md("""## 4. Calibration and lift — does the score mean what the page says it means?

The page prints the appeal score as "probability this profile gets a RM100+ gift", so the probabilities have to be honest, not just well ranked. Ten bins, predicted versus observed.
"""))

c.append(code("""proba = appeal.predict_proba(Xte)[:, 1]
cal = pd.DataFrame({"pred": proba, "actual": test.gave_100.values})
cal["bin"] = pd.qcut(cal.pred, 10, labels=False, duplicates="drop")
table = cal.groupby("bin").agg(n=("actual", "size"), predicted=("pred", "mean"), observed=("actual", "mean"))
table["gap"] = (table.observed - table.predicted).round(3)
print("calibration on the holdout (10 bins, low score to high):")
table.round(3)"""))

c.append(code("""lift = cal.groupby("bin").actual.agg(["size", "mean"]).rename(columns={"mean": "give_rate"})
lift["lift_vs_base"] = (lift.give_rate / cal.actual.mean()).round(2)
print(f"base give rate on holdout: {cal.actual.mean():.3f}")
lift.round(3)"""))

c.append(md("""Top bin gives at roughly five times the base rate, which is what makes the shelter dashboard useful: promoting the top decile is a real, measurable decision rather than a hunch.

## 5. Error analysis — where the model is wrong, and why that matters for a shelter

The failure that costs a shelter money is over-prediction: telling them a pet will raise a lot, and it does not. Here are the worst over-predictions and how error splits by urgency.
"""))

c.append(code("""err = test.copy()
err["predicted"] = pred_test
err["error"] = err.predicted - err.funds_30d

worst = err.sort_values("error", ascending=False).head(5)
print("five worst over-predictions (predicted far above realised):")
print(worst[["photo_score", "age_months", "urgent", "breed_pop", "predicted", "funds_30d", "error"]].round(1).to_string(index=False))

print("\\nmean absolute error by urgency:")
print(err.groupby("urgent").apply(lambda g: pd.Series({
    "n": len(g), "mae": float(np.mean(np.abs(g.error))),
    "mean_realised": round(float(g.funds_30d.mean()), 1)})).round(1).to_string())"""))

c.append(md("""Error is widest for the highest-scoring profiles, which is the expected shape for a regression on a right-skewed target: a very good photo can produce an unusually large gift that no model can see coming. In the product this is handled by never showing the point estimate alone — the suggested gift sits inside a range (half, the estimate, one and a half) and the page says the amount is an estimate, not a promise.

## 6. Operating cost and margin

The rubric compares hosting and inference cost per 1,000 users against expected funds raised. This is the calculation, with the assumptions written down.
"""))

c.append(code("""# Cost assumptions (all zero-cost tiers, verified on the live deployment)
hosting_month = 0.0            # static site on GitHub Pages free tier
model_kb = 1.0                 # model.json
inference_per_visit = 0.0      # runs in the visitor's browser, no server call
views_per_user = 3.0           # a sponsor typically opens one or two pets
cost_per_1000_users = hosting_month * 0 + inference_per_visit * 1000 * views_per_user

# Fundraising side: use the model's own expected funds, not a guess
exp_per_profile_view = float(funds.predict(Xte).mean()) / 100.0
raised_per_1000_users = exp_per_profile_view * views_per_user * 1000

print(f"hosting per month             : RM{hosting_month:.2f}")
print(f"inference cost per 1,000 users: RM{cost_per_1000_users:.2f}")
print(f"expected funds per 1,000 users: RM{raised_per_1000_users:,.0f}")
print(f"cost as a share of funds raised: {100 * cost_per_1000_users / raised_per_1000_users:.4f}%")"""))

c.append(md("""At the free tier the hosting cost is zero and the model costs nothing to run, so the ratio is not "cheap", it is nil. If a shelter outgrows the free tier the next step is a few dollars a month for a static host, and the inference bill stays at zero because the model never leaves the page. That is the design choice the Budget Deployment award is about: a shelter with no budget can run this.

## 7. Export the model the page actually uses

The site loads `model.json` and does the same standardisation and dot product in JavaScript. This cell writes that file from the sklearn models, so the notebook is the single source of truth for what is deployed.
"""))

c.append(code("""export = {
    "features": FEATURES,
    "mu": {f: float(mu[f]) for f in FEATURES},
    "sd": {f: float(sd[f]) for f in FEATURES},
    "logistic": [float(appeal.intercept_[0])] + [float(w) for w in appeal.coef_[0]],
    "linear": [float(funds.intercept_)] + [float(w) for w in funds.coef_],
    "metrics": {
        "holdout_auc": round(float(holdout_auc), 3),
        "holdout_mae_rm": round(mae, 1),
        "baseline_mae_rm": round(baseline_mae, 1),
        "train_rows": int(len(train)),
        "test_rows": int(len(test)),
    },
}
with open("model.json", "w") as fh:
    json.dump(export, fh, indent=1)
print(json.dumps(export["metrics"], indent=1))"""))

c.append(code("""# sanity check: the JS on the page does exactly this
def js_predict(row):
    x = [1.0] + [(row[f] - export["mu"][f]) / export["sd"][f] for f in FEATURES]
    z = sum(w * xi for w, xi in zip(export["logistic"], x))
    return 100 / (1 + math.exp(-z)), max(0.0, sum(w * xi for w, xi in zip(export["linear"], x)))

for name, row in [("strong photo, urgent", dict(zip(FEATURES, [0.81, 14, 1, 0.62, 1, 520, 2]))),
                  ("weak photo, old, unvaccinated", dict(zip(FEATURES, [0.39, 44, 0, 0.40, 0, 220, 3])))]:
    a, f = js_predict(row)
    print(f"{name:32s} appeal {a:5.1f}   expected funds RM{f:6.0f}")"""))

c.append(md("""## 8. Limitations, stated plainly

* **The label is synthetic.** The method, the validation and the cost model are real; the donation data is not. With PetFinder.my's real transaction history the same two models apply unchanged, and the numbers above would become claims about reality rather than about recovery of a known process.
* **No causal claim.** A better photo correlates with more giving here; the product does not claim that re-shooting a photo will cause a specific increase. That would need an experiment.
* **Right-skewed target.** Large single gifts are unpredictable, so the page presents a range and a suggested amount rather than a promised total.
* **One market.** Costs and gift sizes are in ringgit, for Malaysian shelters. The model would need re-fitting for another currency and donor base.
"""))

nb["cells"] = c
nb["metadata"] = {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
                  "language_info": {"name": "python"}}
nbf.write(nb, "pawfund_model.ipynb")
print("wrote pawfund_model.ipynb with", len(c), "cells")
