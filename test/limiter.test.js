// The checkout limit must count customers, not the proxy in front of the app.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { createOrderStore } from "../src/orders.js";

const stub = { stkPush: async () => ({ CheckoutRequestID: `ws_CO_${Math.random()}` }) };

async function start(trustProxy) {
  const { app } = createApp({ daraja: stub, orders: createOrderStore(), publicUrl: "https://shop.example", callbackToken: "t".repeat(24), trustProxy });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

const buy = (base, forwardedFor) =>
  fetch(`${base}/api/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": forwardedFor },
    body: JSON.stringify({ productId: "kikombe", phone: "0712345678" }),
  }).then((r) => r.status);

test("behind a proxy, each customer gets their own checkout limit", async () => {
  const { server, base } = await start(true);
  for (let i = 0; i < 5; i++) assert.equal(await buy(base, "197.248.1.1"), 201);
  assert.equal(await buy(base, "197.248.1.1"), 429);
  assert.equal(await buy(base, "197.248.2.2"), 201, "a different customer isn't blocked");
  server.close();
});

test("without TRUST_PROXY, a forged X-Forwarded-For doesn't dodge the limit", async () => {
  const { server, base } = await start(false);
  for (let i = 0; i < 5; i++) assert.equal(await buy(base, `10.0.0.${i}`), 201);
  assert.equal(await buy(base, "10.0.0.99"), 429);
  server.close();
});
