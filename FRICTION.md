# Friction log

We built Kibanda as an outside developer would: packages from the public npm registry, only the public docs, no peeking at the SDK's source except its published type definitions. Everything that slowed us down is here, with what we did about it.

| # | What happened | How bad | Fixed in |
| --- | --- | --- | --- |
| 1 | The npm page for `@bytegigs/daraja` said only "See the main README". Someone arriving from npmjs.com got no example. | Annoying | [daraja-openapi#22](https://github.com/ByteGigs-Labs/daraja-openapi/pull/22): full quick start on the npm page |
| 2 | The documented callback handler crashed Node. The docs said `parseStkCallback` returns `null` for a body that isn't a callback, but in 0.2.0 it threw. Inside an Express handler that has already answered, a throw is an unhandled rejection, and Node 20 exits. One junk POST to the callback URL would take the shop down. | Serious | [daraja-openapi#22](https://github.com/ByteGigs-Labs/daraja-openapi/pull/22): returns `null` in 0.3.0, matching Python, PHP and Kotlin. Released 3 December 2026; Kibanda now uses the `null` check |
| 3 | The same example called `stkQuery` without a guard. It can throw on a 429 or a "still processing" answer, with the same crash. | Serious | Same PR: examples guard it |
| 4 | `npx @bytegigs/daraja-mock --help` printed a stack trace. We had to read the source to find the options. | Annoying | Same PR: `--help` lists options and test numbers |
| 5 | STK Push Query doesn't return the M-PESA receipt, so an order recovered without a callback has none. This is how Daraja works, not a bug, but nothing told us. | Surprise | To add to the docs' callbacks guide |
| 6 | The phone validation error repeats the number the customer typed. Fine to show them, but easy to end up in logs. | Minor | Kibanda shows its own message; to consider masking in the SDK |
| 7 | On the real sandbox (4 December 2026), STK Push Query answered `ResultCode` 4999, "still under processing", for a KES 1 payment that then went through: the confirmation SMS arrived. The SDK took every non-zero code as final, so the smoke test said "not paid". A shop would have refused a paying customer. The mock had no way to show this. | Serious | [daraja-openapi#25](https://github.com/ByteGigs-Labs/daraja-openapi/pull/25) (all five SDKs) and Lango; the mock's new `254700000006` reproduces it |

What worked first time: installing, the STK Push with a phone written as `0712 345 678`, the mock's test numbers, `waitForStkResult`, and running the same tests against a mock started separately, the way the GitHub Action runs it.
