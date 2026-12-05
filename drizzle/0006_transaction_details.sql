ALTER TABLE transactions ADD COLUMN event_name TEXT;
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN recurring_bill_id TEXT;
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN linked_transaction_id TEXT;
--> statement-breakpoint
ALTER TABLE ledger_settings ADD COLUMN bank_account_kind TEXT;
--> statement-breakpoint
ALTER TABLE ledger_settings ADD COLUMN category_marker TEXT;
--> statement-breakpoint
CREATE TABLE recurring_bills (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE,
  match_text TEXT NOT NULL,
  account TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE(user_id,name)
);
--> statement-breakpoint
CREATE INDEX transactions_refund_link ON transactions (user_id,linked_transaction_id);
