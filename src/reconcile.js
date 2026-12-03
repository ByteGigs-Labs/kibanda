import { confirmWithDaraja } from "./confirm.js";

/**
 * Some callbacks never arrive. Every few seconds, ask Daraja about orders that have
 * waited long enough; give up after `giveUpMs` and tell the customer to check their SMS.
 */
export async function reconcileOnce({ daraja, orders, firstCheckMs = 45_000, everyMs = 15_000, giveUpMs = 10 * 60_000, now = Date.now(), log }) {
  for (const order of orders.awaiting()) {
    const age = now - order.createdAt;
    if (age >= giveUpMs) {
      orders.settle(order, {
        status: "unknown",
        meaning: "We couldn't confirm this payment. If M-PESA sent you a confirmation SMS, contact us with the code.",
      });
      continue;
    }
    if (age < firstCheckMs || now - order.lastCheckedAt < everyMs) continue;
    await confirmWithDaraja({ daraja, orders, order, via: "reconciliation", log });
  }
}
