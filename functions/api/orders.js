
import { getSessionUser, json } from "../_utils/auth.js";


// --------------------------------------------------
// CREATE ORDER
// --------------------------------------------------

export async function onRequestPost({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const user = await getSessionUser(env.DB, request);

  if (!user) {
    return json({ error: "Authentication required." }, 401);
  }

  try {
    let body;

    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON request." }, 400);
    }

    if (!Array.isArray(body.items) || body.items.length === 0) {
      return json({ error: "The order must contain at least one item." }, 400);
    }

    if (body.items.length > 50) {
      return json({ error: "Too many different products." }, 400);
    }

    // Validate and consolidate items.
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
        return json({ error: "Invalid product or quantity." }, 400);
      }

      const newQuantity = (quantities.get(productId) || 0) + quantity;

      if (newQuantity > 99) {
        return json({ error: "Maximum quantity per product is 99." }, 400);
      }

      quantities.set(productId, newQuantity);
    }

    // Load authoritative product prices from the database.
    const productIds = [...quantities.keys()];
    const placeholders = productIds.map(() => "?").join(",");

    const productResult = await env.DB.prepare(`
      SELECT id, name, price_cents
      FROM products
      WHERE is_active = 1
        AND id IN (${placeholders})
    `).bind(...productIds).all();

    const databaseProducts = productResult.results || [];

    if (databaseProducts.length !== productIds.length) {
      return json({
        error: "One or more products are unavailable."
      }, 400);
    }

    const orderItems = databaseProducts.map(product => {
      const quantity = quantities.get(product.id);

      return {
        productId: product.id,
        name: product.name,
        unitPriceCents: product.price_cents,
        quantity,
        lineTotalCents: product.price_cents * quantity
      };
    });

    const totalCents = orderItems.reduce(
      (sum, item) => sum + item.lineTotalCents,
      0
    );

    if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
      return json({ error: "Invalid order total." }, 400);
    }

    // Increment the shared queue number and create the order.
    // D1 batch executes these statements atomically.
    const statements = [
      env.DB.prepare(`
        UPDATE queue_counter
        SET last_number = last_number + 1
        WHERE id = 1
      `),

      env.DB.prepare(`
        INSERT INTO orders (
          order_number,
          status,
          production_status,
          created_by,
          subtotal_cents,
          total_cents
        )
        SELECT
          last_number,
          'open',
          'pending',
          ?,
          ?,
          ?
        FROM queue_counter
        WHERE id = 1
      `).bind(user.id, totalCents, totalCents)
    ];

    for (const item of orderItems) {
      statements.push(
        env.DB.prepare(`
          INSERT INTO order_items (
            order_id,
            product_id,
            product_name,
            unit_price_cents,
            quantity,
            line_total_cents
          )
          SELECT
            id,
            ?,
            ?,
            ?,
            ?,
            ?
          FROM orders
          WHERE order_number = (
            SELECT last_number
            FROM queue_counter
            WHERE id = 1
          )
        `).bind(
          item.productId,
          item.name,
          item.unitPriceCents,
          item.quantity,
          item.lineTotalCents
        )
      );
    }

    statements.push(
      env.DB.prepare(`
        SELECT
          id,
          order_number,
          status,
          production_status,
          subtotal_cents,
          total_cents
        FROM orders
        WHERE order_number = (
          SELECT last_number
          FROM queue_counter
          WHERE id = 1
        )
      `)
    );

    const results = await env.DB.batch(statements);

    const createdOrder = results[results.length - 1].results?.[0];

    if (!createdOrder) {
      throw new Error("Order creation failed.");
    }

    return json({
      success: true,
      order: {
        id: createdOrder.id,
        orderNumber: createdOrder.order_number,
        status: createdOrder.status,
        productionStatus: createdOrder.production_status,
        subtotalCents: createdOrder.subtotal_cents,
        totalCents: createdOrder.total_cents,
        items: orderItems.map(item => ({
          name: item.name,
          quantity: item.quantity,
          unitPriceCents: item.unitPriceCents,
          lineTotalCents: item.lineTotalCents
        }))
      }
    }, 201);

  } catch (error) {
    console.error("Order creation failed:", error);

    return json({
      error: "Could not create order."
    }, 500);
  }
}


// --------------------------------------------------
// GET ORDER HISTORY
// --------------------------------------------------

