
import { getSessionUser, json } from "../_utils/auth.js";

// Update the production status of an order.
export async function onRequestPatch({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const user = await getSessionUser(env.DB, request);

  if (!user || user.role !== "production") {
    return json({ error: "Production access required." }, 403);
  }

  try {
    let body;

    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON request." }, 400);
    }

    const orderId = Number(body.orderId);
    const productionStatus = body.productionStatus;

    if (!Number.isSafeInteger(orderId) || orderId <= 0) {
      return json({ error: "Invalid order ID." }, 400);
    }

    if (!["in_progress", "ready"].includes(productionStatus)) {
      return json({ error: "Invalid production status." }, 400);
    }

    const result = await env.DB.prepare(`
      UPDATE orders
      SET
        production_status = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
        AND status = 'open'
        AND production_status IN ('pending', 'in_progress')
    `).bind(productionStatus, orderId).run();

    if (result.meta.changes === 0) {
      return json({
        error: "Order not found or cannot be updated."
      }, 404);
    }

    return json({
      success: true,
      orderId,
      productionStatus
    });

  } catch (error) {
    console.error("Production status update failed:", error);

    return json({
      error: "Could not update production status."
    }, 500);
  }
}
