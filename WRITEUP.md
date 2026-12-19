<!-- Mirrors the Kaggle writeup for PetFinder.my - AI Fur Good. The Kaggle writeup page is the source of truth. Synced Sat 19 Dec 2026 11:49 EET. -->
PawFund is a sponsor-a-pet page for PetFinder.my shelters. Open any pet, or type in one the model has never seen, and the page answers three questions before the visitor decides whether to give: how appealing this profile is, what this pet is expected to raise in the next 30 days, and how much to give.

A donate button asks for money without saying why this animal, why now, or how much. PetFinder's earlier competitions worked on adoption; fundraising fails differently: the visitor is curious, sees a generic ask, and leaves. The shelter also cannot tell which of its forty animals is worth promoting this week.

WHAT THE PAGE DOES

Each pet page shows three numbers. The appeal score is the modelled probability of a gift of RM100 or more, out of 100, with the drivers named underneath: older pet, common breed, not yet vaccinated, crowded state, urgent medical case. It is modelled on a synthetic donation label, not on observed giving. Expected 30-day funds is what this pet is expected to raise per 100 profile views. The suggested gift is that expectation rounded to the nearest RM25, with anchors at half and one and a half times it, so the visitor chooses a size.

The page opens with a scorer for any pet, not just the eight samples: type an animal that appears nowhere in the data and the numbers move.

No live payment processing. The rail is real code: bill creation, a hosted page, a signed callback, an amount check and an idempotent ledger, running against a local simulator of toyyibPay's sandbox. What is simulated is the provider page and its key, not the flow: a replayed callback or a reloaded return URL cannot credit twice, and a tampered hash or a wrong amount is refused. A ledger records each verified gift against a labelled demo shelter. Shelters get a second view, a dashboard ranking every pet by expected funds per promo slot, which turns "who do we promote this week" into a sorted list: a promotion scheduler, not an intake or euthanasia priority.

SAFEGUARDS

A page anyone can drive with a script is a fraud risk, so the demo enforces four rules: scoring is rate limited to 20 per minute per browser; the same donor on the same pet within 10 minutes is refused, capped at five sponsorships per pet per session; every gift is a bill credited only when the callback signature verifies and the amount matches, so a replay cannot credit twice; and every score prints the seven inputs behind it.

These run in the browser and can be bypassed by anyone with the source, which the page states; a real deployment moves them server-side and adds SMS verification of rescuers before any payout.

THE MODELS

Two classical models, trained offline and deliberately small: the exported weights are 1.1 KB of JSON, small enough to ship to a browser, which is what makes client-side inference possible. Appeal is a logistic regression on seven standardised features: photo composition score, age in months, medical urgency, breed popularity, vaccination status, description length, city tier. Holdout AUC 0.743 on 350 held-out rows, which carries a 95% interval of about plus or minus 0.06, so read it as roughly 0.74; the 5-fold cross-validation mean is 0.753. Expected funds is a ridge regression on the same features, predicting 30-day funds per 100 profile views of that pet. Holdout mean absolute error RM30.8 against RM61.1 for predicting the mean, about half.

REAL-DATA CHECK

The 0.743 comes from a synthetic label we generated, so it says how well the models recover a process we wrote, not how well they predict real giving. No public PetFinder data carries a donation label, so the honest test is the feature set against a real outcome that exists: adoption speed. On 14,993 real profiles the same seven features reach a grouped 5-fold AUC of 0.617 for predicting slow adoption against a base rate of 0.497, folds split by RescuerID. The synthetic number was easy because we wrote the process; 0.617 is what these features manage on real listings.

