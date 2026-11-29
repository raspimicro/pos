
const { webcrypto } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const readline = require("node:readline/promises");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const accounts = [
  { username: "cash1", displayName: "Cash 1", role: "cashier" },
  { username: "cash2", displayName: "Cash 2", role: "cashier" },
  { username: "admin", displayName: "Admin", role: "admin" }
];

function base64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

async function hashPin(pin) {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const key = await webcrypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const bits = await webcrypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: 310000,
      hash: "SHA-256"
    },
    key,
    256
  );

  return `pbkdf2$310000$${base64url(salt)}$${base64url(new Uint8Array(bits))}`;
}

function sql(value) {
  return "'" + value.replaceAll("'", "''") + "'";
}

async function main() {
  const pins = [];

  try {
    for (const account of accounts) {
      let pin;

      while (true) {
        pin = await rl.question(`Enter a 4-digit PIN for ${account.displayName}: `);

        if (!/^\d{4}$/.test(pin)) {
          console.log("Please enter exactly four digits.");
          continue;
        }

        if (pins.includes(pin)) {
          console.log("Each account must have a different PIN.");
          continue;
        }

        break;
      }

      pins.push(pin);
    }

    const statements = [];

    for (let i = 0; i < accounts.length; i++) {
      const account = accounts[i];
      const pinHash = await hashPin(pins[i]);

      statements.push(`
INSERT INTO users (username, display_name, role, pin_hash)
VALUES (${sql(account.username)}, ${sql(account.displayName)}, ${sql(account.role)}, ${sql(pinHash)});
`);
    }

    const directory = path.join(process.cwd(), ".local");
    await fs.mkdir(directory, { recursive: true });

    const output = path.join(directory, "initial-users.sql");
    await fs.writeFile(output, statements.join("\n"), "utf8");

    console.log("\nAccount setup SQL created successfully.");
    console.log("File: .local/initial-users.sql");
    console.log("Your PINs were not saved in plain text.");
  } finally {
    pins.fill("");
    rl.close();
  }
}

main().catch(error => {
  console.error("Setup failed:", error.message);
  process.exitCode = 1;
});
