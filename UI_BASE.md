# Pocket Ledger UI base

This is the practical UI guide for Pocket Ledger. It is written for product decisions, design reviews, and quick implementation by a vibe coder.

## The short answer

Pocket Ledger is **not** built with shadcn/ui, Radix, React, Next.js, or a component library.

It is a small, self-contained web app built from:

- **Vanilla browser JavaScript** using template strings and DOM event listeners.
- **One shared CSS file** at [`app/globals.css`](app/globals.css).
- **An inline SVG icon system** in [`standalone/icons.js`](standalone/icons.js).
- **Rive** only for the account-spending credit-card animation in Analytics.
- **SQLite-backed local/server APIs** exposed by [`standalone/worker.js`](standalone/worker.js).
- A build step that concatenates the standalone files into `dist/server/index.js`.

Tailwind is referenced by the first line of `app/globals.css`, but the standalone build removes that import. There is no Tailwind utility-class workflow in the current UI. Most styling is hand-written CSS with semantic classes.

## Visual identity

Pocket Ledger uses a calm, editorial finance look:

- Warm paper background: `--paper` / `#f6f3eb`
- Off-white surfaces: `--surface` / `#fffdf7`
- Deep pine ink and navigation: `--pine` / `#123c34`
- Primary text: `--ink` / `#193630`
- Secondary text: `--muted` / `#506961`
- Borders: `--line` / `#dddcd0`
- Lime action accent: `--accent` / `#c4e78f`
- Motion easing: `--motion: cubic-bezier(.22,.72,.24,1)`

Use the semantic variables above instead of introducing new hex values. Color should communicate hierarchy and state, but never be the only signal. Pair it with a label, icon, amount sign, or status text.

## Typography

- Body and controls use `"Segoe UI", system-ui, sans-serif`.
- Page titles use `Georgia, serif` for the editorial character.
- Page titles are normally one `h1` per view.
- Section titles use `h2`; smaller local headings use `h3`.
- Amounts and dates use tabular numerals where comparison matters.
- Avoid all-caps body copy. The existing eyebrow style is reserved for short labels.

## Layout primitives

Use the existing primitives before creating a new one:

| Primitive | Purpose |
| --- | --- |
| `.shell` / `.side` / `.main` | App frame and desktop navigation |
| `.top` / `.topactions` | Page title and actions |
| `.panel` | Primary surface or section container |
| `.dashboard`, `.dashboard-lead`, `.dashboard-detail`, `.twocol` | Responsive page layouts |
| `.metrics` / `.dashboard-metrics` | Summary metric cards |
| `.sectionhead` | Section title plus supporting status/action |
| `.btn`, `.btn.primary`, `.btn.quiet` | Shared button hierarchy |
| `.field`, `.formgrid` | Form labels, controls, and grids |
| `.filters` | Filter pills and segmented choices |
| `.modalback`, `.ledger-dialog` | Dialog and confirmation surfaces |
| `.toast` / `.notice` | Transient feedback and inline notices |

The layout is desktop-first at the shell level, then collapses to a single-column content layout below roughly 850px. Mobile navigation becomes `.mobilebar`. Keep content usable at 320px, 768px, 1024px, and 1440px.

Spacing follows a compact rhythm based mostly on 4px increments. Prefer existing spacing values and component padding over arbitrary one-off values.

## Component and page architecture

The standalone files are feature modules, not framework components:

- `icons.js`: shared SVG path registry and `ledgerIcon(name)`.
- `ledger-ui.js`: shared state, requests, dialogs, settings, balances, and edit flows.
- `dashboard.js`: Overview page rendering.
- `analytics.js`: forecast, account spending, cycle history, category breakdown, top merchants, and Rive setup.
- `review.js`: review inbox, tags, filters, bulk actions, and approval flows.
- `import-ui.js`: statement upload, OCR queue, manual entry, and preview.
- `settings-ui.js`: accounts, categories, cycles, recurring bills, merchants, and reset controls.
- `app.js`: application boot, routing/navigation, transaction rendering, import orchestration, and shared events.
- `worker.js`: HTML/CSS/JS serving and API/database operations. It is not a browser UI module.

