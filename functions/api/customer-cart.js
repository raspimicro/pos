
import { getSessionUser, json } from "../_utils/auth.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const user = await getSessionUser(env.DB, request);

  if (
    !user ||
    user.role !== "cashier" ||
    !["cash1", "cash2"].includes(user.username)
  ) {
    return json({ error: "Cashier access required." }, 403);
  }

  try {
    let body;

    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON request." }, 400);
    }

    if (!Array.isArray(body.items) || body.items.length > 50) {
      return json({ error: "Invalid cart." }, 400);
    }

    const quantities = new Map();

    for (const item of body.items) {
      const productId = Number(item.productId);
      const quantity = Number(item.quantity);

      if (
        !Number.isSafeInteger(productId) ||
        productId <= 0 ||
        !Number.isSafeInteger(quantity) ||
        quantity <= 0 ||
        quantity > 99
      ) {
        return json({ error: "Invalid cart item." }, 400);
      }

      quantities.set(
        productId,
        (quantities.get(productId) || 0) + quantity
      );
    }

    const productIds = [...quantities.keys()];
    let displayItems = [];

    if (productIds.length > 0) {
      const placeholders = productIds.map(() => "?").join(",");

      const result = await env.DB.prepare(`
        SELECT id, name, price_cents
        FROM products
        WHERE is_active = 1
          AND id IN (${placeholders})
      `).bind(...productIds).all();

      const products = result.results || [];

      if (products.length !== productIds.length) {
        return json({ error: "One or more products are unavailable." }, 400);
      }

      displayItems = products.map(product => ({
        productId: product.id,
        name: product.name,
        quantity: quantities.get(product.id),
        unitPriceCents: product.price_cents,
        lineTotalCents: product.price_cents * quantities.get(product.id)
      }));
    }

    const cartJson = JSON.stringify(displayItems);

    await env.DB.prepare(`
      INSERT INTO customer_carts (
        cashier_username,
        cart_json,
        updated_at
      )
      VALUES (?, ?, unixepoch())
      ON CONFLICT(cashier_username) DO UPDATE SET
        cart_json = excluded.cart_json,
        updated_at = unixepoch()
    `).bind(user.username, cartJson).run();

    return json({ success: true });

  } catch (error) {
    console.error("Customer cart update failed:", error);
    return json({ error: "Could not update customer display." }, 500);
  }
}
