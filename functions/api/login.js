
import { verifyPin, createSession, json } from "../_utils/auth.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: "Database unavailable." }, 500);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  const username = String(body.username || "").trim().toLowerCase();
  const pin = String(body.pin || "");

  if (!/^[a-z0-9_-]{1,30}$/.test(username) || !/^\d{4}$/.test(pin)) {
    return json({ error: "Invalid username or PIN." }, 400);
  }

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const identifier = `${username}:${ip}`;

  const attempts = await env.DB.prepare(
    "SELECT failed_attempts, locked_until FROM login_attempts WHERE identifier = ?"
  ).bind(identifier).first();

  if (attempts?.locked_until && attempts.locked_until > Math.floor(Date.now() / 1000)) {
    return json({ error: "Too many failed attempts. Please try again later." }, 429);
  }

  const user = await env.DB.prepare(
    "SELECT id, username, display_name, app_role AS role, pin_hash, is_active FROM users WHERE username = ?"
  ).bind(username).first();

  const valid = user && user.is_active === 1
    ? await verifyPin(pin, user.pin_hash)
    : false;

  if (!valid) {
    await env.DB.prepare(`
      INSERT INTO login_attempts
        (identifier, failed_attempts, window_started_at, locked_until)
      VALUES (?, 1, unixepoch(), NULL)
      ON CONFLICT(identifier) DO UPDATE SET
        failed_attempts = CASE
          WHEN login_attempts.window_started_at < unixepoch() - 900
          THEN 1
          ELSE login_attempts.failed_attempts + 1
        END,
        window_started_at = CASE
          WHEN login_attempts.window_started_at < unixepoch() - 900
          THEN unixepoch()
          ELSE login_attempts.window_started_at
        END,
        locked_until = CASE
          WHEN (
            CASE
              WHEN login_attempts.window_started_at < unixepoch() - 900
              THEN 1
              ELSE login_attempts.failed_attempts + 1
            END
          ) >= 5
          THEN unixepoch() + 900
          ELSE NULL
        END
    `).bind(identifier).run();

    return json({ error: "Invalid username or PIN." }, 401);
  }

  await env.DB.prepare(
    "DELETE FROM login_attempts WHERE identifier = ?"
  ).bind(identifier).run();

  const cookie = await createSession(env.DB, user.id, request);

  return json(
    {
      success: true,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        role: user.role
      }
    },
    200,
    { "Set-Cookie": cookie }
  );
}
