ALTER TABLE transactions ADD COLUMN merchant_match_score INTEGER CHECK (merchant_match_score BETWEEN 0 AND 100);
--> statement-breakpoint
ALTER TABLE merchant_aliases ADD COLUMN inferred INTEGER NOT NULL DEFAULT 0;
