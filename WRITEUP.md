<!-- Mirrors the Kaggle writeup for PetFinder.my - AI Fur Good. The Kaggle writeup page is the source of truth. Synced Sat 19 Dec 2026 11:25 EET, 1,481 words. -->
PawFund is a sponsor-a-pet page for PetFinder.my shelters. Open any pet, or type in one the model has never seen, and the page answers three questions before the visitor decides whether to give: how appealing this profile is, what this pet is expected to raise in the next 30 days, and how much to give.

The problem is small and specific. A shelter's donate button asks for money without saying why this animal, why now, or how much. PetFinder's earlier competitions worked on adoption; fundraising fails for a different reason: the visitor is curious, sees a generic ask, and leaves. The shelter also cannot tell which of its forty animals is worth promoting this week.

WHAT THE PAGE DOES

Each pet page shows three numbers. The appeal score is the modelled probability that this profile receives a gift of RM100 or more, shown out of 100, with the reasons named underneath it: strong photo, urgent medical case, older pet, thin description. It is modelled on a synthetic donation label, not on observed giving. Expected 30-day funds is what this pet is expected to raise per 100 profile views. The suggested gift is that expectation rounded to the nearest RM25, offered with two anchors at half and one and a half times it, so the visitor is choosing a size, not being told a price.

The page opens with a scorer for any pet, not just the eight samples: seven inputs produce the score, the funds and the ask in the browser. A judge can type an animal that appears nowhere in the data and watch the numbers move.

Checkout is simulated, as the rules require: no card is taken, a receipt is produced, and a progress bar tracks the pet's target. The simulated hooks are the payment and the sponsor identity: no payment provider, no charge, and no donor check beyond a typed name. Shelters get a second view, a dashboard that ranks every pet by expected funds per promo slot. That turns "who do we promote this week" into a sorted list, and it is the part we expect a shelter to use on a Monday morning.

SAFEGUARDS

A fundraising page that anyone can drive with a script is a fraud risk, so the demo enforces four rules and states a policy, all testable on the page:

- Scoring is rate limited to 20 per minute per browser.
- The same donor name on the same pet within 10 minutes is refused, so one visitor cannot inflate a pet's progress, and five simulated sponsorships per pet per session cap it further.
- Every receipt carries a checksum derived from the pet and the amount, for example PF-KOPI-375-181BBD, and the page has a box that recomputes it. A made-up receipt fails the check.
- Profiles are scored, not trusted: every score prints the seven inputs behind it, so a shelter cannot claim a high appeal without declaring the inputs that produced it.

These checks run in the browser and anyone with the source can bypass them, which the page states. A real deployment moves the same rules to a server and adds payment-provider fraud checks and SMS verification of rescuers before any payout.

THE MODELS

Two classical models, trained offline and deliberately small: the exported weights are 1.1 KB of JSON, small enough to ship to a browser, which is what makes client-side inference possible at all. Appeal is a logistic regression on seven standardised features: photo composition score, age in months, medical urgency, breed popularity, vaccination status, description length, city tier. Holdout AUC 0.743 on 350 held-out rows, which carries a 95% interval of about plus or minus 0.06, so read it as roughly 0.74; the 5-fold cross-validation mean is 0.753. Expected funds is a ridge regression on the same features, predicting 30-day funds per 100 profile views of that pet. Holdout mean absolute error RM30.8 against RM61.1 for predicting the mean, about half. Every feature is one a shelter already has when it writes a listing.

REAL-DATA CHECK

The 0.743 above comes from a synthetic label we generated, so it says how well the models recover a process we wrote, not how well they predict real giving. No public PetFinder data carries a donation label, so the honest test available is the feature set against a real outcome that does exist: adoption speed. On 14,993 real PetFinder profiles the same seven features reach a grouped 5-fold AUC of 0.617 for predicting slow adoption against a base rate of 0.497, with folds split by RescuerID so one rescuer never sits on both sides. That is against 0.743 on the synthetic holdout. The synthetic number was easy because we wrote the process ourselves. 0.617 is what these features manage on real listings, which is modest discrimination, and it is the number we would defend.

Two findings from that check are stated on the page. Photo count and description length showed no measurable signal (-0.011 and -0.010), so the page no longer claims that a reshoot or a longer write-up raises giving. The urgency flag is constant in that data (Health is coded 1-4 and never 0), so it could not be tested there at all. What the check does not say is anything about donation amounts: no such label exists in that data.

WHERE IT FAILS, STATED PLAINLY

The label. PetFinder's starter datasets predict adoption speed, and neither contains donations, which is what this product needs. The donation label here comes from a documented, seeded synthetic generator built on the same feature shapes, with the true coefficients written into the notebook. The validation above therefore measures how well the models recover a known process, not how well they predict real Malaysian giving. Swapping in real transaction history replaces one function in the notebook; the features, models, validation, export and page stay as they are.

Error concentrates where it is most expensive: the highest-scoring profiles, where an unusually large single gift is unpredictable. The notebook lists the five largest over-predictions with their profiles and splits error by urgency rather than hiding them. The page answers it by showing the suggested gift with two anchors around it and labelling it an estimate, not a price.

No causal claims. A better photo correlates with more giving in the synthetic model, and the real-data check found no measurable photo signal at all, so PawFund claims neither. Testing it needs an experiment.

RUNNING COST

Marginal inference cost is zero. The model runs on the visitor's device, so there is no server call, no API bill and no per-visit cost of any kind, including the free-form scorer. What recurs is a static host and the occasional retrain. Hosting is a free static tier today, so the monthly bill is zero and stays zero until traffic needs a paid static host, a few dollars a month, and that upgrade adds no inference cost because the model never leaves the page. There is no model server and no API call, so scoring a new pet costs nothing and returns instantly.

This is a design constraint, not an accident. We assume the user is a shelter with no budget, no engineer and unreliable connectivity. A page that needs an API key, a server and a monthly invoice is a page they will not run.

Per 1,000 active users the cost is RM0 in inference and RM0 in hosting, and about RM23 a month only if traffic forces a paid static host: a flat bill, not a per-user one. On the funds side the model outputs RM340 per 100 profile views; at three views per user that is RM10,200 per 1,000 users per 30 days, so even the paid-host case is about 0.2% of expected funds. That is the synthetic model's output, gross of payment processing, which does not exist yet because checkout is simulated: read the ratio as the shape of the economics, not a forecast.

WHAT I WOULD DO NEXT

Fit on real donation logs from one shelter, which turns the synthetic exercise into a real forecast and would change the feature weights. Then a two-week A/B test of the sized ask against a fixed ask, measured in ringgit per visitor, the only honest way to know whether it raises more money rather than describing it better.

WHAT THE MONEY MEANS

RM340 per 100 profile views is not an abstraction. At SPCA Selangor's published RM30 to feed and shelter a rescued pet for a month it is about eleven animal-months. At their kennel sponsorship, RM5,000 a year or about RM417 a month for full care, it is most of one animal-month. At MDDB's published RM100 a month per able-bodied dog it is three and a half dog-months, and at WOOFF Langkawi's RM450 all-in rate about three-quarters of one. All four rates are on the shelters' own pages.

LINKS

Live demo: https://mrx94783.github.io/pawfund/
Code: https://github.com/mrx94783/pawfund
Model notebook: https://www.kaggle.com/code/youssefkhaledeg/pawfund-model
Demo video: https://www.youtube.com/watch?v=J7HYXAClUsU
