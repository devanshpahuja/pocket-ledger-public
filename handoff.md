# Pocket Ledger handoff

## Run and verify locally

Use Node.js 24 or newer on Windows. Run these commands from the project folder in PowerShell.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd test
npm.cmd start
```

Open `http://127.0.0.1:4173/`. The `start-local.cmd` launcher builds and starts the same app. Stop the server with Ctrl+C in its terminal or run `stop-local.cmd -Port 4173`. Rebuild and restart after changing bundled source.

## Where to work

| File or folder | Responsibility |
| --- | --- |
| [App entry](standalone/app.js) | Client state, CSV parsing, screenshot queue, route rendering, and event handling |
| [Dashboard](standalone/dashboard.js) and [Analytics](standalone/analytics.js) | Spending and cycle calculations, chart output, and entry drill-downs |
| [Ledger UI](standalone/ledger-ui.js) and [Review](standalone/review.js) | Transaction editor, category splits, review, settlements, and settings requests |
| [Import UI](standalone/import-ui.js) and [Settings UI](standalone/settings-ui.js) | Statement previews, manual entry, accounts, categories, cycles, and appearance |
| [Styles](app/globals.css) and [UI base](UI_BASE.md) | Handwritten CSS, design tokens, and interface conventions |
| [Worker](standalone/worker.js), [Local server](scripts/local-server.mjs), and [Migrations](drizzle) | API and SQLite adapter, local OCR entry point, and incremental schema changes |
| [Legal copy](standalone/legal.mjs) and [Footer](standalone/footer.html) | Local-edition Privacy Policy, Terms of Service, and creator credit |
| [Build script](scripts/build-standalone.mjs) | Packages the HTML, CSS, browser scripts, policy pages, assets, and migrations |

Edit the source files. `dist/` is generated. The frontend uses vanilla JavaScript, CSS, and SVG icons. Rive is used in Analytics.

## Testing and data safety

- The default ledger is `data/pocket-ledger.sqlite`. Keep real data outside test workflows. Automated tests use temporary data directories.
- To run a separate instance for browser testing, set `POCKET_LEDGER_DATA_DIR` to a new temporary directory and `POCKET_LEDGER_PORT` to an unused port before starting the server. Use fictional statements, and close that server when finished.
- To make a manual backup, stop Pocket Ledger cleanly. Copy the SQLite database and any remaining `pocket-ledger.sqlite-wal` sidecar together to protected storage. To verify it, start an isolated instance against a copy of the backup and compare balances, transactions, settings, and Trash. The visible CSV export is a reporting export, not a restorable snapshot. [SQLite write-ahead logging](https://sqlite.org/wal.html)
- Keep integer paisa throughout parsing, storage, and split math. In stored entries, positive amounts are debits and negative amounts are credits. Avoid inferring a CSV direction convention from the sign alone.
- Before changing financial logic, check a fixture with a bank debit, card payment, cashback, an investment, a split purchase, and entries on both sides of the 25th boundary.

## OCR and demo

The local server uses PaddleOCR when configured and can offer a Windows OCR retry. See [OCR setup](standalone/README.md). The browser parses CSV and saves normalized rows. Screenshots are sent to the local OCR process, and original files are not persisted.

The [HyperFrames composition](demo/index.html) and [capture script](demo/capture.mjs) use a separate ledger with synthetic transactions. [The rendered MP4](demo/Pocket-Ledger-Demo.mp4) is a 38-second walkthrough.

## Release considerations

The Privacy Policy and Terms describe the local Windows edition. Verify the operator identity, contact details, and applicable requirements before public or hosted distribution. Revisit the privacy copy if hosting, telemetry, synchronizing records, or sending OCR data to a third party is introduced.

See the [PRD](prd.md) for product rules and the [roadmap](future.md) for known gaps.
