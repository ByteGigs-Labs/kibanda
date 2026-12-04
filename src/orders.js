import { randomBytes } from "node:crypto";

// In memory to keep the example small. A real shop keeps orders in its database;
// the state rules below stay the same.
export function createOrderStore() {
  const orders = new Map();
  const byCheckout = new Map();

  return {
    create({ product, phone }) {
      // 12 characters at most: Daraja's limit for AccountReference.
      const id = `KB-${randomBytes(4).toString("hex").toUpperCase()}`;
      const order = {
        id,
        // The id is short (it goes to M-PESA as the account reference) and can be guessed.
        // Reading an order needs this token, which only the customer's browser receives.
        accessToken: randomBytes(18).toString("base64url"),
        productId: product.id,
        productName: product.name,
        amount: product.price,
        phone,
        status: "awaiting_payment", // -> paid | failed | unknown
        checkoutRequestId: null,
        receipt: null,
        meaning: null,
        callbackReceived: false,
        resolvedVia: null, // callback | reconciliation
        createdAt: Date.now(),
        lastCheckedAt: 0,
      };
      orders.set(id, order);
      return order;
    },
    get: (id) => orders.get(id) ?? null,
    byCheckoutRequestId: (checkoutRequestId) => orders.get(byCheckout.get(checkoutRequestId)) ?? null,
    attachCheckout(order, checkoutRequestId) {
      order.checkoutRequestId = checkoutRequestId;
      byCheckout.set(checkoutRequestId, order.id);
    },
    awaiting: () => [...orders.values()].filter((o) => o.status === "awaiting_payment" && o.checkoutRequestId),
    /** Final states are final: a second callback or query never changes a paid or failed order. */
    settle(order, outcome) {
      if (order.status !== "awaiting_payment") return false;
      Object.assign(order, outcome);
      return true;
    },
  };
}
