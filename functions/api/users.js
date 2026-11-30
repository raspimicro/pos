
import {
  getSessionUser,
  hashPin,
  json
} from "../_utils/auth.js";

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
// GET USERS
// --------------------------------------------------

export async function onRequestGet({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const auth = await requireAdmin(env.DB, request);
  if (auth.error) return auth.error;

  try {
    const result = await env.DB.prepare(`
      SELECT
        id,
        username,
        display_name,
        app_role,
        is_active
      FROM users
      ORDER BY id ASC
    `).all();

    return json({
      users: result.results.map(user => ({
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        role: user.app_role,
        isActive: Boolean(user.is_active)
      }))
    });

  } catch (error) {
    console.error("User retrieval failed:", error);
    return json({ error: "Could not load users." }, 500);
  }
}


// --------------------------------------------------
// UPDATE USER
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
      return json({ error: "Invalid user ID." }, 400);
    }

    const existing = await env.DB.prepare(`
      SELECT id, username, app_role
      FROM users
      WHERE id = ?
    `).bind(id).first();

    if (!existing) {
      return json({ error: "User not found." }, 404);
    }

    const displayName = String(body.displayName || "").trim();

    if (!displayName || displayName.length > 60) {
      return json({ error: "Display name must contain 1–60 characters." }, 400);
    }

    if (
      body.isActive !== undefined &&
      typeof body.isActive !== "boolean"
    ) {
      return json({ error: "Invalid account status." }, 400);
    }

    if (
      existing.id === auth.user.id &&
      body.isActive === false
    ) {
      return json({ error: "You cannot deactivate your own account." }, 400);
    }

    await env.DB.prepare(`
      UPDATE users
      SET
        display_name = ?,
        is_active = ?,
        updated_at = unixepoch()
      WHERE id = ?
    `).bind(
      displayName,
      body.isActive === undefined ? 1 : (body.isActive ? 1 : 0),
      id
    ).run();

    return json({ success: true });

  } catch (error) {
    console.error("User update failed:", error);
    return json({ error: "Could not update user." }, 500);
  }
}


// --------------------------------------------------
// RESET PIN
// --------------------------------------------------

export async function onRequestPost({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const auth = await requireAdmin(env.DB, request);
  if (auth.error) return auth.error;

  try {
    const body = await request.json();
    const id = Number(body.id);
    const pin = String(body.pin || "");

    if (!Number.isSafeInteger(id) || id <= 0) {
      return json({ error: "Invalid user ID." }, 400);
    }

    if (!/^\d{4}$/.test(pin)) {
      return json({ error: "PIN must contain exactly four digits." }, 400);
    }

    const existing = await env.DB.prepare(`
      SELECT id FROM users WHERE id = ?
    `).bind(id).first();

    if (!existing) {
      return json({ error: "User not found." }, 404);
    }

    const pinHash = await hashPin(pin);

    await env.DB.prepare(`
      UPDATE users
      SET pin_hash = ?, updated_at = unixepoch()
      WHERE id = ?
    `).bind(pinHash, id).run();

    await env.DB.prepare(`
      DELETE FROM sessions WHERE user_id = ?
    `).bind(id).run();

    return json({ success: true });

  } catch (error) {
    console.error("PIN reset failed:", error);
    return json({ error: "Could not reset PIN." }, 500);
  }
}
