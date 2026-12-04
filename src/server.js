import { Daraja } from "@bytegigs/daraja";
import { createApp } from "./app.js";
import { createOrderStore } from "./orders.js";
import { reconcileOnce } from "./reconcile.js";

const env = (name, fallback) => {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === "") {
    console.error(`Set ${name} (see .env.example)`);
    process.exit(1);
  }
  return value;
};

const daraja = new Daraja({
  consumerKey: env("DARAJA_CONSUMER_KEY"),
  consumerSecret: env("DARAJA_CONSUMER_SECRET"),
  environment: env("DARAJA_ENVIRONMENT", "sandbox"),
  baseUrl: process.env.DARAJA_BASE_URL || undefined, // the mock, in tests and CI
  shortCode: env("DARAJA_SHORTCODE", "174379"),
  passkey: env("DARAJA_PASSKEY"),
});
const orders = createOrderStore();
const log = (line) => console.log(`[kibanda] ${line}`);
const { app, callbackUrl } = createApp({
  daraja,
  orders,
  publicUrl: env("PUBLIC_URL"),
  callbackToken: env("CALLBACK_TOKEN"),
  trustProxy: process.env.TRUST_PROXY === "1",
  log,
});

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => {
  log(`listening on http://localhost:${port}`);
  log(`Daraja callbacks go to ${callbackUrl.replace(/callback\/.+$/, "callback/<token>")}`);
});

setInterval(() => reconcileOnce({ daraja, orders, log }).catch((e) => log(`reconcile: ${e.message}`)), 5_000).unref();
