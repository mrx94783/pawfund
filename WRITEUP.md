# PawFund: a sponsor-a-pet page that sizes the ask to the pet

**Live system:** https://mrx94783.github.io/pawfund/
**Code:** https://github.com/mrx94783/pawfund
**Notebook:** https://github.com/mrx94783/pawfund/blob/main/notebook/pawfund_model.ipynb

## The problem, in one paragraph

A shelter's donate button asks for money without saying why this animal, why now, or how much. PetFinder.my's earlier competitions solved the first half of that problem: better photos and better profiles get animals adopted faster. Fundraising is the other half, and it fails for a different reason. A visitor arrives curious, sees a generic ask, and leaves. The shelter cannot tell which of its forty animals is worth promoting this week, and cannot tell what a realistic gift looks like for a scared ten-year-old tabby versus a photogenic six-month-old puppy. PawFund answers those two questions on the page, per animal, with two small models and no running cost.

## What the system does

A visitor opens a pet and sees three numbers that decide whether they give:

1. **Appeal score** — the modelled probability that this profile receives a gift of RM100 or more. Shown as a number out of 100 with the reasons named underneath: strong photo, urgent medical case, older pet, thin description.
2. **Expected 30-day funds** — what this pet is expected to raise per 100 profile views.
3. **Suggested gift** — derived from that expectation, rounded, with two anchors around it (half and one and a half). Not a fixed default, and not a hard ask.

The sponsorship itself is a simulated checkout, as the rules require: no card, a receipt, and a progress bar toward the pet's target. Shelters get a second view, the dashboard, which ranks every pet by expected funds per promo slot. That is the "who do we push this week" decision made measurable, and it is the part a shelter would actually use on a Monday morning.

Everything runs in the visitor's browser. The trained weights ship as a 1 KB JSON file; the page does the standardisation and the two dot products in JavaScript.

## The models

Two classical models, trained offline, deliberately small:

* **Appeal** — logistic regression on seven standardised features: photo composition score, age in months, medical urgency, breed popularity, vaccination status, description length, city tier. Holdout AUC 0.743 (5-fold CV mean 0.753).
* **Expected funds** — ridge regression on the same features. Holdout mean absolute error RM30.8 against RM61.1 for predicting the mean, a 50% reduction.

The features are the ones a shelter already has when it writes a listing, and the ones PetFinder.my's own Pawpularity competition showed to be signal for how a pet is perceived. The ordering the model learns is the ordering a shelter should act on: photo quality dominates, urgency and breed appeal follow, age pushes down.

**On the label, stated plainly.** PetFinder's starter datasets predict adoption speed; neither contains donations, which is what this product needs. So the donation label comes from a documented, seeded synthetic generator built on the same feature shapes, with the true coefficients written into the notebook. That means the validation above measures how well the models recover a known process, not how well they predict real Malaysian giving. Swapping in PetFinder.my's real transaction history replaces one function in the notebook and nothing else: the features, the models, the validation, the export and the page all stay as they are. I would rather say that than present synthetic numbers as evidence about the world.

## Validation, and where it fails

* **Calibration** matters here because the page prints the appeal score as a probability. On the holdout the ten deciles track predicted against observed closely; the top decile gives at roughly five times the base rate, which is what makes the dashboard's ranking worth acting on.
* **Lift** is the business case for the dashboard: promoting the top decile is not a hunch.
* **Error** is worst where it is most expensive: the highest-scoring profiles, where an unusually large single gift is unpredictable. The product handles that by never showing the point estimate alone. The suggested gift always arrives inside a range, and the page says it is an estimate.

The failure mode that would cost a shelter money is over-prediction, so the notebook lists the five worst over-predictions with their profiles, and splits error by urgency. Both are in the notebook, not hidden.

## Operating cost and margin

The rubric compares hosting and inference cost per 1,000 users against expected funds raised. For PawFund the inference cost is not small, it is zero: the model runs on the visitor's device, so there is no server call, no API bill and no per-visit cost of any kind. Hosting is a static site on a free tier, so the monthly bill is zero and stays at zero until traffic is large enough to need a paid static host, which is a few dollars a month. The model never leaves the page, so that upgrade does not add inference cost.

Against that, the model's own expected funds put roughly RM5,800 per 1,000 visitors through the page at the assumed three pet views each. The ratio of cost to funds raised is therefore not a percentage worth quoting: at the free tier the cost line is nil.

This is a deliberate design constraint, not an accident. A shelter with no budget, no engineer and unreliable connectivity is the user. A page that needs an API key, a server and a monthly invoice is a page they will not run.

## What is deliberately not here

* **No causal claims.** A better photo correlates with more giving. PawFund does not claim that re-shooting a photo causes a specific increase; that needs an experiment, and a shelter running two versions of a listing would settle it.
* **No live PetFinder.my data.** Nothing is scraped or copied, per the rules. The demo runs on synthetic profiles.
* **No payment processing.** Checkout is simulated so judges can test it without charges; the writeup says which hooks are simulated: the payment step and the receipt.
* **No physical fundraising.** Digital only, as required.

## What I would do next

1. Fit on real donation logs from one shelter, which turns the synthetic recovery exercise into a real forecast and would likely change the feature weights substantially.
2. A two-week A/B test of the sized ask against a fixed ask, measured in ringgit per visitor, which is the only honest way to know whether the product raises more money rather than merely describing it better.
3. Donor-side modelling: repeat giving is worth more than any single gift, and the current model says nothing about who comes back.

## Links

* Live: https://mrx94783.github.io/pawfund/
* Code: https://github.com/mrx94783/pawfund
* Notebook (executed, outputs included): https://github.com/mrx94783/pawfund/blob/main/notebook/pawfund_model.ipynb
* Demo video: [to be recorded, under 3 minutes]
