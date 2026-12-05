ALTER TABLE ledger_cycles ADD COLUMN end_day INTEGER CHECK (end_day BETWEEN 1 AND 31);
--> statement-breakpoint
ALTER TABLE ledger_cycles ADD COLUMN end_month INTEGER CHECK (end_month IN (0,1));
