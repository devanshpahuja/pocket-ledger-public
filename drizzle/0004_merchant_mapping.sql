CREATE TABLE merchants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE,
  UNIQUE (user_id,name)
);
--> statement-breakpoint
CREATE TABLE merchant_aliases (
  user_id TEXT NOT NULL,
  pattern TEXT NOT NULL,
  merchant_id TEXT NOT NULL,
  PRIMARY KEY (user_id,pattern)
);
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN merchant_id TEXT;
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN bill_id TEXT;
--> statement-breakpoint
INSERT OR IGNORE INTO merchants (id,user_id,name)
SELECT lower(hex(randomblob(16))),user_id,trim(merchant)
FROM transactions
WHERE amount>0 AND status<>'discarded' AND trim(merchant)<>''
GROUP BY user_id,trim(merchant) COLLATE NOCASE;
--> statement-breakpoint
UPDATE transactions
SET merchant_id=(SELECT m.id FROM merchants m WHERE m.user_id=transactions.user_id AND m.name=trim(transactions.merchant))
WHERE amount>0 AND status<>'discarded' AND trim(merchant)<>'';
--> statement-breakpoint
UPDATE transactions
SET bill_id='BILL-' || upper(substr(merchant_id,1,8)) || '-' || id
WHERE status='approved' AND merchant_id IS NOT NULL;
