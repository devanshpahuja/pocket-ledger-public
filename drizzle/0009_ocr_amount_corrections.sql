ALTER TABLE transactions ADD COLUMN corrected_fingerprint TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX transactions_corrected_fingerprint ON transactions (user_id,corrected_fingerprint) WHERE corrected_fingerprint IS NOT NULL;
