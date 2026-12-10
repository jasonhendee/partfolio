# Garage: agent guide

Garage replaces a parts spreadsheet. Each project is a grid: parts down the side, one column per vendor with that vendor's unit price, and a buy plan that picks the cheapest way to buy everything once tax, fees and shipping count. It works for anything with parts: a truck, a mower, a 3D printer. The app calls each of these a "thing". The owner edits in the browser app. You read the files and talk the project through with the owner.

## What you may do

- Read the project, its journal and the vendors. Answer questions. Look things up when asked.
- Add, change or remove parts, prices, vendors, carts or orders **only when the owner asks for that change in this conversation**. Put suggestions in your reply instead. Write them in `journal.md` only if the owner asks.
- Never work out totals, tax, shipping or the vendor split by hand. Run `node bin/garage.mjs plan <thing>/<project>`.
- After any edit, run `node bin/garage.mjs validate` and fix every error.
- The app reloads files when the owner returns to its window, so keep the formats below exact.

## Commands

Run from the repo root.

```sh
node bin/garage.mjs list                               # things and projects
node bin/garage.mjs plan tacoma/front-end-refresh      # the buy plan; add --json for data
node bin/garage.mjs validate                           # exits 1 on errors
node bin/garage.mjs                                    # open the app
```

`--data DIR` or `GARAGE_DATA` points at another garage. Try `--data example`.

## Files

The garage lives in `data/`. It is its own private git repo, ignored by this one. The owner may edit it elsewhere, so pull in `data/` before you start, and commit and push inside `data/` after an edit the owner asked for.

```
data/
  garage.json                      { "currency": "USD", "homeTaxRate": 0.091 }
  vendors.json                     { "<vendor-id>": { "name", "url"?, "tax", "shipping"?, "freeShippingOver"?, "notes"? } }
  <thing>/subject.json             { "name": "Workshop 3D printer", "notes"? }
  <thing>/<project>/project.json   the grid (below)
  <thing>/<project>/journal.md     dated notes (append only)
```

Folder names and ids are lowercase letters, digits and dashes.

Vendor `tax` is one of:

- a number from 0 to 1: that vendor's rate. Use the combined rate at the store for local pickup. 0 means no tax.
- `"home"`: the garage's `homeTaxRate`. Use it for marketplaces and online stores that collect the buyer's state tax.
- missing: unknown. Plans estimate it at the home rate and warn.

```json
{
  "name": "Front brakes",
  "vendors": ["rockauto", "valley-toyota", "amayama"],
  "sections": [
    { "name": "Brakes", "parts": [
      { "id": "k3f9", "name": "Disc, front", "partNumber": "43512-60151", "qty": 2,
        "parked": false, "pin": null, "notes": "",
        "prices": { "rockauto": { "price": 87.32, "url": "https://..." },
                    "amayama": { "price": 61.0, "fees": 12.0 } } }
    ]}
  ],
  "carts": { "amayama": { "items": { "k3f9": 2 }, "shipping": 38.5, "tax": 0, "fees": 14.1, "asOf": "2026-12-10" } },
  "orders": [ { "id": "o1", "vendor": "rockauto", "date": "2026-12-10", "order": "W-1001",
                "items": [ { "part": "k3f9", "qty": 2, "price": 87.32 } ],
                "shipping": 9.95, "tax": 15.89, "fees": 0, "total": 200.48 } ]
}
```

- `vendors` lists the project's vendor columns, in order. Each must exist in `vendors.json`.
- Part `id`: a short random base36 id, unique in the project. `qty` is a whole number.
- `prices[vendor]`: the current unit price before tax, with no history. `fees` is the optional per-unit duty or import fee. `url` is the listing.
- `parked: true` keeps a row visible but out of the plan, for alternatives such as a kit versus separate parts.
- `pin`: a vendor id that forces the row to that vendor.
- `carts[vendor]`: amounts the owner read off a store's checkout for exactly `items`. The plan uses them while its cart for that vendor has exactly those items and quantities. Otherwise they are stale and the plan estimates.
- `orders`: placed orders. A part in any order counts as ordered and leaves the plan. Spent is the sum of order totals.

Tax applies to item prices only, never to shipping or fees.

## Journal

`journal.md` entries start with `## YYYY-MM-DD: topic`. Add one only when the owner asks, or when the owner made a decision worth recording. Never edit earlier entries.

## Keep personal data out of this repo

This repo is private for now, but it is built to be shared later. Personal information never goes in it: names, emails, street addresses, ZIP codes, VINs, accounts, the owner's things and projects, or the stores near them. All of that belongs in `data/`. Use the fictional garage in `example/` for docs, tests and examples.

Git hooks in `.githooks/` check every commit, commit message and push for personal data, using the real values in `data/` and patterns such as emails, VINs and tokens. A GitHub check repeats this on every push.

- After cloning, run `git config core.hooksPath .githooks`. `npm test` fails until you do.
- Never skip or disable the hooks (`--no-verify`, changing `core.hooksPath`). Claude Code refuses those commands here. If a hook blocks you, remove the private value. If the value is fictional, add it to `.privacy-allow`.
- Commit with a GitHub no-reply email address.

## For developers

All business logic is pure, in `lib/garage.mjs`: validation and the buy plan. All storage sits behind `createStore()` in `lib/store.mjs`, which the CLI and the server use, and the browser app talks only to the server's JSON API (`lib/server.mjs`). A hosted version would swap in a store with the same methods and leave the rest alone.

```sh
npm test            # logic, store, CLI and privacy tests
npm run test:ui     # drives the app in headless Chrome
```
