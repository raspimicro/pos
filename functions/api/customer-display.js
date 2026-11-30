
import { json } from "../_utils/auth.js";

export async function onRequestGet({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  try {
    const url = new URL(request.url);
    const cashier = url.searchParams.get("cashier");

    if (!["cash1", "cash2"].includes(cashier)) {
      return json({ error: "Invalid customer display." }, 400);
    }

    const cartResult = await env.DB.prepare(`
      SELECT cart_json, updated_at
      FROM customer_carts
      WHERE cashier_username = ?
    `).bind(cashier).first();

    let cart = [];

    if (cartResult) {
      try {
        cart = JSON.parse(cartResult.cart_json);
      } catch {
        cart = [];
      }
    }

    const orderResult = await env.DB.prepare(`
      SELECT
        id,
        order_number,
        production_status,
        created_at
      FROM orders
      WHERE status = 'open'
      ORDER BY order_number ASC
    `).all();

    const orders = orderResult.results || [];

    let orderItems = [];

    if (orders.length > 0) {
      const orderIds = orders.map(order => order.id);
      const placeholders = orderIds.map(() => "?").join(",");

      const itemResult = await env.DB.prepare(`
        SELECT order_id, product_name, quantity
        FROM order_items
        WHERE order_id IN (${placeholders})
        ORDER BY id ASC
      `).bind(...orderIds).all();

      orderItems = itemResult.results || [];
    }

    return json({
      cashier,
      cart,
      cartUpdatedAt: cartResult?.updated_at || null,
      orders: orders.map(order => ({
        orderNumber: order.order_number,
        productionStatus: order.production_status,
        createdAt: order.created_at,
        items: orderItems
          .filter(item => item.order_id === order.id)
          .map(item => ({
            name: item.product_name,
            quantity: item.quantity
          }))
      }))
    });

  } catch (error) {
    console.error("Customer display retrieval failed:", error);
    return json({ error: "Could not load customer display." }, 500);
  }
}
