
const { webcrypto } = require("node:crypto");
const fs = require("node:fs/promises");

async function main() {
  const pin = await new Promise(resolve => {
    process.stdout.write("Enter a NEW 4-digit Cash 1 PIN: ");
    process.stdin.setEncoding("utf8");
    process.stdin.once("data", data => resolve(data.trim()));
  });

  if (!/^\d{4}$/.test(pin)) {
    throw new Error("PIN must contain exactly four digits.");
  }

  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const key = await webcrypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const bits = await webcrypto.subtle.deriveBits({
    name: "PBKDF2",
    salt,
    iterations: 310000,
    hash: "SHA-256"
  }, key, 256);

  const hash = `pbkdf2$310000$${Buffer.from(salt).toString("base64url")}$${Buffer.from(bits).toString("base64url")}`;

  await fs.mkdir(".local", { recursive: true });
  await fs.writeFile(
    ".local/reset-cash1.sql",
    `UPDATE users SET pin_hash = '${hash}', updated_at = unixepoch() WHERE username = 'cash1';`,
    "utf8"
  );

  console.log("\nNew PIN hash generated.");
  console.log("SQL saved in .local/reset-cash1.sql");
  process.stdin.pause();
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
