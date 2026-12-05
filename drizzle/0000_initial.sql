CREATE TABLE `transactions` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `account` text NOT NULL,
  `account_type` text DEFAULT 'bank' NOT NULL,
  `source` text NOT NULL,
  `source_row` integer NOT NULL,
  `fingerprint` text NOT NULL,
  `date` text NOT NULL,
  `value_date` text,
  `description` text NOT NULL,
  `reference` text,
  `amount` integer NOT NULL,
  `balance` integer,
  `category` text DEFAULT 'Uncategorized' NOT NULL,
  `kind` text DEFAULT 'expense' NOT NULL,
  `status` text DEFAULT 'review' NOT NULL,
  `personal_amount` integer DEFAULT 0 NOT NULL,
  `note` text DEFAULT '' NOT NULL,
  `confidence` text DEFAULT 'low' NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_user_fingerprint` ON `transactions` (`user_id`,`fingerprint`);
