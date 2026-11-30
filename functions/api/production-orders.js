
import { getSessionUser, json } from "../_utils/auth.js";

// GET all active orders for the production display.
export async function onRequestGet({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const user = await getSessionUser(env.DB, request);

  if (!user || user.role !== "production") {
    return json({ error: "Production access required." }, 403);
  }

  try {
    const result = await env.DB.prepare(`
      SELECT
        o.id,
        o.order_number,
        o.production_status,
        o.total_cents,
        o.created_at AS created_at
      FROM orders o
      WHERE o.status = 'open'
      ORDER BY o.order_number ASC
    `).all();

    const orders = result.results || [];

    if (orders.length === 0) {
      return json({ orders: [] });
    }

    const orderIds = orders.map(order => order.id);
    const placeholders = orderIds.map(() => "?").join(",");

    const itemResult = await env.DB.prepare(`
      SELECT
        order_id,
        product_name,
        quantity
      FROM order_items
      WHERE order_id IN (${placeholders})
      ORDER BY id ASC
    `).bind(...orderIds).all();

    const items = itemResult.results || [];

    return json({
      orders: orders.map(order => ({
        id: order.id,
        orderNumber: order.order_number,
        productionStatus: order.production_status,
        totalCents: order.total_cents,
        createdAt: order.created_at,
        items: items
          .filter(item => item.order_id === order.id)
          .map(item => ({
            name: item.product_name,
            quantity: item.quantity
          }))
      }))
    });

  } catch (error) {
    console.error("Production order retrieval failed:", error);
    return json({ error: "Could not load production orders." }, 500);
  }
}
