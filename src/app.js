import { timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { DarajaError, DarajaValidationError, normalizePhone, parseStkCallback } from "@bytegigs/daraja";
import express from "express";
import { findProduct, PRODUCTS } from "./catalog.js";
import { confirmWithDaraja } from "./confirm.js";

const PUBLIC_DIR = fileURLToPath(new URL("../public/", import.meta.url));

const sameSecret = (given, expected) => {
  const a = Buffer.from(String(given));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** A small per-address limit on checkouts, so nobody can spam STK prompts at strangers. */
function checkoutLimiter({ limit = 5, windowMs = 10 * 60_000 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const recent = (hits.get(req.ip) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) {
      return res.status(429).json({ error: "Too many checkouts from this connection. Try again in a few minutes." });
    }
    recent.push(now);
    hits.set(req.ip, recent);
    next();
  };
}

export function createApp({ daraja, orders, publicUrl, callbackToken, log = () => {}, limiter = checkoutLimiter() }) {
  if (!callbackToken || callbackToken.length < 24) throw new Error("CALLBACK_TOKEN must be at least 24 characters");
  const callbackUrl = `${publicUrl.replace(/\/$/, "")}/daraja/callback/${callbackToken}`;
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set({
      "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    next();
  });
  app.use(express.json({ limit: "16kb" }));
  app.use(express.static(PUBLIC_DIR));

  app.get("/api/products", (_req, res) => {
    res.json(Object.entries(PRODUCTS).map(([id, p]) => ({ id, name: p.name, price: p.price })));
  });

  app.post("/api/checkout", limiter, async (req, res) => {
    const product = findProduct(req.body?.productId);
    if (!product) return res.status(400).json({ error: "Choose a product." });
    let phone;
    try {
      phone = normalizePhone(String(req.body?.phone ?? ""));
    } catch {
      return res.status(400).json({ error: "Enter a Safaricom number like 0712 345 678." });
    }

    const order = orders.create({ product, phone });
    try {
      const push = await daraja.stkPush({
        amount: product.price,
        phone,
        callbackUrl,
        accountReference: order.id,
        description: "Kibanda order",
      });
      orders.attachCheckout(order, push.CheckoutRequestID);
    } catch (error) {
      // Never retried automatically: a retry could put a second prompt on the customer's phone.
      orders.settle(order, { status: "failed", meaning: "The payment prompt couldn't be sent." });
      if (error instanceof DarajaError && error.isRateLimited) {
        return res.status(503).json({ error: "M-PESA is busy right now. Try again in a minute." });
      }
      if (error instanceof DarajaValidationError) return res.status(400).json({ error: error.message });
      log(`stkPush failed for ${order.id}: ${error.message}`);
      return res.status(502).json({ error: "We couldn't reach M-PESA. Try again in a minute." });
    }
    res.status(201).json({ orderId: order.id, amount: order.amount });
  });

  app.get("/api/orders/:id", (req, res) => {
    const order = orders.get(req.params.id);
    if (!order) return res.status(404).json({ error: "No such order." });
    res.json({
      id: order.id,
      product: order.productName,
      amount: order.amount,
      status: order.status,
      meaning: order.meaning,
      receipt: order.receipt,
    });
  });

  // The token in the path keeps strangers from finding this URL; the STK Push Query
  // below is what actually decides whether an order is paid.
  app.post("/daraja/callback/:token", async (req, res) => {
    if (!sameSecret(req.params.token, callbackToken)) return res.sendStatus(404);
    res.json({ ResultCode: 0, ResultDesc: "Accepted" }); // answer Daraja first, then do the work

    let result;
    try {
      result = parseStkCallback(req.body);
    } catch {
      log("ignored a callback that isn't an STK Push result");
      return;
    }
    const order = orders.byCheckoutRequestId(result.checkoutRequestId);
    if (!order) return log(`callback for an unknown checkout ${result.checkoutRequestId}`);
    order.callbackReceived = true;
    await confirmWithDaraja({ daraja, orders, order, via: "callback", receipt: result.paid ? result.receipt : null, log });
  });

  app.use((error, _req, res, _next) => {
    if (error?.type === "entity.parse.failed") return res.status(400).json({ error: "Send JSON." });
    if (error?.type === "entity.too.large") return res.status(413).json({ error: "Request too large." });
    log(`unexpected error: ${error?.message}`);
    res.status(500).json({ error: "Something went wrong on our side." });
  });

  return { app, callbackUrl };
}
