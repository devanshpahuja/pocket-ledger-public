# Pocket Ledger product requirements

Pocket Ledger helps people answer a recurring question: **What did this spending cycle cost me, and how does that compare with the money that moved through my accounts?**

## Who it serves

People who track spending across bank accounts and credit cards, work from statement exports or screenshots, and sometimes pay for shared purchases. The primary use case is a personal, INR-denominated ledger on Windows. The default cycle runs from the 25th through the 24th, inclusive.

## Core journey

1. Set up a payment method and use the default cycle or define one that matches your statements.
2. Import a CSV or a supported credit-card screenshot. Check the debit and credit totals. Choose a direction rule if the CSV convention is unclear.
3. Review flagged entries and resolve categories, transfers, refunds, and shared expenses. Confirm what should count toward personal spending.
4. Use Overview to see your personal cost, account movement, and money owed. Open the entries behind a total to investigate it.
5. Compare cycles in Analytics and use the transaction list to find individual purchases and their available source details.

## Product requirements

| Area | Current experience | Requirement |
| --- | --- | --- |
| Import | CSV, local card screenshot OCR, manual entry, signed-amount mapping, and debit/credit previews | Each accepted statement must have an explainable money-direction convention. Missing, ambiguous, and duplicate rows must be visible before the user relies on the totals. |
| Review | Suggestions, confidence flags, individual and bulk approval, and editable classification | Users need an actionable reason for review. Unresolved money-field errors must be correctable before approval. |
| Dashboard | Approved personal spending, bank movement, balance, investments, outstanding amounts, and entry drill-down | State the date basis and scope. Distinguish approved spending and bank movement from balances that include pending entries. |
| Splits | Category amounts, automatic distribution, named shares, and person-level repayments | Show gross paid, personal share, amount owed, repayments, and amount remaining. Refunds and overpayments need an explicit allocation. |
| Privacy | Local SQLite, browser theme preference, local OCR, Trash, and reset | Explain where records are stored, what deletion removes, and how users can recover a complete ledger. |

## Accounting rules

- Personal spending is the approved personal share of expenses, less refunds and rewards. Card payments, other transfers, and investments are excluded.
- Approved bank debits and credits describe money movement during the selected cycle. A card payment can affect cash flow without adding personal spending.
- Account balances use an opening balance and include posted local entries awaiting review, as indicated in the dashboard. Entries dated before the opening date are excluded from that balance.
- Adding category rows distributes the unallocated amount across automatic rows in whole paisa. Explicitly edited amounts remain fixed.
- Merchants and statement text identify a charge. Receipt-level items need separate evidence.

## Scope boundaries

The local edition does not connect to banks, make payments, provide financial advice, or synchronize ledgers across devices. It offers forecasts as estimates. A physical phone cannot reach the default loopback server.

## Success measures

1. **Correct import rate** measures how often each ground-truth row appears exactly once with the right date, account, amount, and direction.
2. **Time to a reconciled cycle** measures active time from the first upload to a summary with verified statement coverage and resolved money-field errors.
3. **Trusted cycle return rate** measures how often people reconcile the next cycle without revisiting the prior one to fix a material error.

These are proposed product metrics. Use synthetic fixtures or opt-in research that avoids collecting raw statements. See [Future roadmap](future.md) for the work needed to support them.
