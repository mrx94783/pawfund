<!-- This file mirrors the Kaggle writeup as submitted to PetFinder.my - AI Fur Good. Source of truth is the Kaggle writeup page; last synced Sat 19 Dec 2026 11:23 EET, 1,327 words. -->

PawFund is a sponsor-a-pet page for PetFinder.my shelters. Open any pet, or type in one the model has never seen, and the page answers three questions before the visitor decides whether to give: how appealing this profile is, what this pet is expected to raise in the next 30 days, and how much to give. The suggested gift is sized to the pet rather than set to a fixed default.

The problem is small and specific. A shelter's donate button asks for money without saying why this animal, why now, or how much. Better photos and better profiles get animals adopted faster, which is what PetFinder's earlier competitions worked on. Fundraising fails for a different reason: the visitor is curious, sees a generic ask, and leaves. The shelter also cannot tell which of its forty animals is worth promoting this week.

WHAT THE PAGE DOES

Each pet page shows three numbers. The appeal score is the modelled probability that this profile receives a gift of RM100 or more, shown out of 100 with the reasons named underneath it: strong photo, urgent medical case, older pet, thin description. Expected 30-day funds is what this pet is expected to raise per 100 profile views. The suggested gift is derived from that expectation, rounded, and offered with two anchors at half and one and a half times it, so the visitor is choosing a size, not being told a price.

The page opens with a scorer for any pet, not just the eight samples. Seven inputs, the ones a shelter already has when it writes a listing, produce the score, the expected funds and the ask in the browser. A judge can type an animal that appears nowhere in the data and see the numbers move, which is the point: the product is the model, not a demo of eight rows.

Checkout is simulated, as the rules require: no card is taken, a receipt is produced, and a progress bar tracks the pet's target. Shelters get a second view, a dashboard that ranks every pet by expected funds per promo slot. That turns "who do we promote this week" into a sorted list, and it is the part a shelter would use on a Monday morning.

SAFEGUARDS

A fundraising page that anyone can drive with a script is a fraud risk, so the demo enforces four rules and states a policy, all testable on the page:

- Scoring is rate limited to 20 per minute per browser.
- The same donor name on the same pet within 10 minutes is refused, so a single visitor cannot inflate a pet's progress by clicking repeatedly.
- Every receipt carries a checksum derived from the pet and the amount, for example PF-KOPI-375-181BBD, and the page has a box that recomputes it. A made-up receipt fails the check.
- Five simulated sponsorships per pet per session, and the progress bar cannot pass the pet's target.
- Profiles are scored, not trusted: every score prints the seven inputs behind it, so a shelter cannot claim a high appeal without declaring the inputs that produced it.

These checks run in the browser, and anyone with the source can bypass them. That is stated on the page rather than hidden. A real deployment moves the same rules to a server and adds payment-provider fraud checks and SMS verification of rescuers before any payout.

THE MODELS

Two classical models, trained offline and deliberately small. Appeal is a logistic regression on seven standardised features: photo composition score, age in months, medical urgency, breed popularity, vaccination status, description length, city tier. Holdout AUC 0.743, with a 5-fold cross-validation mean of 0.753. Expected funds is a ridge regression on the same features, with a holdout mean absolute error of RM30.8 against RM61.1 for predicting the mean, a 50% reduction. Every feature is one a shelter already has when it writes a listing.

REAL-DATA CHECK

The 0.743 above comes from a synthetic label we generated, so it says how well the models recover a process we wrote, not how well they predict real giving. No public PetFinder data carries a donation label, so the honest test available is the feature set against a real outcome that does exist: adoption speed. On 14,993 real PetFinder profiles the same seven features reach a grouped 5-fold AUC of 0.617 for predicting slow adoption, with folds split by RescuerID so one rescuer never sits on both sides. That is against 0.743 on the synthetic holdout. The synthetic number was easy because we wrote the process ourselves. 0.617 is what these features manage on real listings, which is modest discrimination, and it is the number we would defend.

Two findings from that check are stated on the page. Photo count and description length showed no measurable signal (-0.011 and -0.010), so the page no longer claims that a reshoot or a longer write-up raises giving. The urgency flag is constant in that data (Health is coded 1-4 and never 0), so it could not be tested there at all. What the check does not say is anything about donation amounts: no such label exists in that data.

Everything runs in the visitor's browser. The trained weights ship as a 1 KB JSON file, and the page does the standardisation and the two dot products in JavaScript. There is no model server and no API call, so scoring a new pet costs nothing and returns instantly.

WHERE IT FAILS, STATED PLAINLY

The label. PetFinder's starter datasets predict adoption speed, and neither contains donations, which is what this product needs. The donation label here comes from a documented, seeded synthetic generator built on the same feature shapes, with the true coefficients written into the notebook. The validation above therefore measures how well the models recover a known process, not how well they predict real Malaysian giving. Swapping in real transaction history replaces one function in the notebook; the features, the models, the validation, the export and the page all stay as they are. I would rather say that than present synthetic numbers as evidence about the world.

Error is worst where it is most expensive: the highest-scoring profiles, where an unusually large single gift is unpredictable. The page handles that by never showing a point estimate alone. The suggested gift always arrives inside a range and is labelled an estimate. The notebook lists the five worst over-predictions with their profiles and splits error by urgency, rather than hiding them.

No causal claims. A better photo correlates with more giving. PawFund does not claim that re-shooting a photo causes a specific increase, because that needs an experiment, and a shelter running two versions of a listing would settle it.

RUNNING COST

Inference cost is not small, it is zero. The model runs on the visitor's device, so there is no server call, no API bill and no per-visit cost of any kind, and that now includes the free-form scorer. Hosting is a static site on a free tier, so the monthly bill is zero and stays at zero until traffic is large enough to need a paid static host, a few dollars a month, and that upgrade adds no inference cost because the model never leaves the page.

This is a design constraint, not an accident. The user is a shelter with no budget, no engineer and unreliable connectivity. A page that needs an API key, a server and a monthly invoice is a page they will not run.

WHAT I WOULD DO NEXT

Fit on real donation logs from one shelter, which turns the synthetic recovery exercise into a real forecast and would likely change the feature weights substantially. Then a two-week A/B test of the sized ask against a fixed ask, measured in ringgit per visitor, which is the only honest way to know whether the product raises more money rather than merely describing it better.

LINKS

Live demo: https://mrx94783.github.io/pawfund/
Code: https://github.com/mrx94783/pawfund
Model notebook: https://www.kaggle.com/code/youssefkhaledeg/pawfund-model
Demo video: https://www.youtube.com/watch?v=J7HYXAClUsU
