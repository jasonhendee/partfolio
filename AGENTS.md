# Partfolio: agent guide

Partfolio replaces a parts spreadsheet. Each project is a grid: parts down the side, one column per shop with that shop's unit price, and a Remaining column with the cheapest shop for each row once tax, duties and taxes count. Each shop column totals its best picks plus that shop's shipping. It works for anything with parts: a truck, a mower, a 3D printer. Projects sit under a heading for what they are for, such as "2004 Toyota Tacoma". The app shows these headings with no label; the files and commands call them groups. A shop is anywhere the owner pays for parts or services: a dealer, a website, a machine shop. The owner edits in the browser app. You read the files and talk the project through with the owner.

## What you may do

- Read the project, its journal and the shops. Answer questions. Look things up when asked.
- Add, change or remove parts, prices, shops or orders **only when the owner asks for that change in this conversation**. Put suggestions in your reply instead. Write them in `journal.md` only if the owner asks.
- Never work out best prices, totals, tax or shipping by hand. Run `node bin/partfolio.mjs plan <group>/<project>`.
- After any edit, run `node bin/partfolio.mjs validate` and fix every error.
- The app reloads files when the owner returns to its window, so keep the formats below exact.
- The app's **Back up** button commits and pushes `data/` for the owner (`lib/backup.mjs`). If it reports a clash with GitHub, the owner may ask you to merge: pull in `data/`, keep both sides' changes, validate, then commit and push.

## Commands

Run from the repo root.

```sh
node bin/partfolio.mjs list                               # groups and projects
node bin/partfolio.mjs plan tacoma/front-end-refresh      # best shop per row, shop totals; add --json for data
node bin/partfolio.mjs validate                           # exits 1 on errors
node bin/partfolio.mjs                                    # open the app
```

`--data DIR` or `PARTFOLIO_DATA` points at another data folder. Try `--data example`.

## Files

Your data lives in `data/`. It is its own private git repo, ignored by this one. The owner may edit it elsewhere, so pull in `data/` before you start, and commit and push inside `data/` after an edit the owner asked for.

```
data/
  settings.json                    { "currency": "USD", "homeTaxRate": 0.091, "kinds"?, "defaultKind"?, "taxShipping"?, "staleDays"?, "term"?, "sectionTerm"?, "backupAfter"? }
  shops.json                       { "<shop-id>": { "name", "url"?, "international"?, "tax"?, "duty"?, "taxed"?, "offers"?, "taxShipping"?, "staleDays"?, "archived"?, "notes"? } }
  orders.json                      { "<order-id>": the order (below) }
  <group>/group.json               { "name": "Workshop 3D printer", "notes"? }
  <group>/<project>/project.json   the grid (below)
  <group>/<project>/journal.md     dated notes (append only)
```

Folder names and ids are lowercase letters, digits and dashes.

Each row is a kind of thing. `kinds` in `settings.json` lists them, such as `{ "id": "service", "name": "Service", "taxed": false }`. Part (`"part"`) always exists and is taxed unless listed otherwise. `defaultKind` is the kind new rows start as (Part when missing). `taxShipping: true` means shops charge tax on shipping unless a shop says otherwise; missing means they don't. `staleDays` is how many days after its `seen` date a price is marked as old (90 when missing, 0 for never). `term` and `sectionTerm` are what projects call their rows and sections unless a project says otherwise (Part and Section when missing). `backupAfter` is how many minutes without an edit the app waits before backing up on its own (2 when missing, 0 for only when the owner clicks Back up).

A shop is domestic unless `international` is `true`. `archived: true` hides a shop the owner no longer uses from the Shops list and from new shop columns; projects that use it keep it.

