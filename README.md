# Pocket Ledger

Pocket Ledger is a local personal finance tracker for bank and credit-card statements. See what a spending cycle actually cost you, what moved through your accounts, and what friends still owe you.

![Pocket Ledger overview using fictional transactions](demo/assets/overview.png)

## Download

| Platform | Download | Requirements |
| --- | --- | --- |
| Windows | [Pocket Ledger for Windows](https://github.com/devanshpahuja/pocket-ledger-public/releases/latest/download/Pocket-Ledger-Windows-x64.zip) | 64-bit Windows (x64) |
| macOS | [Pocket Ledger for Mac](https://github.com/devanshpahuja/pocket-ledger-public/releases/latest/download/Pocket-Ledger-macOS.zip) | macOS 13.5 or newer, Apple silicon or Intel |

1. Extract the entire ZIP to a writable folder such as Documents.
2. Open `start-local.cmd` on Windows or `start-local.command` on macOS.
3. Keep that window open and visit [http://127.0.0.1:4173](http://127.0.0.1:4173/) in your browser.
4. Add a payment method in Settings, then import a CSV or add a transaction manually.

Both ZIPs bundle Node.js and start with an empty ledger. The Windows package was tested from a fresh extraction. The Mac archive and launcher were verified on Windows. A native macOS launch has not been tested.

## What it does

- Import statement CSVs, check debit and credit totals, and review entries.
- Set a spending cycle, with the 25th–24th as the default.
- Split expenses by category and track your share and what others owe.
- Compare spending across cycles and see the entries behind dashboard totals.

Windows screenshot extraction uses Windows OCR and requires English (United States) text recognition. On Mac it requires a separately configured PaddleOCR environment. CSV import and manual entry work without OCR.

## Local storage

The app stores data in `data/pocket-ledger.sqlite` inside the extracted folder. Close the app before backing up the data folder. Share the original ZIP to avoid including your ledger. The Privacy Policy and Terms of Service are available in the app footer.

## Developing

With Node.js 24 or newer installed, run `npm ci`, `npm run build`, and `npm test`. Start the app with `npm start`. See the [handoff](handoff.md) for details and the [roadmap](future.md) for planned work.

Created by **ashvend** with love ♥
