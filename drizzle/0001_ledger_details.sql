ALTER TABLE transactions ADD COLUMN allocations TEXT;
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN settlement_person TEXT;
--> statement-breakpoint
CREATE TABLE ledger_settings (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE,
  account_type TEXT,
  PRIMARY KEY (user_id, kind, name)
);
--> statement-breakpoint
CREATE TABLE outstanding_entries (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  person TEXT NOT NULL,
  amount INTEGER NOT NULL,
  note TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX outstanding_entries_user ON outstanding_entries (user_id, created_at);
