const SESSION_DURATION = 8 * 60 * 60;
const PBKDF2_ITERATIONS = 310000;

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function fromBase64Url(value) {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

async function sha256(value) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toBase64Url(new Uint8Array(digest));
}

export async function hashPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256"
    },
    key,
    256
  );

  return `pbkdf2$${PBKDF2_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(new Uint8Array(bits))}`;
}

export async function verifyPin(pin, storedHash) {
  try {
    const [algorithm, iterationsText, saltText, expectedText] = storedHash.split("$");
    if (algorithm !== "pbkdf2") return false;

    const iterations = Number(iterationsText);
    if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) {
      return false;
    }

    const salt = fromBase64Url(saltText);
    const expected = fromBase64Url(expectedText);

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(pin),
      "PBKDF2",
      false,
      ["deriveBits"]
    );

    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt,
        iterations,
        hash: "SHA-256"
      },
      key,
      256
    );

    const actual = new Uint8Array(bits);
    if (actual.length !== expected.length) return false;

    let difference = 0;
    for (let i = 0; i < actual.length; i++) {
      difference |= actual[i] ^ expected[i];
    }
    return difference === 0;
  } catch {
    return false;
  }
}

export async function createSession(db, userId, request) {
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = toBase64Url(tokenBytes);
  const tokenHash = await sha256(token);

  await db.prepare(
    "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, unixepoch() + ?)"
  ).bind(userId, tokenHash, SESSION_DURATION).run();

  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  const cookie = `pos_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_DURATION}${secure}`;

  return cookie;
}

function readCookie(request, name) {
  const cookies = request.headers.get("Cookie") || "";
  const entry = cookies.split(";").map(v => v.trim())
    .find(v => v.startsWith(`${name}=`));
  return entry ? entry.slice(name.length + 1) : null;
}

export async function getSessionUser(db, request) {
  const token = readCookie(request, "pos_session");
  if (!token) return null;

  const tokenHash = await sha256(token);

  return await db.prepare(`
        SELECT
      users.id,
      users.username,
      users.display_name,
      users.app_role AS role
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ?
      AND sessions.expires_at > unixepoch()
      AND users.is_active = 1
      `).bind(tokenHash).first();
}

export async function deleteSession(db, request) {
  const token = readCookie(request, "pos_session");
  if (token) {
    const tokenHash = await sha256(token);
    await db.prepare(
      "DELETE FROM sessions WHERE token_hash = ?"
    ).bind(tokenHash).run();
  }

  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `pos_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`;
}

export function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers });
}