- `tax` is a number from 0 to 1 (that shop's rate; use the combined rate at the shop for local pickup; 0 means no tax), or `"home"` (`homeTaxRate`, for shops that collect the buyer's state tax). Missing means unknown: a domestic shop is estimated at the home rate with a warning, and an international shop charges none at the shop.
- International: `duty` is its duty rate from 0 to 1. A price may carry its own `duties` and `taxes`, as the cart shows them. When it leaves them out, they are estimated from `duty` and the shop's tax rate.
- `taxed` overrides whether a kind is taxed at this shop, such as `{ "service": true }`. `offers` lists the kinds the shop sells; missing means all. `taxShipping` and `staleDays` override the settings for this shop.

```json
{
  "name": "Front brakes",
  "added": "2026-11-28",
  "shops": ["rockauto", "valley-toyota", "overseas-parts"],
  "shipping": { "overseas-parts": 35 },
  "columns": [ { "id": "name-code", "name": "Part Name Code", "type": "text", "at": 1 } ],
  "sections": [
    { "name": "Brakes", "parts": [
      { "id": "k3f9", "name": "Disc, front", "partNumber": "43512-60151", "qty": 2,
        "fields": { "name-code": "43512" }, "notes": "",
        "prices": { "rockauto": { "price": 87.32, "seen": "2026-12-09", "days": 3, "url": "https://..." },
                    "valley-toyota": { "price": 99.5 },
                    "overseas-parts": { "price": 61.0, "duties": 3.2, "taxes": 3.3 } } }
    ]}
  ]
}
```

Orders sit in `orders.json`, by id, so one order can cover parts in several projects. Each item names its project as `<group>/<project>`:

```json
{
  "o1": { "shop": "rockauto", "date": "2026-12-10", "order": "W-1001", "tracking": "1Z999AA10123456784",
          "items": [ { "project": "tacoma/front-brakes", "part": "k3f9", "qty": 2, "price": 87.32, "expected": "2026-12-15" } ],
          "shipping": 9.95, "tax": 15.89, "fees": 0, "total": 200.48 }
}
```

- `term`: what the project calls its rows, such as `"Item"` or `"Task"`, in the singular. Missing means the settings' `term`, else Part. The app shows it in section counts, the search, the add row and the order form, and makes the plural itself.
- `sectionTerm`: what the project calls its sections, such as `"Room"`, in the singular. Missing means the settings' `sectionTerm`, else Section. The app shows it on the add button and in the section tools.
- `added`: the day the project was created. The app sets it; set it too when you create a project. The Projects page shows when the file last changed from the file itself.
- `shops` lists the project's shop columns, in order. Each must exist in `shops.json`.
- `shipping[shop]`: the shipping the owner expects to pay that shop for this project's order. The owner sets it with **Estimate shipping** in that shop's menu.
- `columns`: the project's own columns, which the app calls fields, such as Part Name Code for Toyota and Lexus parts. Each has an `id` (lowercase letters, digits and dashes), a `name`, a `type` and `at`. Types: `text`, `number`, `date` (`YYYY-MM-DD`), `link` (a URL) and `check` (Yes/No). `at` is the column's zero-based place in the table: Name is 0, then Part Number, Qty, all the shop columns as one place, Spent, Remaining and Expected By, with custom columns placed among them (`columnOrder` in `lib/partfolio.mjs`). `at` starts at 1, and a number past the end puts the column last.
- Part `id`: a short random base36 id, unique in the project. `name` is the Name column. `fields[column id]` holds the part's custom column values; a Yes/No column stores only `true`, and an empty value is left out. A part has no date of its own: once it is ordered, its Expected By is its order item's `expected` (`expectedBy`).
- `kind`: the row's kind id from `settings.json`. Missing means Part.
- `pin`: a shop id the owner wants this row bought from, even when another shop is cheaper. It counts only while that shop is one of the project's shops and has a price for the row; otherwise the row goes to its cheapest shop, and `validate` warns. Missing means the cheapest shop.
- `qty` is a whole number. 0 means not buying: the row stays visible as an alternative, such as a kit versus separate parts, and gets no best price.
- `prices[shop]`: the current price of one listing before tax, with no history, `url` for the listing, and `seen`, the day it was last set or confirmed (`YYYY-MM-DD`), and `days`, how many days the shop says it takes to arrive (a whole number, optional). The app sets `seen` on every save; when you set a price for the owner, set `seen` to today. A listing is one unit unless `pack` (a whole number of 2 or more) says the shop sells a set, such as a pair of shocks for one price. The row then needs `ceil(qty / pack)` listings. At an international shop, `duties` and `taxes` are per listing. The app takes them as the shop's checkout shows them for the row and divides by the number of listings.

