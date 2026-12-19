<!-- Mirrors the Kaggle writeup for PetFinder.my - AI Fur Good. The Kaggle writeup page is the source of truth. Synced Sat 19 Dec 2026 11:35 EET. -->
PawFund is a sponsor-a-pet page for PetFinder.my shelters. Open any pet, or type in one the model has never seen, and the page answers three questions before the visitor decides whether to give: how appealing this profile is, what this pet is expected to raise in the next 30 days, and how much to give.

The problem is specific. A donate button asks for money without saying why this animal, why now, or how much. PetFinder's earlier competitions worked on adoption; fundraising fails differently: the visitor is curious, sees a generic ask, and leaves. The shelter also cannot tell which of its forty animals is worth promoting this week.

WHAT THE PAGE DOES

Each pet page shows three numbers. The appeal score is the modelled probability of a gift of RM100 or more, out of 100, with the reasons named underneath: strong photo, urgent medical case, older pet, thin description. It is modelled on a synthetic donation label, not on observed giving. Expected 30-day funds is what this pet is expected to raise per 100 profile views. The suggested gift is that expectation rounded to the nearest RM25, offered with two anchors at half and one and a half times it, so the visitor chooses a size rather than being told a price.

The page opens with a scorer for any pet, not just the eight samples: seven inputs produce the score, the funds and the ask in the browser. Type an animal that appears nowhere in the data and the numbers move.

No live payment processing. The rail is real code: bill creation, a hosted page, a signed callback, an amount check and an idempotent ledger, running against a local simulator of toyyibPay's sandbox. What is simulated is the provider page and its key, not the flow: a replayed callback or a reloaded return URL cannot credit twice, and a tampered hash or a wrong amount is refused. A ledger records each verified gift against a labelled demo shelter. Shelters get a second view, a dashboard ranking every pet by expected funds per promo slot, which turns "who do we promote this week" into a sorted list. That is the part we expect a shelter to use on a Monday morning.

SAFEGUARDS

A page anyone can drive with a script is a fraud risk, so the demo enforces four rules: scoring is rate limited to 20 per minute per browser; the same donor name on the same pet within 10 minutes is refused, and five sponsorships per pet per session cap it further; every gift is a bill with a provider reference, credited only when the callback signature verifies and the amount matches, so a replayed callback cannot credit twice; and every score prints the seven inputs behind it, so a shelter cannot claim high appeal without declaring them.

These checks run in the browser and anyone with the source can bypass them, which the page states. A real deployment moves them server-side and adds provider fraud checks and SMS verification of rescuers before any payout.

THE MODELS

Two classical models, trained offline and deliberately small: the exported weights are 1.1 KB of JSON, small enough to ship to a browser, which is what makes client-side inference possible. Appeal is a logistic regression on seven standardised features: photo composition score, age in months, medical urgency, breed popularity, vaccination status, description length, city tier. Holdout AUC 0.743 on 350 held-out rows, which carries a 95% interval of about plus or minus 0.06, so read it as roughly 0.74; the 5-fold cross-validation mean is 0.753. Expected funds is a ridge regression on the same features, predicting 30-day funds per 100 profile views of that pet. Holdout mean absolute error RM30.8 against RM61.1 for predicting the mean, about half.

REAL-DATA CHECK

The 0.743 comes from a synthetic label we generated, so it says how well the models recover a process we wrote, not how well they predict real giving. No public PetFinder data carries a donation label, so the honest test is the feature set against a real outcome that exists: adoption speed. On 14,993 real profiles the same seven features reach a grouped 5-fold AUC of 0.617 for predicting slow adoption against a base rate of 0.497, folds split by RescuerID so one rescuer never sits on both sides. The synthetic number was easy because we wrote the process; 0.617 is what these features manage on real listings.

