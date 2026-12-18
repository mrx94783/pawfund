"""Train tiny classical models for the PetFinder fundraising demo.

Two models, both pure-Python (no numpy needed):
  1. logistic regression  -> P(a donation of RM100+ happens for this profile)
  2. linear regression    -> expected 30-day funds raised for this profile
Trained on documented synthetic data that mimics the shape of PetFinder's
Adoption Prediction / Pawpularity datasets. Output: web/model.json
"""
import json, math, random

random.seed(7)
FEATURES = ["photo_score", "age_months", "urgent", "breed_pop", "vaccinated", "desc_len", "city_tier"]

def make_rows(n):
    rows = []
    for _ in range(n):
        f = {
            "photo_score": round(random.betavariate(2, 2), 3),
            "age_months": random.randint(2, 96),
            "urgent": 1 if random.random() < 0.35 else 0,
            "breed_pop": round(random.betavariate(2, 3), 3),
            "vaccinated": 1 if random.random() < 0.7 else 0,
            "desc_len": random.randint(40, 900),
            "city_tier": random.choice([1, 2, 3]),
        }
        # ground truth used only to generate the synthetic label
        logit = (-4.1 + 3.1 * f["photo_score"] + 1.5 * f["urgent"]
                 + 1.6 * f["breed_pop"] + 0.9 * f["vaccinated"]
                 - 0.012 * f["age_months"] + 0.0012 * f["desc_len"])
        p = 1 / (1 + math.exp(-logit))
        f["y"] = 1 if random.random() < p else 0
        f["amount"] = max(0.0, 35 + 190 * f["photo_score"] + 95 * f["urgent"]
                          + 70 * f["breed_pop"] - 0.55 * f["age_months"]
                          + 0.05 * f["desc_len"] + random.gauss(0, 38))
        rows.append(f)
    return rows

def standardize(rows):
    mu, sd = {}, {}
    for k in FEATURES:
        vals = [r[k] for r in rows]
        m = sum(vals) / len(vals)
        v = sum((x - m) ** 2 for x in vals) / len(vals)
        mu[k], sd[k] = m, math.sqrt(v) or 1.0
    return mu, sd

def vec(r, mu, sd):
    return [1.0] + [(r[k] - mu[k]) / sd[k] for k in FEATURES]

def sigmoid(z):
    return 1 / (1 + math.exp(-max(-30, min(30, z))))

def train_logistic(rows, mu, sd, epochs=600, lr=0.25, lam=25.0):
    w = [0.0] * (len(FEATURES) + 1)
    for _ in range(epochs):
        grad = [0.0] * len(w)
        for r in rows:
            x = vec(r, mu, sd)
            err = sigmoid(sum(wi * xi for wi, xi in zip(w, x))) - r["y"]
            for i in range(len(w)):
                grad[i] += err * x[i]
        for i in range(len(w)):
            reg = 0.0 if i == 0 else lam * w[i]
            w[i] -= lr * (grad[i] + reg) / len(rows)
    return w

def train_linear(rows, mu, sd, epochs=800, lr=0.08, lam=10.0):
    w = [0.0] * (len(FEATURES) + 1)
    for _ in range(epochs):
        grad = [0.0] * len(w)
        for r in rows:
            x = vec(r, mu, sd)
            err = sum(wi * xi for wi, xi in zip(w, x)) - r["amount"]
            for i in range(len(w)):
                grad[i] += err * x[i]
        for i in range(len(w)):
            reg = 0.0 if i == 0 else lam * w[i]
            w[i] -= lr * (grad[i] + reg) / len(rows)
    return w

def auc(pairs):
    pos = [s for s, y in pairs if y == 1]
    neg = [s for s, y in pairs if y == 0]
    if not pos or not neg:
        return 0.0
    wins = sum(1 for p in pos for n in neg if p > n) + 0.5 * sum(1 for p in pos for n in neg if p == n)
    return wins / (len(pos) * len(neg))

def main():
    data = make_rows(1400)
    split = int(len(data) * 0.75)
    tr, te = data[:split], data[split:]
    mu, sd = standardize(tr)
    wl = train_logistic(tr, mu, sd)
    wr = train_linear(tr, mu, sd)
    pairs = [(sum(a * b for a, b in zip(wl, vec(r, mu, sd))), r["y"]) for r in te]
    mae = sum(abs(sum(a * b for a, b in zip(wr, vec(r, mu, sd))) - r["amount"]) for r in te) / len(te)
    base_mae = sum(abs(sum(r["amount"] for r in tr) / len(tr) - r["amount"]) for r in te) / len(te)
    out = {
        "features": FEATURES,
        "mu": mu, "sd": sd,
        "logistic": wl, "linear": wr,
        "metrics": {
            "holdout_auc": round(auc(pairs), 3),
            "holdout_mae_rm": round(mae, 1),
            "baseline_mae_rm": round(base_mae, 1),
            "train_rows": len(tr), "test_rows": len(te),
        },
    }
    with open("web/model.json", "w") as fh:
        json.dump(out, fh, indent=1)
    print(json.dumps(out["metrics"], indent=1))
    print("wrote web/model.json")

if __name__ == "__main__":
    main()
