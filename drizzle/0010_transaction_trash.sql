ALTER TABLE transactions ADD COLUMN trashed_at INTEGER;
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN trash_reason TEXT;
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN pre_trash_status TEXT;
--> statement-breakpoint
CREATE INDEX transactions_trash_user ON transactions (user_id, status, trashed_at);
