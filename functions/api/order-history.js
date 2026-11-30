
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
    const result = await env.DB.prepare(`
      SELECT
        orders.id,
        orders.order_number,
        orders.status,
        orders.production_status,
        orders.subtotal_cents,
        orders.total_cents,
        orders.notes,
        orders.created_at,
        orders.completed_at,
        orders.cancelled_at,
        orders.cancellation_reason,
        order_items.product_name,
        order_items.unit_price_cents,
        order_items.quantity,
        order_items.line_total_cents
      FROM orders
      LEFT JOIN order_items
        ON order_items.order_id = orders.id
      ORDER BY orders.created_at DESC, orders.id DESC
      LIMIT 200
    `).all();

    const orders = new Map();

    for (const row of result.results) {
      if (!orders.has(row.id)) {
        orders.set(row.id, {
          id: row.id,
          orderNumber: row.order_number,
          status: row.status,
          productionStatus: row.production_status,
          subtotalCents: row.subtotal_cents,
          totalCents: row.total_cents,
          notes: row.notes,
          createdAt: row.created_at,
          completedAt: row.completed_at,
          cancelledAt: row.cancelled_at,
          cancellationReason: row.cancellation_reason,
          items: []
        });
      }

      if (row.product_name !== null) {
        orders.get(row.id).items.push({
          productName: row.product_name,
          unitPriceCents: row.unit_price_cents,
          quantity: row.quantity,
          lineTotalCents: row.line_total_cents
        });
      }
    }

    return json({
      orders: Array.from(orders.values())
    });
  } catch (error) {
    console.error("Order history error:", error);
    return json({ error: "Could not load order history." }, 500);
  }
}
