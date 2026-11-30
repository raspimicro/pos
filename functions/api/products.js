
import { getSessionUser, json } from "../_utils/auth.js";

async function requireAdmin(DB, request) {
  const user = await getSessionUser(DB, request);

  if (!user) {
    return { error: json({ error: "Authentication required." }, 401) };
  }

  if (user.role !== "admin") {
    return { error: json({ error: "Administrator access required." }, 403) };
  }

  return { user };
}


// --------------------------------------------------
// GET PRODUCTS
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
    const result = await env.DB.prepare(`
      SELECT
        id,
        name,
        description,
        price_cents,
        sort_order,
        is_active
      FROM products
      WHERE is_active = 1 OR ? = 'admin'
        ORDER BY sort_order ASC, name ASC
      `).bind(user.role).all();

    const products = result.results.map(product => ({
      id: product.id,
      name: product.name,
      description: product.description,
      priceCents: product.price_cents,
      sortOrder: product.sort_order,
      isActive: Boolean(product.is_active)
    }));

    return json({ products });

  } catch (error) {
    console.error("Product retrieval failed:", error);
    return json({ error: "Could not load products." }, 500);
  }
}


// --------------------------------------------------
// CREATE PRODUCT
// --------------------------------------------------

export async function onRequestPost({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const auth = await requireAdmin(env.DB, request);
  if (auth.error) return auth.error;

  try {
    const body = await request.json();

    const name = String(body.name || "").trim();
    const description = String(body.description || "").trim();
    const priceCents = Number(body.priceCents);

    if (!name || name.length > 100) {
      return json({ error: "Product name must contain 1–100 characters." }, 400);
    }

    if (description.length > 500) {
      return json({ error: "Description is too long." }, 400);
    }

    if (
      !Number.isSafeInteger(priceCents) ||
      priceCents < 0 ||
      priceCents > 10000000
    ) {
      return json({ error: "Invalid product price." }, 400);
    }

    const maxOrder = await env.DB.prepare(`
      SELECT COALESCE(MAX(sort_order), 0) AS max_order
      FROM products
    `).first();

    const result = await env.DB.prepare(`
      INSERT INTO products (
        name,
        description,
        price_cents,
        sort_order,
        is_active
      )
      VALUES (?, ?, ?, ?, 1)
    `).bind(
      name,
      description,
      priceCents,
      (maxOrder?.max_order || 0) + 1
    ).run();

    return json({
      success: true,
      productId: result.meta.last_row_id
    }, 201);

  } catch (error) {
    console.error("Product creation failed:", error);
    return json({ error: "Could not create product." }, 500);
  }
}


// --------------------------------------------------
// UPDATE PRODUCT
// --------------------------------------------------

export async function onRequestPatch({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const auth = await requireAdmin(env.DB, request);
  if (auth.error) return auth.error;

  try {
    const body = await request.json();

    const id = Number(body.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
      return json({ error: "Invalid product ID." }, 400);
    }

    const existing = await env.DB.prepare(`
      SELECT id FROM products WHERE id = ?
    `).bind(id).first();

    if (!existing) {
      return json({ error: "Product not found." }, 404);
    }

    const name = String(body.name || "").trim();
    const description = String(body.description || "").trim();
    const priceCents = Number(body.priceCents);

    if (!name || name.length > 100) {
      return json({ error: "Product name must contain 1–100 characters." }, 400);
    }

    if (description.length > 500) {
      return json({ error: "Description is too long." }, 400);
    }

    if (
      !Number.isSafeInteger(priceCents) ||
      priceCents < 0 ||
      priceCents > 10000000
    ) {
      return json({ error: "Invalid product price." }, 400);
    }

    if (
      body.isActive !== undefined &&
      typeof body.isActive !== "boolean"
    ) {
      return json({ error: "Invalid active status." }, 400);
    }

    await env.DB.prepare(`
      UPDATE products
      SET
        name = ?,
        description = ?,
        price_cents = ?,
        is_active = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(
      name,
      description,
      priceCents,
      body.isActive === undefined ? 1 : (body.isActive ? 1 : 0),
      id
    ).run();

    return json({ success: true });

  } catch (error) {
    console.error("Product update failed:", error);
    return json({ error: "Could not update product." }, 500);
  }
}