export async function onRequestGet({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const user = await getSessionUser(env.DB, request);

  if (!user) {
    return json({ error: "Authentication required." }, 401);
  }

  try {
    let orderQuery;
    let orderStatement;

    if (user.role === "admin") {
      orderQuery = `
        SELECT
          o.id,
          o.order_number,
          o.status,
          o.production_status,
          o.subtotal_cents,
          o.total_cents,
          o.created_by,
          u.display_name AS cashier_name,
          CAST(strftime('%s', o.created_at) AS INTEGER) AS created_at
        FROM orders o
        LEFT JOIN users u ON u.id = o.created_by
        ORDER BY o.order_number DESC
        LIMIT 50
      `;

      orderStatement = env.DB.prepare(orderQuery);

    } else {
      orderQuery = `
        SELECT
          o.id,
          o.order_number,
          o.status,
          o.production_status,
          o.subtotal_cents,
          o.total_cents,
          o.created_by,
          u.display_name AS cashier_name,
          CAST(strftime('%s', o.created_at) AS INTEGER) AS created_at
        FROM orders o
        LEFT JOIN users u ON u.id = o.created_by
        WHERE o.created_by = ?
        ORDER BY o.order_number DESC
        LIMIT 50
      `;

      orderStatement = env.DB.prepare(orderQuery).bind(user.id);
    }

    const orderResult = await orderStatement.all();
    const orders = orderResult.results || [];

    if (orders.length === 0) {
      return json({ orders: [] });
    }

    const orderIds = orders.map(order => order.id);
    const placeholders = orderIds.map(() => "?").join(",");

    const itemResult = await env.DB.prepare(`
      SELECT
        order_id,
        product_name,
        quantity,
        unit_price_cents,
        line_total_cents
      FROM order_items
      WHERE order_id IN (${placeholders})
      ORDER BY id ASC
    `).bind(...orderIds).all();

    const items = itemResult.results || [];

    const formattedOrders = orders.map(order => ({
      id: order.id,
      orderNumber: order.order_number,
      status: order.status,
      productionStatus: order.production_status,
      subtotalCents: order.subtotal_cents,
      totalCents: order.total_cents,
      createdAt: order.created_at,
      cashierName: order.cashier_name,
      items: items
        .filter(item => item.order_id === order.id)
        .map(item => ({
          name: item.product_name,
          quantity: item.quantity,
          unitPriceCents: item.unit_price_cents,
          lineTotalCents: item.line_total_cents
        }))
    }));

    return json({ orders: formattedOrders });

  } catch (error) {
    console.error("Order retrieval failed:", error);

    return json({
      error: "Could not load orders."
    }, 500);
  }
}


// --------------------------------------------------
// CANCEL ORDER
// --------------------------------------------------

export async function onRequestPatch({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const user = await getSessionUser(env.DB, request);

  if (!user) {
    return json({ error: "Authentication required." }, 401);
  }

  try {
    let body;

    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid JSON request." }, 400);
    }

    const orderId = Number(body.orderId);

    if (!Number.isSafeInteger(orderId) || orderId <= 0) {
      return json({ error: "Invalid order ID." }, 400);
    }

    // Cancellation reason is optional.
    const reason =
      typeof body.reason === "string" && body.reason.trim()
        ? body.reason.trim()
        : null;

    if (reason !== null && reason.length > 250) {
      return json({
        error: "Cancellation reason is too long."
      }, 400);
    }

    let result;

    if (user.role === "admin") {
      result = await env.DB.prepare(`
        UPDATE orders
        SET
          status = 'cancelled',
          cancelled_at = CURRENT_TIMESTAMP,
          cancelled_by = ?,
          cancellation_reason = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND status = 'open'
      `).bind(
        user.id,
        reason,
        orderId
      ).run();

    } else {
      result = await env.DB.prepare(`
        UPDATE orders
        SET
          status = 'cancelled',
          cancelled_at = CURRENT_TIMESTAMP,
          cancelled_by = ?,
          cancellation_reason = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND created_by = ?
          AND status = 'open'
      `).bind(
        user.id,
        reason,
        orderId,
        user.id
      ).run();
    }

    if (result.meta.changes === 0) {
      return json({
        error: "Order not found, not yours, or no longer cancellable."
      }, 404);
    }

    return json({
      success: true,
      message: "Order cancelled successfully."
    });

  } catch (error) {
    console.error("Order cancellation failed:", error);

    return json({
      error: "Could not cancel order."
    }, 500);
  }
}
