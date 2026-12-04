const form = document.getElementById("checkout");
const error = document.getElementById("error");
const status = document.getElementById("status");
const title = document.getElementById("status-title");
const text = document.getElementById("status-text");
const again = document.getElementById("again");
const ksh = (n) => `KES ${n.toLocaleString("en-KE")}`;

const products = await (await fetch("/api/products")).json();
document.getElementById("products").replaceChildren(
  ...products.map((p, i) => {
    const label = document.createElement("label");
    label.className = "product";
    const input = Object.assign(document.createElement("input"), { type: "radio", name: "productId", value: p.id, checked: i === 0 });
    const name = Object.assign(document.createElement("span"), { textContent: p.name });
    const price = Object.assign(document.createElement("strong"), { textContent: ksh(p.price) });
    label.append(input, name, price);
    return label;
  }),
);

const show = (heading, body, done) => {
  title.textContent = heading;
  text.textContent = body;
  again.hidden = !done;
};

async function follow(orderId, orderToken) {
  for (let i = 0; i < 200; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const order = await (await fetch(`/api/orders/${encodeURIComponent(orderId)}`, { headers: { "X-Order-Token": orderToken } })).json();
    if (order.status === "paid") return show("Paid. Thank you!", `${order.product}, ${ksh(order.amount)}${order.receipt ? `. M-PESA receipt ${order.receipt}` : ""}.`, true);
    if (order.status === "failed") return show("Payment didn't go through", order.meaning ?? "Try again.", true);
    if (order.status === "unknown") return show("We couldn't confirm your payment", order.meaning, true);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.hidden = true;
  const body = Object.fromEntries(new FormData(form));
  const response = await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) {
    error.textContent = data.error;
    error.hidden = false;
    return;
  }
  form.hidden = true;
  status.hidden = false;
  show("Check your phone", `Enter your M-PESA PIN to pay ${ksh(data.amount)}. Order ${data.orderId}.`, false);
  follow(data.orderId, data.orderToken);
});

again.addEventListener("click", () => {
  status.hidden = true;
  form.hidden = false;
});
