
CREATE TABLE customer_carts (
  cashier_username TEXT PRIMARY KEY
    CHECK (cashier_username IN ('cash1', 'cash2')),

  cart_json TEXT NOT NULL DEFAULT '[]',

  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
