# Kibanda

A small shop that takes M-PESA payments by STK Push, built only from public packages ([`@bytegigs/daraja`](https://www.npmjs.com/package/@bytegigs/daraja) and [`@bytegigs/daraja-mock`](https://www.npmjs.com/package/@bytegigs/daraja-mock)) and the [public docs](https://bytegigs-labs.github.io/daraja-openapi/), the way any developer would. Every place we got stuck is in [FRICTION.md](FRICTION.md).

![CI](https://github.com/ByteGigs-Labs/kibanda/actions/workflows/ci.yml/badge.svg)

## What it does right

- **An order is paid only when Daraja says so.** Callbacks aren't signed, so each one is treated as a hint and confirmed with STK Push Query. A forged "paid" callback changes nothing (there's a test for it).
- **Missing callbacks don't lose money.** Orders that wait too long are checked with STK Push Query; after 10 minutes the customer is told to contact the shop with their SMS code.
- **The price comes from the server.** The browser sends a product id; an `amount` in the request is ignored.
- **The callback URL has a secret in it,** checked in constant time, and junk bodies are ignored without crashing the app.
- **STK Push is never retried automatically,** so nobody gets a second prompt.
- **Orders can only be read by the customer who placed them.** Order ids are short (they go to M-PESA as the account reference) and could be guessed, so reading one needs a random token that only the customer's browser receives. A wrong token looks exactly like a missing order.
- **Checkouts are rate-limited per address,** so the form can't be used to spam prompts at strangers. Behind a reverse proxy, set `TRUST_PROXY=1` so the limit counts customers rather than the proxy.

## Tested in CI without ngrok or sandbox keys

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) starts the [Daraja Mock Server](https://github.com/marketplace/actions/daraja-mock-server) action on localhost. The mock sends real callbacks to the app, and the phone number picks the outcome:

| Test | Phone | Expected |
| --- | --- | --- |
| Customer approves | `0712 345 678` | Paid, with a receipt |
| Customer cancels | `254700000001` | Failed: "cancelled" |
| Wrong PIN | `254700000004` | Failed: "wrong PIN" |
| Callback never arrives | `254700000005` | Paid, recovered by STK Push Query |
| Forged "paid" callback | `254700000001` | Still failed |

```bash
npm ci
npm test   # starts its own mock when DARAJA_BASE_URL isn't set
```

## Run it

```bash
cp .env.example .env   # fill in your Daraja sandbox app's key, secret and passkey
npm start              # http://localhost:3000
```

Daraja must reach `PUBLIC_URL` over HTTPS for callbacks. Without that, orders still settle through STK Push Query, about a minute later.

## Against the real sandbox

**Sandbox smoke test** (Actions tab, run by hand) sends a real KES 1 prompt from Safaricom's sandbox to the phone in the `SANDBOX_TEST_PHONE` secret and confirms it with STK Push Query alone. It needs `DARAJA_CONSUMER_KEY`, `DARAJA_CONSUMER_SECRET` and `DARAJA_PASSKEY` secrets in a `sandbox` environment.

## Limits

Orders live in memory to keep the example short; use your database. Daraja's STK Push Query doesn't return the M-PESA receipt, so an order recovered without a callback has none.

Apache 2.0. M-PESA, Daraja and Safaricom are trademarks of Safaricom PLC; this project is not made or endorsed by Safaricom.