The plan is simple on purpose:

- A row is taxed at a shop when the shop's `taxed` says so for the row's kind, or else when the kind is `taxed`.
- Landed listing cost: domestic is `price * (1 + rate)`, or just `price` when the row isn't taxed there. International is `price + duties + taxes`, where missing duties are `price * duty` and missing taxes are `price * rate` (0 when the row isn't taxed there).
- A row's cost at a shop: landed listing cost times the listings the row needs (`qty`, or `ceil(qty / pack)` for a set).
- Best for a row: the shop with the lowest row cost. A tie goes to the first shop in `shops`. A row whose `pin` names one of the project's shops with a price there gets that shop instead, even when another is cheaper. Rows with `qty` 0, no price, or already ordered get no best.
- A section's total: its rows' best amounts, before shipping, plus its ordered rows at their order prices (`qty * price`) (`sections` in the plan).
- What a shop's column shows in the app: what this project's orders there cost (`ordered` in the plan, an order shared with other projects counted by its share) plus what is left to buy there.
- A shop's total: its best amounts plus the project's `shipping` for that shop when it has any, plus `shipping * rate` when the shop taxes shipping. Remaining is the sum of shop totals.
- Orders: an order item's `qty` counts listings and `price` is per listing; an item bought as a set carries the same `pack`. A part in any order counts as ordered and leaves remaining. A project's Spent is the sum of its orders' totals; for an order that also covers other projects, it is the project's own items plus its share of the order's shipping, tax and fees, shared out by item cost (`projectOrders` in `lib/partfolio.mjs`). Order ids are unique across `orders.json`. Older versions kept orders in `project.json`; the app moves them into `orders.json` when it opens, and `validate` warns until then. A shop can have any number of orders, each with the parts it covered. `tracking` holds one or more tracking numbers separated by spaces; the app links each to its carrier (`lib/tracking.mjs`). `created` is when the order was entered (an ISO time the app sets), so orders placed the same day keep their order. Each item's `expected` is the date that part should arrive (Expected By); the order has no date of its own. When a new order is recorded, each part starts at the order date plus its price's `days`. Each item's `received` is the date that part arrived; an item without one is still on its way (`receivedOn`). Setting one received date for a whole order in the app writes it on every item. Older versions kept `expected` on parts and on orders, and `received` on orders; the app moves them onto the items when it opens (a part's own date wins), drops dates on parts not ordered, and `validate` warns until then. A part is late when its Expected By date has passed and it hasn't been received (`delivery`, `orderDelivery`).

## Journal

`journal.md` entries start with `## YYYY-MM-DD: topic`. Add one only when the owner asks, or when the owner made a decision worth recording. Never edit earlier entries.

## Keep personal data out of this repo

This repo is private for now, but it is built to be shared later. Personal information never goes in it: names, emails, street addresses, ZIP codes, VINs, accounts, the owner's groups and projects, or the shops near them. All of that belongs in `data/`. Use the fictional data in `example/` for docs, tests and examples.

Git hooks in `.githooks/` check every commit, commit message and push for personal data, using the real values in `data/` and patterns such as emails, VINs and tokens. A GitHub check repeats this on every push.

- After cloning, run `git config core.hooksPath .githooks`. `npm test` fails until you do.
- Never skip or disable the hooks (`--no-verify`, changing `core.hooksPath`). Claude Code refuses those commands here. If a hook blocks you, remove the private value. If the value is fictional, add it to `.privacy-allow`.
- Commit with a GitHub no-reply email address.
- Leave co-author trailers out of commit messages, here and in `data/`. The hooks refuse them in this repo.

## For developers

Planned work and the decisions behind it are in `BACKLOG.md`. Keep it current when the owner adds an idea or decides something about one.

Keep `README.md` short: what Partfolio is, how to start, and links. How each feature works goes in `docs/guide.md`.

All business logic is pure, in `lib/partfolio.mjs`: validation and the buy plan. `lib/records.mjs` turns a folder of files into records with versioned, validated reads and writes, and `lib/api.mjs` is the JSON API over them. Neither touches the disk or the network. They run in two places:

- The local app: `lib/store.mjs` gives the records the disk, and `lib/server.mjs` answers the API over HTTP. Back up is `lib/backup.mjs`.
- The web app on GitHub Pages, built with `VITE_HOSTED=1`: `app/src/github.js` gives the records a copy of the owner's private GitHub repo kept in the browser, and `app/src/api.js` answers the API in the page. Back up commits the browser's changes to GitHub. The owner connects with a fine-grained token limited to that one repo, which stays in the browser. A file changed both in the browser and on GitHub merges field by field (`lib/merge.mjs`), the newer edit winning where both changed the same field.

The web app's demo opens the files in `demo/`, built into the page (`app/src/sample.js`), and keeps its changes in the browser with no GitHub behind it (`createCopy` in `app/src/github.js`). `demo/` holds one of the owner's real projects, published with their consent, with its order number and tracking replaced, plus a fictional Christmas list. It is public, so it must pass the same privacy check, and `npm test` checks that it validates with no warnings.

The page's Content-Security-Policy lets it talk only to its own origin and `api.github.com`. Links in the data must be `http` or `https` (`isWebUrl`).

The browser app is React with Mantine (`@mantine/core`, `hooks`, `modals`, `notifications`) and Tabler icons, in plain JavaScript with JSX under `app/src`. It imports the plan from `lib/partfolio.mjs`, so the grid and the CLI always agree. Vite builds it into `app/dist`, which the server serves. `partfolio ui` builds it first when `app/dist` is missing or older than the source. An icon inside a grid cell, such as a date's clear button or the note button, shows only while the pointer is on that cell or the keyboard is in it, never for the whole row. Icons that tell the owner something is there, such as a part's notes or a price's link, stay visible. Open every dialog through `app/src/Dialog.jsx`: a `page` dialog for anything page-like, a `form` dialog for a short task, each with an `icon` beside its title. A popup tied to a cell, such as a price, gets the same title from `PopupTitle`. They share two widths on a wide screen and become sheets from the bottom on a phone; a test fails on a Modal or Drawer opened anywhere else. Don't cap the width of text or inputs; let content flow until the owner calls something out. Use Mantine components and theme props before adding CSS; `app/src/styles.css` holds only the window layout, sticky table parts and cell states. Keep the `data-*` attributes; `test/ui-smoke.mjs` finds things by them.

```sh
npm install         # once, and after package.json changes
npm run dev         # live-reloading app; run `npm start` alongside it for the API
npm run dev:web     # live-reloading web app, which uses a GitHub repo instead of the API
npm run preview:web # the web app built as published, at http://localhost:4173
npm run tunnel      # opens dev:web to a phone, with live reload; setup in tools/tunnel.mjs
npm run build       # app/src to app/dist
npm test            # logic, store, CLI and privacy tests; no browser needed
npm run test:ui     # builds, then drives the app in headless Chrome
npm run test:github # the web app's GitHub sync against a throwaway repo (PARTFOLIO_SANDBOX, GITHUB_TOKEN)
```

Every push to `main` runs the tests and publishes the web app (`.github/workflows/pages.yml`). Changing a file format changes it for every web app user at once, so keep old files valid or upgrade them on load.
