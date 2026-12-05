# Pocket Ledger MVP

Private personal finance tracker for the 25th–24th cycle. The Worker serves a phone/desktop UI and stores normalized transaction rows in a per-user D1 ledger. Site access remains owner-private.

## Implemented

- Bank and card CSV import with column detection, Indian date and amount parsing, debit/credit sign handling, balance checks, and duplicate protection. The source file is parsed in the browser; it is not uploaded as a file.
- Transaction review inbox with proposed categories, kind, personal share, split note, and approval.
- Payment methods and custom categories in Settings, category-wise transaction splits, and a separate investment view.
- Loans and outstandings with starting balances, approved splits, and linked repayments.
- Separate bank inflow/outflow and approved personal spending views, category breakdown, cycle navigation, and CSV export.
- Automatic card screenshot extraction with local PaddleOCR, a Windows OCR fallback, and a preview for manual corrections.

## Run checks

`node scripts/test-import.mjs`
`node scripts/build-standalone.mjs`

## Run on Windows

Extract the ZIP, then double-click `start-local.cmd`. Open
`http://127.0.0.1:4173` on that computer. Keep the command window open while
using the app; Ctrl+C stops it. Node.js 24 or newer is required.

The SQLite database is `data/pocket-ledger.sqlite` next to the launcher.
Back up that file to preserve your entries. The server listens only on
`127.0.0.1`, so a phone cannot reach it in this local mode. There is no
password or encryption for the local database; use your computer's normal
account and disk protections.

In **Import statements**, enter the card account name and choose a PNG, JPEG,
or WebP screenshot under 10 MB. For best results, crop to the transaction table
with the dates, merchants, amounts, and any debit or credit markers visible.
Windows OCR requires English text recognition installed on the device. The
screenshot is processed in memory by the local server. Check the preview against
the image before saving. Saved screenshot rows go to the review inbox.

The build produces `dist/server/index.js` and copies the Sites manifest and migration. Publish through the same Site's source repository and Sites deployment workflow. The Site project ID is retained in `.openai/hosting.json`.

## Set up PaddleOCR

From the project folder in PowerShell, use 64-bit Python 3.12 to create an
isolated environment. If your installation exposes `python` instead of the
Windows Python launcher, replace `py -3.12` with `python`.

```powershell
py -3.12 -m venv .ocr-venv
.\.ocr-venv\Scripts\python.exe -m pip install -r scripts/requirements-ocr.txt
.\.ocr-venv\Scripts\python.exe scripts/read-screenshot-paddle.py --warmup
```

The warmup downloads the models and runs recognition on a generated image.
Restart Pocket Ledger after setup. The import preview identifies which engine
read the image. Windows OCR is used when PaddleOCR is unavailable at startup.
When a scan fails or finds no transactions, retry from the preview or choose
Windows OCR for the next attempt when offered.
To use an existing environment, set `POCKET_LEDGER_OCR_PYTHON` to its Python
executable before starting the server.

## Splits and outstandings

Add payment methods and categories in **Settings**. Select a registered bank
account or credit card to import a statement. Credit card screenshots require
a registered credit card. Open an entry in **Review** to approve or
discard it, or to edit its remarks. A discarded entry stays out of the ledger
when the same statement is imported again.

For a mixed purchase, enable **Use category-wise amounts** and assign the full
transaction total across categories. Enable **Split this transaction with
others** to enter what each person owes in each applicable category. The
remaining amount in each category is your personal share.

Use **Loans & outstandings** to record starting balances or cash repayments.
For a repayment already imported on a statement, mark the transaction as a
transfer or reimbursement and enter the person in Review. Approval updates
that person's balance using the transaction direction. Record each repayment
once. Older personal shares remain in spending totals and need named shares
before they can contribute to a person's balance.

## Cycles and account balances

**Transactions** opens on all dates. Use **Filter by cycle** to narrow it to
the selected period. In **Settings → Tracking cycles**, enter the start day,
end day, and whether the end falls in the same or following month. Both dates
are included. Choose 1 to 31 in the same month for a calendar month, or 25
to 24 in the following month for a pay cycle. Days past month-end use the
last day of that month. Select the saved cycle and choose **Use selected cycle**.

In **Settings → Payment methods**, expand an account and save its balance at
the start of a date. Existing entries dated before that day stay in the ledger
and have no effect on its calculated balance. Use the same registered name and
account type as the statement entries. Transactions on or after the opening date
count as soon as they are saved, including rows awaiting review. Future-dated
entries count when their date arrives. For credit cards, the balance is the
amount owed.

Enter the actual balance and choose **Adjust to actual balance** to create an
approved miscellaneous income or expense for the difference as of today.

## Known gaps

- Hosted deployments support manual screenshot entry. Direct PDF import is unavailable.
- The sample bank CSV parser is tested with representative rows, but not yet against the uploaded binary .xls or a true CSV export of that statement.
- Generated ledger records are stored in D1. Original imported files are not stored by this app.
