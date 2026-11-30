
import { getSessionUser, json } from "../_utils/auth.js";

async function requireAdmin(DB, request) {
  const user = await getSessionUser(DB, request);

  if (!user) {
    return { error: json({ error: "Authentication required." }, 401) };
  }

  if (user.role !== "admin") {
    return {
      error: json({ error: "Administrator access required." }, 403)
    };
  }

  return { user };
}

// All authenticated users may read receipt settings.
export async function onRequestGet({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const user = await getSessionUser(env.DB, request);

  if (!user) {
    return json({ error: "Authentication required." }, 401);
  }

  try {
    const settings = await env.DB.prepare(`
      SELECT header_text, footer_text, auto_print
      FROM receipt_settings
      WHERE id = 1
    `).first();

    return json({
      settings: {
        headerText: settings?.header_text || "",
        footerText: settings?.footer_text || "",
        autoPrint: settings?.auto_print === 1
      }
    });
  } catch (error) {
    console.error("Receipt settings load error:", error);
    return json({ error: "Could not load receipt settings." }, 500);
  }
}

// Only administrators may change receipt settings.
export async function onRequestPut({ request, env }) {
  if (!env.DB) {
    return json({ error: "Database unavailable." }, 500);
  }

  const auth = await requireAdmin(env.DB, request);
  if (auth.error) return auth.error;

  let body;

  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  const headerText = String(body.headerText || "").trim();
  const footerText = String(body.footerText || "").trim();

  if (headerText.length > 500 || footerText.length > 500) {
    return json({
      error: "Receipt text must not exceed 500 characters."
    }, 400);
  }

  if (typeof body.autoPrint !== "boolean") {
    return json({
      error: "Invalid automatic printing setting."
    }, 400);
  }

  try {
    await env.DB.prepare(`
      UPDATE receipt_settings
      SET header_text = ?,
          footer_text = ?,
          auto_print = ?
      WHERE id = 1
    `).bind(
      headerText,
      footerText,
      body.autoPrint ? 1 : 0
    ).run();

    return json({ success: true });
  } catch (error) {
    console.error("Receipt settings save error:", error);
    return json({ error: "Could not save receipt settings." }, 500);
  }
}
