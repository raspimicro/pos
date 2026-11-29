
import { deleteSession, json } from "../_utils/auth.js";

export async function onRequestPost({ request, env }) {
  const cookie = await deleteSession(env.DB, request);

  return json(
    { success: true },
    200,
    { "Set-Cookie": cookie }
  );
}