It is not the best this data supports. On identical folds, gradient boosting over the full profile, 14 categorical and 5 numeric columns with the categoricals passed as ordinal codes plus a few derived counts and 300 iterations, reaches AUC 0.687, better on every fold by 0.05 to 0.08, with Brier 0.224 against 0.240. A plain logistic on the same features gets 0.657, and TF-IDF over the description changes nothing (0.654), the same null result as the photo finding. Its limits: the 0-6 month group is 68% of the data and the weakest at 0.651; the fastest adoptions cannot be flagged at all, 410 profiles where the mean prediction is 0.43 against an observed 0.00; the fee 1-99 bucket holds 82 rows and supports no claim; and the calibration slope is 0.86, with the lowest bin over-optimistic by six points. The gain is saturated at this feature set. The script and its full output are in the repo, realdata/real_eval.py and results.json.

Photo count and description length showed no measurable signal in the seven-feature model (-0.008 and -0.014), so the page does not claim that a reshoot or a longer write-up raises giving. The urgency flag as we first defined it, Health not equal to 0, was true for every row and carried no signal; defined as intended, Health 2 or higher, it covers 3.4% of profiles and points the expected way (+0.054). Neither published result moves: 0.6171 against 0.6169, 0.6850 against 0.6866. Our error, not a gap in the data.

WHERE IT FAILS, STATED PLAINLY

The label. The donation label comes from a documented, seeded synthetic generator built on the same feature shapes, with the true coefficients written into the notebook. The validation above therefore measures how well the models recover a known process. Swapping in real transaction history replaces one function in the notebook; the features, models, validation, export and page stay as they are.

Error concentrates where it is most expensive: the highest-scoring profiles, where an unusually large single gift is unpredictable. The notebook lists the five largest over-predictions and splits error by urgency rather than hiding them. The page answers it by labelling the suggested gift an estimate, not a price.

No causal claims either way: a better photo correlates with more giving in the synthetic model, the real-data check found no measurable photo signal, and settling it needs an experiment.

RUNNING COST

Marginal inference cost is zero. The model runs on the visitor's device, so there is no server call, no API bill and no per-visit cost, including the free-form scorer. What recurs is a static host and the occasional retrain. Hosting is a free static tier today and stays free until traffic needs a paid static host, a few dollars a month, which adds no inference cost because the model never leaves the page.

We assume a shelter with no budget, no engineer and unreliable connectivity. A page that needs an API key, a server and a monthly invoice is one they will not run.

Per 1,000 active users the cost is RM0 in inference and RM0 in hosting, and a few dollars a month only past the free tier, which the notebook models as RM0. On the funds side the model's mean prediction across the sample profiles is about RM193 per 100 profile views; at three views per user that is about RM5,785 per 1,000 users per 30 days, so even the paid-host case is under one percent of expected funds. The mean is quoted because the strongest profile would flatter it. All of it is the synthetic model's output, gross of payment processing that does not exist yet: read it as the shape of the economics, not a forecast.

WHO PAYS, AND HOW IT REACHES A SHELTER

The donor pays at the moment of sponsorship, by Malaysian online banking (FPX) or card, with the shelter named as payee. Money goes donor to provider to the shelter's account; PawFund never holds it and takes no cut. In test mode the provider is a simulator and nothing moves; a real toyyibPay sandbox replaces one module and needs a public callback URL.

WHAT THE MONEY MEANS

RM340 per 100 profile views is not an abstraction. At SPCA Selangor's published RM30 to feed and shelter a rescued pet for a month it is about eleven animal-months. At their kennel sponsorship, RM5,000 a year or about RM417 a month for full care, it is most of one animal-month. At MDDB's RM100 a month per able-bodied dog it is three and a half dog-months, and at WOOFF Langkawi's RM450 all-in rate about three-quarters of one. All four rates are on their own pages.

WHAT I WOULD DO NEXT

Fit on real donation logs from one shelter, then A/B the sized ask against a fixed ask in ringgit per visitor: the only honest test of whether it raises more.

LINKS

Live demo: https://mrx94783.github.io/pawfund/
Code: https://github.com/mrx94783/pawfund
Model notebook: https://www.kaggle.com/code/youssefkhaledeg/pawfund-model
Demo video: https://www.youtube.com/watch?v=J7HYXAClUsU
