# PawFund — sponsor a rescue pet

A digital fundraising system for PetFinder.my shelters. A visitor opens a rescue pet,
sees why that pet is worth sponsoring, gets a gift amount sized to that pet's expected
funds, and completes a (simulated) sponsorship with a receipt and progress bar.
Shelters get a dashboard ranking pets by expected funds per promo slot.

Built for the Kaggle **PetFinder.my - AI Fur Good** hackathon.

## How it works

* `train.py` trains two small classical models offline in pure Python, no dependencies:
  a logistic regression for P(RM100+ gift) and a linear regression for expected 30-day
  funds. It writes `web/model.json` (about 1 KB of weights).
* `web/index.html` is the whole product: static HTML, CSS and JS. The model runs in the
  visitor's browser, so inference costs nothing per visit and the host serves one file.
* Payments are simulated on purpose (the rules require a sandbox checkout).

## Reproduce

```bash
python3 train.py          # writes web/model.json, prints holdout metrics
cd web && python3 -m http.server 8000
```

Holdout numbers from the committed model: AUC 0.748, expected-funds MAE RM28.6
against RM57.5 for predicting the mean.

## Data

The training labels come from a documented synthetic generator in `train.py` that mimics
the shape of PetFinder.my's Adoption Prediction and Pawpularity datasets. No live
PetFinder.my data is scraped or copied, per the competition rules.
