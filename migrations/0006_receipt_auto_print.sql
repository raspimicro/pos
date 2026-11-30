ALTER TABLE receipt_settings
ADD COLUMN auto_print INTEGER NOT NULL DEFAULT 1
CHECK (auto_print IN (0, 1));