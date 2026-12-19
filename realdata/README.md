# realdata

Everything here is about the real-data check: the same seven features, or the full profile,
scored against a real PetFinder outcome (slow adoption, AdoptionSpeed >= 3) on the
Adoption Prediction training file, 14,993 rows x 24 columns.

## Files

- `real_eval.py` — the runnable script. StratifiedGroupKFold(5) grouped by RescuerID, seed 0,
  so every model sees identical folds and the comparison is paired. Trains B0 base rate,
  B1 the notebook's seven-feature logistic, M1 logistic on the full profile, M2 gradient
  boosting on the full profile, M3 logistic plus description TF-IDF, and writes a JSON.
- `results.json` — the output of one run of `real_eval.py`, produced with the **original
  urgency definition** (`Health != 0`, true for every row, so the column is dropped).
  B1 0.6169, M1 0.6567, M2 0.6866.

## The urgency definition, and why two numbers exist

Our first definition was wrong. Health is coded 1-4 and never 0, so `Health != 0` is true for
every row: the feature was dead by construction, not absent from the data. The intended
definition is `Health >= 2` (injured or unhealthy), which is live on 3.4% of profiles.

Re-run with the corrected definition, on the same folds:

| model | original (Health != 0) | corrected (Health >= 2) |
|---|---|---|
| B1 seven-feature logistic | 0.6169 | 0.6171 |
| M2 gradient boosting, full profile | 0.6866 | 0.6850 |

Per-fold deltas for B1: +0.0006, +0.0014, -0.0002, -0.0011, +0.0002. The boosting delta is
-0.0016, which is fold noise, and the flag is redundant there because Health is already a
categorical column. Both published results round to the same figures the writeup quotes.

Corrected direction coefficients (positive = slower adoption), seven-feature logistic:
breed frequency +0.311, age +0.232, vaccinated +0.168, city tier +0.121, urgent +0.054,
photo score -0.008, description length -0.014.

`real_eval.py` in this repo now carries the corrected definition; `results.json` predates it,
which is why the table above is the reference for the corrected numbers.
