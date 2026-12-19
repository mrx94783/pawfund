# PawFund payment service

A small payment rail for the PawFund page. It creates a bill, sends the visitor to the
provider's hosted payment page, and records the gift against the shelter that owns the
pet, once, only after the provider's signed callback verifies and the amount matches.

Two ways to run it:

* **Test mode on the static page (no service, no keys).** `docs/checkout.html` and
  `docs/pay.js` run the same sequence in the browser against a local simulator of
  toyyibPay's documented sandbox. This is what the live GitHub Pages site does today.
  Labelled test mode; no money moves.
* **Real sandbox (this service + a provider key).** Same client code with
  `PAWPAY_CONFIG.mode = "live"`, pointing at this service, which calls the provider.

## Run the service locally

```bash
cd payments
node server.js                     # simulator provider, http://localhost:8099
node test/run.js                   # 20 checks, no network
node test/browser_test.js          # drives the page in headless Chrome, writes test/shots/
```

With `PAY_PROVIDER=simulator` the service serves the site, creates bills, hosts its own
sandbox payment page at `/sim/pay/<billcode>`, posts the same MD5-signed callback
toyyibPay posts, and keeps a ledger in `payments/data/ledger.jsonl`.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/bills` | `{petId, petName, amountSen, donorName}` -> `{billCode, url, shelter}` |
| GET | `/api/bill/:code` | bill status |
| POST | `/api/callback/toyyibpay` | provider -> us; verifies `MD5(secret+status+order_id+refno+"ok")` |
| POST | `/api/callback/billplz` | provider -> us; verifies the `X-Signature` HMAC |
| GET | `/return/toyyibpay` | payer returns; status is re-queried from the provider, not trusted |
| GET | `/api/ledger` | shelter totals and recent gifts |
| GET | `/api/config` | which provider is configured |

Amounts are integer sen everywhere. The ledger is append-only JSONL keyed by bill code,
so a repeated callback or a reloaded return URL cannot credit a gift twice.

## Connecting a real sandbox

### toyyibPay (recommended)

Why this one: FPX online banking is how most Malaysian donors pay, toyyibPay's sandbox is
free, and a sandbox account needs no bank details or business registration.

1. Register at <https://dev.toyyibpay.com> (sandbox, separate from the live site).
2. Copy **Profile -> User Secret Key**.
3. Create a **Category** (Category -> Create Category) and copy its **Category Code**.
4. `cp config.example.env .env` and fill `PAY_PROVIDER=toyyibpay`,
   `TOYYIBPAY_SECRET_KEY`, `TOYYIBPAY_CATEGORY_CODE`, `PUBLIC_BASE_URL`.
5. Deploy `server.js` to any public Node host (Railway, Render, Fly, a VPS). toyyibPay's
   docs state the callback URL cannot be localhost.
6. In `docs/index.html`, set `window.PAWPAY_CONFIG = {mode:"live", apiBase:"https://your-host", provider:"toyyibpay"}`
   before `pay.js` loads (one line).
7. Pay a bill in the sandbox: toyyibPay's sandbox uses a bank simulator, so you can
   approve an FPX payment without a real bank login.

Sandbox and live are separate hosts and separate keys. A sandbox key sent to
`toyyibpay.com` returns `[KEY-DID-NOT-EXIST]`; the adapter surfaces that message as-is.

### Billplz (alternative)

1. Register at <https://www.billplz-sandbox.com>.
2. Settings -> API keys: copy the **Secret Key** and the **X-Signature key**.
3. Create a **Collection**; copy its `collection_id`.
4. Fill `PAY_PROVIDER=billplz`, `BILLPLZ_SECRET_KEY`, `BILLPLZ_COLLECTION_ID`,
   `BILLPLZ_XSIGNATURE_KEY`.

Billplz requires the donor's email address, so the page has to collect one; the service
rejects a bill without it rather than inventing an address.

### Stripe FPX (not implemented)

Stripe supports FPX in MYR (`payment_method_types[]=fpx`, `currency=myr`), but a Stripe
account needs a business profile and FPX enabled before any test payment works. Two
adapters that are written against documented contracts and exercised in tests are worth
more than three, so this one is left out on purpose. To add it: a `providers/stripe_fpx.js`
with `createBill` (PaymentIntent, `confirm=true`, `payment_method_data[fpx][bank]`) and
`verifyCallback` (Stripe-Signature HMAC over `t.payload`), plus the same two routes.

## What is simulated, precisely

* The **provider page** in test mode is ours, not toyyibPay's. It is a local
  implementation of the documented sandbox flow, clearly labelled, and it posts the same
  signed callback.
* The **callback signature** in test mode is computed in the browser with a constant
  that is not a credential. Anyone can read it. It demonstrates the verification code
  path; it is not a security boundary. With a real key the signature is computed by the
  provider and the secret never leaves the server.
* **No money moves** in test mode, and no bank credentials are ever requested.
* Shelters in the demo are labelled demo shelters. In production each pet maps to a real
  PetFinder.my `RescuerID` in `lib/shelters.js`.
