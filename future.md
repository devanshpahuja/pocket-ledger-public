# Pocket Ledger future roadmap

**Priority: make each number traceable to a source and safe to correct.** The dashboard drill-downs, CSV direction mapping, and automatic category splits are already in the app. This roadmap covers the work that remains.

## Essential trust work

| Priority | Change | Ready when |
| --- | --- | --- |
| P0 | Correct imported money fields before approval | A user can correct amount, direction, and date for CSV and OCR rows. Original values remain visible, and bulk approval excludes unresolved money-field errors. |
| P0 | Add an import reconciliation record | Every input row has an outcome. Users can inspect rejects and duplicates, see money totals, and retry a partial import without creating new entries. Where OCR cannot establish a reliable row count, the UI says so. |
| P0 | Make shared refunds and repayments explicit | A linked refund can be divided across personal and other shares. Repayments can settle a specific split, and excess repayment has a clear outcome. |
| P0 | Add full local backup and restore | A snapshot restores transactions, Trash, settings, mappings, and settlements into an isolated test ledger. The app previews what will be restored. |

## Next release

- Make first import a guided flow with inline account creation, column mapping, and clear distinctions between no data, pending review, and zero spending.
- Suggest matches for both sides of a card payment and for probable duplicates. Preserve the source of each entry and allow the user to confirm uncertain matches.
- Show statement coverage and date basis by account. Compute cycle totals over the full ledger as history grows beyond the current transaction response limit.
- Test messy statement layouts, narrow touch screens, keyboard workflows, and screen readers. Verify real issuer formats only with permission and protected samples.

## Later

- Add optional local receipt attachment and confirmed order matching for merchants like Zepto or Blinkit. Item data must come from a receipt or user entry.
- Improve forecasting once users can see which accounts and dates supply the comparison. Show how much observed history supports an estimate.
- Explore secure phone access or sync as a separate deployment decision. Revisit identity, storage, encryption, backup, and privacy terms before enabling it.

Use the [PRD](prd.md) to evaluate scope and the [handoff](handoff.md) for implementation and data-safety conventions.
