// Session identification

import { getSessionUser, json } from "../_utils/auth.js";

export async function onRequestGet({ request, env }) {
  const user = await getSessionUser(env.DB, request);

  if (!user) {
    return json({ authenticated: false }, 401);
  }

  return json({
    authenticated: true,
    user: {
      id: user.id,
      username: user.username,
      displayName: user.display_name,
      role: user.role
    }
  });
}
