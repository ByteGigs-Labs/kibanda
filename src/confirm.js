import { DarajaError } from "@bytegigs/daraja";

/**
 * Asks Daraja what happened to an order's STK Push and settles the order if Daraja
 * has a final answer. A callback alone never marks an order paid: callbacks are
 * not signed, so anyone who finds the URL could POST a fake one.
 */
export async function confirmWithDaraja({ daraja, orders, order, via, receipt = null, log = () => {} }) {
  order.lastCheckedAt = Date.now();
  let status;
  try {
    status = await daraja.stkQuery({ checkoutRequestId: order.checkoutRequestId });
  } catch (error) {
    if (error instanceof DarajaError && (error.isRateLimited || error.isPending)) return order.status;
    log(`stkQuery failed for ${order.id}: ${error.message}`);
    return order.status;
  }
  if (status.state === "paid") {
    orders.settle(order, { status: "paid", receipt, resolvedVia: via, meaning: "Paid" });
  } else if (status.state === "failed") {
    orders.settle(order, { status: "failed", resolvedVia: via, meaning: status.meaning });
  }
  return order.status;
}