It is not the best this data supports. On identical folds, gradient boosting over the full profile, 14 categorical and 5 numeric columns one-hot encoded plus a few derived counts and 300 iterations, reaches AUC 0.687, better on every fold by 0.05 to 0.08, with Brier 0.224 against 0.240. A plain logistic on the same full features gets 0.657, and adding TF-IDF over the description text changes nothing (0.654), the same null result as the photo finding. Its limits belong with the number: the 0-6 month group is 68% of the data and the weakest at 0.651; the fastest adoptions cannot be flagged at all, 410 profiles where the mean prediction is 0.43 against an observed 0.00; the fee 1-99 bucket holds 82 rows and supports no claim; and the calibration slope is 0.86, with the lowest bin over-optimistic by six points. The gain is saturated: 200 to 800 trees, two learning rates and a blend all land within 0.002. The script and its full output are in the repo, realdata/real_eval.py and results.json.

Photo count and description length showed no measurable signal in the seven-feature model (-0.011 and -0.010), so the page does not claim that a reshoot or a longer write-up raises giving. The urgency flag as we first defined it, Health not equal to 0, was true for every row, so it carried no signal; defined as intended, Health 2 or higher, it covers 3.4% of profiles. That was our error, not a gap in the data.

WHERE IT FAILS, STATED PLAINLY

The label. The donation label comes from a documented, seeded synthetic generator built on the same feature shapes, with the true coefficients written into the notebook. The validation above therefore measures how well the models recover a known process. Swapping in real transaction history replaces one function in the notebook; the features, models, validation, export and page stay as they are.

Error concentrates where it is most expensive: the highest-scoring profiles, where an unusually large single gift is unpredictable. The notebook lists the five largest over-predictions and splits error by urgency rather than hiding them. The page answers it by showing the suggested gift with two anchors and labelling it an estimate, not a price.

No causal claims. A better photo correlates with more giving in the synthetic model, and the real-data check found no measurable photo signal at all, so PawFund claims neither. Testing it needs an experiment.

RUNNING COST

Marginal inference cost is zero. The model runs on the visitor's device, so there is no server call, no API bill and no per-visit cost, including the free-form scorer. What recurs is a static host and the occasional retrain. Hosting is a free static tier today and stays free until traffic needs a paid static host, a few dollars a month, which adds no inference cost because the model never leaves the page.

We assume the user is a shelter with no budget, no engineer and unreliable connectivity. A page that needs an API key, a server and a monthly invoice is a page they will not run.

Per 1,000 active users the cost is RM0 in inference and RM0 in hosting, and about RM23 a month only if traffic forces a paid host: a flat bill, not a per-user one. On the funds side the model outputs RM340 per 100 profile views; at three views per user that is RM10,200 per 1,000 users per 30 days, so even the paid-host case is about 0.2% of expected funds. That is the synthetic model's output, gross of payment processing, which does not exist because checkout is simulated: read it as the shape of the economics, not a forecast.

WHAT THE MONEY MEANS

RM340 per 100 profile views is not an abstraction. At SPCA Selangor's published RM30 to feed and shelter a rescued pet for a month it is about eleven animal-months. At their kennel sponsorship, RM5,000 a year or about RM417 a month for full care, it is most of one animal-month. At MDDB's RM100 a month per able-bodied dog it is three and a half dog-months, and at WOOFF Langkawi's RM450 all-in rate about three-quarters of one. All four rates are on the shelters' own pages.

WHAT I WOULD DO NEXT

Fit on real donation logs from one shelter, which turns the synthetic exercise into a real forecast. Then a two-week A/B test of the sized ask against a fixed ask, measured in ringgit per visitor: the only honest way to know whether it raises more money.

LINKS

Live demo: https://mrx94783.github.io/pawfund/
Code: https://github.com/mrx94783/pawfund
Model notebook: https://www.kaggle.com/code/youssefkhaledeg/pawfund-model
Demo video: https://www.youtube.com/watch?v=J7HYXAClUsU
