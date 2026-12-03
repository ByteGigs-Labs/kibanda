// Prices live on the server. The browser sends a product id, never an amount.
export const PRODUCTS = Object.freeze({
  "chai-masala": { name: "Masala chai, 250 g", price: 450 },
  "kahawa-ya-nyeri": { name: "Nyeri AA coffee beans, 500 g", price: 1200 },
  "kikombe": { name: "Enamel mug", price: 650 },
});

export function findProduct(id) {
  return Object.hasOwn(PRODUCTS, id) ? { id, ...PRODUCTS[id] } : null;
}