Rendering is generally done by functions that return HTML strings and assign them to a page root. Event delegation and `data-*` attributes connect controls to behavior. Follow that pattern instead of adding a framework or a second rendering model.

## Icons

Use `ledgerIcon("name")` for interface icons. The icon paths live in `standalone/icons.js` and render as consistent 24px line SVGs.

When adding an icon:

1. Add one short SVG path to `ledgerIcons`.
2. Use `currentColor`, not a hard-coded fill or color.
3. Give the icon an accessible text label through the surrounding button or visible copy.
4. Use `aria-hidden="true"` for decorative instances.

Do not add an icon package unless there is a clear product need. The current icon language is intentionally quiet, rounded, and line-based.

## Motion and animation

Motion is CSS-first. Existing motion includes page entrance, dialogs, progress bars, chart bars, hover nudges, upload feedback, and the mandatory loading sequence.

- Reuse `var(--motion)` and existing keyframes such as `surface-arrive`, `dialog-arrive`, `chart-arrive`, and `bar-arrive`.
- Keep transitions short and purposeful: feedback, hierarchy, or state change.
- Respect `prefers-reduced-motion: reduce`; the stylesheet already reduces animation and transition durations.
- The Rive credit-card asset is an enhancement, not required content. Keep a static icon fallback when the runtime or asset is unavailable.
- Do not add attribution text to the visible animation card. Licensing credit belongs in the existing Settings credits area.

## Forms and interaction rules

- Use a real `<label>` for every control.
- Use native `<button>`, `<input>`, `<select>`, `<textarea>`, and `<dialog>` elements where possible.
- Use `.btn.primary` for the main action, neutral `.btn` for secondary actions, and `.btn.quiet` for low-emphasis controls.
- Destructive actions use the existing danger styling and must confirm before irreversible work.
- Reset, permanent delete, merge, and empty-trash actions must state scope and irreversibility clearly.
- Preserve the current queue behavior for imports. Uploading a new file must not block a file already being processed.
- Give loading, empty, success, and error states explicit copy. Never leave a blank panel.

## Accessibility baseline

Every new view or control should satisfy this checklist:

- Keyboard reachable and operable.
- Visible `:focus-visible` state.
- Correct label or accessible name.
- Status updates exposed with `role="status"` where appropriate.
- Dialogs have a title, focusable close/cancel action, and safe focus behavior.
- Color is paired with text, icon, or sign.
- Long merchant descriptions and amounts do not overflow their layout track.
- Reduced-motion users do not receive mandatory animation.

## Data and UI boundaries

The browser reads and writes through the local API. Do not read or mutate the SQLite file from UI code.

Current API areas include:

- `/api/transactions`
- `/api/settings`
- `/api/balances`
- `/api/account-adjustments`
- `/api/reset`

The local database lives in `data/pocket-ledger.sqlite`. Preserve it during development and testing. Use a temporary `POCKET_LEDGER_DATA_DIR` for destructive or fixture-based tests.

## Adding a new feature safely

1. Decide which existing page module owns the feature.
2. Reuse a layout primitive, semantic token, icon, button, field, and dialog before creating new CSS.
3. Add the smallest state and API payload needed.
4. Render loading, empty, error, and success states.
5. Add keyboard and reduced-motion behavior.
6. Run the build and tests:

   ```powershell
   npm.cmd run build
   npm.cmd test
   ```

7. Smoke-test the affected route in the local server without using the real database for destructive checks.

## What not to introduce casually

- shadcn/ui or Radix component copies
- React, JSX, or a second frontend framework
- A second icon library
- Global inline styles or random hex colors
- Large animation libraries for simple transitions
- New state stores for local page state
- UI that depends on the Rive runtime being available
- Destructive test scripts pointed at `data/`

## Product-language translation

When discussing a design with a product person, describe it as:

- **Page shell**: sidebar, title area, cycle controls, and main content.
- **Panel**: a contained surface with one purpose.
- **Metric**: a headline number with a short explanation.
- **Tag**: a compact status/category marker.
- **Review row**: one transaction waiting for a decision.
- **Action hierarchy**: primary, secondary, quiet, or destructive.
- **State**: loading, empty, awaiting review, approved, warning, or error.

That vocabulary maps directly to the classes and patterns already in the codebase, so design feedback can turn into implementation without inventing a new system.

