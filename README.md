# PawFund — sponsor a rescue pet

A digital fundraising system for PetFinder.my shelters. A visitor opens a rescue pet,
sees why that pet is worth sponsoring, gets a gift amount sized to that pet's expected
funds, and completes a (simulated) sponsorship with a receipt and progress bar.
Shelters get a dashboard ranking pets by expected funds per promo slot.

Built for the Kaggle **PetFinder.my - AI Fur Good** hackathon. The running page:
https://mrx94783.github.io/pawfund/

## Results, and what each number means

Two numbers, two different jobs. Neither is a forecast of donations.

**Real data, 0.617 AUC.** The same seven features, checked against a real PetFinder
outcome that exists in public data: adoption speed. On the PetFinder Adoption Prediction
training file (14,993 profiles, 24 columns), grouped 5-fold cross-validation with folds
split by `RescuerID` gives a mean AUC of **0.617** for predicting slow adoption (folds
0.623, 0.619, 0.637, 0.609, 0.597; base rate 0.497). That is modest discrimination, and
the honest number for this feature set. The direction check is the more useful finding:
breed popularity (+0.311), age in months (+0.239), vaccinated (+0.164) and city tier
(+0.121) point the way you would expect, while photo count (-0.011) and description
length (-0.010) show no measurable signal, and the medical-urgency flag is constant in
that data (Health is coded 1 to 4, never 0), so it could not be tested at all. A gradient-boosted model on the full profile reaches 0.687 on the same folds, and the gain is saturated there: 200 to 800 trees, two learning rates and a boost-plus-logistic blend all land within 0.002. Script and full output are in `realdata/`. That is
why the page does not claim that a reshoot or a longer write-up raises giving.

**Synthetic labels, AUC 0.743, MAE RM30.8.** The models the page actually runs are
trained on **synthetic labels** from the documented generator in `train.py`, not on any
donation record: 1,050 training rows and 350 holdout rows, predicting P(gift of RM100 or
more) and expected 30-day funds per 100 profile views. On that holdout the appeal model
reaches AUC 0.743, and the funds model an MAE of RM30.8 against RM61.1 for predicting the
mean. These numbers say how well the models recover a process we wrote. They are not
evidence about giving, because no public PetFinder data carries a donation label.

The real-data run, with its outputs, is section "1b. Real-data check" in the Kaggle
notebook: https://www.kaggle.com/code/youssefkhaledeg/pawfund-model . The copy in this
repo, `docs/pawfund_model.ipynb`, is an earlier export of that notebook and is not kept in
step with it; treat the Kaggle version as the one that ran.

## How it works

* `train.py` trains two small classical models offline in pure Python, no dependencies:
  a logistic regression for P(RM100+ gift) and a linear regression for expected 30-day
  funds. It writes `web/model.json` (about 1 KB of weights).
* `docs/index.html` is the whole product: static HTML, CSS and JS. The model runs in the
  visitor's browser, so inference costs nothing per visit and the host serves one file.
* Payments run through a test-mode rail: real code for bill creation, a hosted page, a signed
  callback, an amount check and an idempotent ledger, against a local simulator of toyyibPay's
  sandbox (`payments/`). The provider page and its key are simulated; the flow is not. No money moves.

## Reproduce

```bash
python3 train.py                   # writes web/model.json, prints holdout metrics
cp web/model.json docs/model.json  # the deployed page reads the docs/ copy
cd docs && python3 -m http.server 8000
```

`web/` mirrors `docs/`, which is the directory GitHub Pages serves.

## Data

* **Training labels: synthetic.** They come from a documented generator in `train.py`
  that mimics the shape of PetFinder.my's Adoption Prediction and Pawpularity datasets.
  Nothing in the deployed model is trained on donation data, because no public
  PetFinder data has a donation label.
* **Real-data check: PetFinder.my Adoption Prediction, tabular tables only.** 14,993 rows
  and 24 columns, read from the CC0 Kaggle Datasets mirror
  `datuman/petfinder-adoption-tabular-only-tables`. The official copy sits behind the 2019
  competition's rules, which a Kaggle account can only accept after phone verification;
  it is the same `train.csv`.
* No live PetFinder.my data is scraped or copied, per the competition rules.
