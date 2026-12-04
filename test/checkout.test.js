// End to end: the real app, the real SDK from npm, and a Daraja mock that sends real
// callbacks. In CI the mock comes from the "Daraja Mock Server" GitHub Action
// (DARAJA_BASE_URL is set); locally the test starts one itself.
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { after, before, test } from "node:test";
import { Daraja } from "@bytegigs/daraja";
import { createMock } from "@bytegigs/daraja-mock";
import { createApp } from "../src/app.js";
import { createOrderStore } from "../src/orders.js";
import { reconcileOnce } from "../src/reconcile.js";

const SANDBOX_PASSKEY = "bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919"; // public test value
const TOKEN = "test-callback-token-0123456789";

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

let mock, server, base, daraja, orders;

before(async () => {
  let mockUrl = process.env.DARAJA_BASE_URL;
  if (!mockUrl) {
    mock = createMock({ callbackDelayMs: 300, allowHttpCallbacks: "localhost" });
    mockUrl = await mock.listen(0);
  }
  daraja = new Daraja({
    consumerKey: "mock-consumer-key",
    consumerSecret: "mock-consumer-secret",
    baseUrl: mockUrl,
    shortCode: "174379",
    passkey: SANDBOX_PASSKEY,
  });
  orders = createOrderStore();
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const { app } = createApp({ daraja, orders, publicUrl: base, callbackToken: TOKEN, limiter: (_q, _s, next) => next() });
  await new Promise((resolve) => {
    server = app.listen(port, "127.0.0.1", resolve);
  });
});

after(async () => {
  server?.close();
  await mock?.close();
});

const api = async (path, init = {}) => {
  const response = await fetch(base + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
};
const tokens = new Map(); // orderId -> the token the customer's browser would hold
const checkout = async (phone, productId = "chai-masala") => {
  const response = await api("/api/checkout", { method: "POST", body: JSON.stringify({ productId, phone }) });
  if (response.body?.orderId) tokens.set(response.body.orderId, response.body.orderToken);
  return response;
};
const readOrder = (orderId, token = tokens.get(orderId)) =>
  api(`/api/orders/${orderId}`, { headers: token === null ? {} : { "X-Order-Token": token } });

async function settled(orderId, { reconcile = false, timeoutMs = 20_000 } = {}) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (reconcile) await reconcileOnce({ daraja, orders, firstCheckMs: 0, everyMs: 0 });
    const { body } = await readOrder(orderId);
    if (body.status !== "awaiting_payment") return body;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`order ${orderId} never settled`);
}

test("a customer who approves the prompt gets a paid order with a receipt", async () => {
  const { status, body } = await checkout("0712 345 678");
  assert.equal(status, 201);
  assert.equal(body.amount, 450, "the price comes from the server's catalog");
  const order = await settled(body.orderId);
  assert.equal(order.status, "paid");
  assert.match(order.receipt, /^[A-Z0-9]{10}$/);
  assert.equal(orders.get(body.orderId).resolvedVia, "callback");
});

test("a customer who cancels gets a failed order with a reason to show them", async () => {
  const { body } = await checkout("254700000001");
  const order = await settled(body.orderId);
  assert.equal(order.status, "failed");
  assert.match(order.meaning, /cancel/i);
});

test("a wrong PIN fails the order", async () => {
  const { body } = await checkout("254700000004");
  const order = await settled(body.orderId);
  assert.equal(order.status, "failed");
  assert.match(order.meaning, /PIN/i);
});

test("a payment whose callback never arrives is recovered by asking Daraja", async () => {
  const { body } = await checkout("254700000005");
  await new Promise((r) => setTimeout(r, 2500)); // longer than the mock's answer delay, in CI too
  assert.equal(orders.get(body.orderId).callbackReceived, false);
  const order = await settled(body.orderId, { reconcile: true });
  assert.equal(order.status, "paid");
  assert.equal(orders.get(body.orderId).resolvedVia, "reconciliation");
});

test("a forged 'paid' callback does not mark an order paid", async () => {
  const { body } = await checkout("254700000001"); // this customer will cancel
  const order = orders.get(body.orderId);
  const forged = {
    Body: {
      stkCallback: {
        MerchantRequestID: "x",
        CheckoutRequestID: order.checkoutRequestId,
        ResultCode: 0,
        ResultDesc: "The service request is processed successfully.",
        CallbackMetadata: { Item: [{ Name: "Amount", Value: 450 }, { Name: "MpesaReceiptNumber", Value: "FAKE000000" }] },
      },
    },
  };
  const response = await api(`/daraja/callback/${TOKEN}`, { method: "POST", body: JSON.stringify(forged) });
  assert.equal(response.status, 200);
  const final = await settled(body.orderId);
  assert.equal(final.status, "failed");
  assert.notEqual(final.receipt, "FAKE000000");
});

test("callbacks to the wrong token are refused and junk bodies don't crash the app", async () => {
  const wrong = await api("/daraja/callback/not-the-token", { method: "POST", body: "{}" });
  assert.equal(wrong.status, 404);
  const junk = await api(`/daraja/callback/${TOKEN}`, { method: "POST", body: JSON.stringify({ hello: "world" }) });
  assert.equal(junk.status, 200);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await api("/api/products")).status, 200, "the app is still up");
});

test("bad input gets a plain message and no prompt is sent", async () => {
  assert.equal((await checkout("12345")).status, 400);
  assert.equal((await checkout("0712345678", "free-laptop")).status, 400);
  const priced = await api("/api/checkout", {
    method: "POST",
    body: JSON.stringify({ productId: "kikombe", phone: "0712345678", amount: 1 }),
  });
  assert.equal(priced.body.amount, 650, "an amount sent by the browser is ignored");
});

test("an order can only be read with the token its checkout returned", async () => {
  const { body } = await checkout("0712 345 678");
  assert.match(body.orderToken, /^[A-Za-z0-9_-]{24}$/);
  await settled(body.orderId);

  const missing = await readOrder(body.orderId, null);
  const wrong = await readOrder(body.orderId, "x".repeat(24));
  const unknown = await readOrder("KB-00000000", body.orderToken);
  assert.equal(missing.status, 404);
  assert.equal(wrong.status, 404);
  assert.equal(unknown.status, 404);
  assert.deepEqual(wrong.body, unknown.body, "a wrong token looks exactly like a missing order");

  const right = await readOrder(body.orderId);
  assert.equal(right.status, 200);
  assert.equal(right.body.status, "paid");
});

test("another customer's token doesn't open my order", async () => {
  const mine = (await checkout("0712 345 678")).body;
  const theirs = (await checkout("0712 345 679")).body;
  assert.equal((await readOrder(mine.orderId, theirs.orderToken)).status, 404);
});
