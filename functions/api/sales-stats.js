
import { getSessionUser, json } from "../_utils/auth.js";

export async function onRequestGet({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const user = await getSessionUser(env.DB, request);

  if (!user) {
    return json({ error: "Authentication required." }, 401);
  }

  if (user.role !== "admin") {
    return json({ error: "Administrator access required." }, 403);
  }

  try {
    const totals = await env.DB.prepare(`
      SELECT
        COUNT(*) AS order_count,
        COALESCE(SUM(total_cents), 0) AS revenue_cents
      FROM orders
      WHERE status = 'completed'
    `).first();

    const products = await env.DB.prepare(`
      SELECT
        product_name,
        SUM(quantity) AS quantity_sold,
        SUM(line_total_cents) AS revenue_cents
      FROM order_items
      INNER JOIN orders ON orders.id = order_items.order_id
      WHERE orders.status = 'completed'
      GROUP BY product_name
      ORDER BY revenue_cents DESC
    `).all();

    return json({
      totals: {
        orderCount: totals.order_count,
        revenueCents: totals.revenue_cents
      },
      products: products.results
    });
  } catch (error) {
    console.error("Sales statistics error:", error);
    return json({ error: "Could not load sales statistics." }, 500);
  }
}
