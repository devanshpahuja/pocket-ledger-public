ALTER TABLE ledger_settings ADD COLUMN opening_date TEXT;
--> statement-breakpoint
ALTER TABLE ledger_settings ADD COLUMN opening_balance INTEGER;
--> statement-breakpoint
CREATE TABLE ledger_cycles (
  user_id TEXT NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE,
  start_day INTEGER NOT NULL CHECK (start_day BETWEEN 1 AND 31),
  active INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, name)
);
--> statement-breakpoint
CREATE INDEX transactions_account_date ON transactions (user_id, account COLLATE NOCASE, account_type, date);
