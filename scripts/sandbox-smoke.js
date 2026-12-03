// One real STK Push in Safaricom's sandbox, confirmed with STK Push Query only.
// Approve (or cancel) the prompt on the phone in TEST_PHONE within two minutes.
import { Daraja } from "@bytegigs/daraja";

const required = ["DARAJA_CONSUMER_KEY", "DARAJA_CONSUMER_SECRET", "DARAJA_PASSKEY", "TEST_PHONE"];
const missing = required.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Set ${missing.join(", ")}`);
  process.exit(1);
}

const daraja = new Daraja({
  consumerKey: process.env.DARAJA_CONSUMER_KEY,
  consumerSecret: process.env.DARAJA_CONSUMER_SECRET,
  environment: "sandbox",
  baseUrl: process.env.DARAJA_BASE_URL || undefined, // only to try it against the mock
  shortCode: "174379",
  passkey: process.env.DARAJA_PASSKEY,
});

const masked = (phone) => phone.replace(/^(\d{4})\d+(\d{3})$/, "$1*****$2");
const phone = process.env.TEST_PHONE.replace(/\D/g, "").replace(/^0/, "254");
console.log(`Sending a KES 1 prompt to ${masked(phone)}. Approve it on the phone.`);

const push = await daraja.stkPush({
  amount: 1,
  phone,
  // Nobody listens here on purpose: the result comes from STK Push Query.
  callbackUrl: "https://example.com/kibanda/no-callback",
  accountReference: "KB-SMOKE",
  description: "Kibanda smoke",
});
console.log(`Daraja accepted it: ${push.CustomerMessage}`);

const result = await daraja.waitForStkResult({ checkoutRequestId: push.CheckoutRequestID, timeoutMs: 120_000 });
if (result.state === "paid") console.log("Result: paid, confirmed by STK Push Query.");
else if (result.state === "failed") console.log(`Result: not paid. ${result.meaning} (code ${result.resultCode}).`);
else console.log("Result: still pending after two minutes.");
console.log(`::notice::Sandbox STK Push ${result.state}`);
