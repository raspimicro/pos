ALTER TABLE users
ADD COLUMN app_role TEXT NOT NULL DEFAULT 'cashier'
CHECK (app_role IN ('cashier', 'admin', 'production'));

UPDATE users
SET app_role = role;