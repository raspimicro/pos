
const { webcrypto } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const readline = require("node:readline/promises");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const account = {
  username: "production",
  displayName: "Production",
  role: "production"
};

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
  let pin;
  let confirmation;

  try {
    while (true) {
      pin = await rl.question("Enter a 4-digit PIN for Production: ");

      if (!/^\d{4}$/.test(pin)) {
        console.log("Please enter exactly four digits.");
        continue;
      }

      confirmation = await rl.question("Confirm the PIN: ");

      if (pin !== confirmation) {
        console.log("The PINs do not match. Try again.");
        pin = "";
        continue;
      }

      break;
    }

    const pinHash = await hashPin(pin);

    const statement = `
INSERT INTO users (username, display_name, role, app_role, pin_hash)
VALUES (
  ${sql(account.username)},
  ${sql(account.displayName)},
  'cashier',
  ${sql(account.role)},
  ${sql(pinHash)}
)
ON CONFLICT(username) DO UPDATE SET
  display_name = excluded.display_name,
  app_role = excluded.app_role,
  pin_hash = excluded.pin_hash,
  is_active = 1,
  updated_at = unixepoch();
`;

    const directory = path.join(process.cwd(), ".local");

    await fs.mkdir(directory, { recursive: true });

    const output = path.join(directory, "production-user.sql");

    await fs.writeFile(output, statement, "utf8");

    console.log("\nProduction account SQL created successfully.");
    console.log("File: .local/production-user.sql");
    console.log("The PIN was not saved in plain text.");

  } finally {
    pin = "";
    confirmation = "";
    rl.close();
  }
}

main().catch(error => {
  console.error("Setup failed:", error.message);
  process.exitCode = 1;
});
