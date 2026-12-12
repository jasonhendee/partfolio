# Backlog

Ideas the owner wants to keep in sight, with the decisions made so far. Nothing here is started unless it says so. Use the fictional data in `example/` for any examples here, never the owner's own groups or projects.

## 1. Public demo

Try Partfolio on the live web app with no GitHub setup.

- Seeded from a sample project. The owner picks one with real-world part numbers and prices, and it goes through the same privacy check as the rest of this repo.
- Each device keeps its own copy in browser storage and can reset it from the app.
- The demo explains plainly why to connect a private data repo even though the demo works: the demo's data lives only in that browser and can vanish.

## 2. Shop quote and order export

- A printable quote of one shop's unordered parts: part numbers, quantities, prices and the expected total. It starts from the shop's menu, like Record an order.
- The same format for what was ordered from a shop, for records.

## 3. Item types for headings

A heading (a group in the files) can be a type of thing, such as a vehicle, with fields common to that type, such as year, make, model and VIN. VINs and other identifiers are personal data, so they live only in `data/`.

## 4. Move parts to another project

Select rows, ordered or not, and move them out to a new or existing project. This tidies up a project once the work is done, and it is the groundwork for sharing projects (item 5).

**Decided: orders move out of projects into their own file.**

- Orders live in one app-wide `orders.json`, and each order item points at a project and a part. One order can then cover parts in any number of projects, which also matches how the owner buys: one cart often covers several projects.
- A project's Spent is the sum of its own items in orders, with each order's shipping, tax and fees shared out by item cost. The Orders list in a project shows every order that touches it, and says when an order also covers other projects.
- Old files are upgraded on load: orders move out of `project.json` into `orders.json`, keeping their ids. Old web app users get the same upgrade, so the format change is safe for everyone at once (see AGENTS.md).

Still to work out:

- The selection UI on desktop and on phones.
- Whether moving a section moves the whole section, or only its rows.
- How Back up and validation handle an order whose project or part was deleted.

## 5. Share projects publicly

Publish a project as a starting point for others, such as a suspension overhaul for a given truck, so another owner can import it and adapt it.

**Decided:**

- **Where:** in this public repo, in a folder of shared projects that people can browse and search from the web app, then import with one click.
- **What rides along:** names, part numbers, quantities, sections, kinds, custom columns and notes. Prices ride too, each with the date it was seen (see below).
- **Shops:** the project's shop columns and the shops' settings (name, website, international, duty, tax, what they sell) come along. When the importing owner already has a matching shop, the app offers to merge it with their own instead of adding a copy.
- **What never rides:** orders, tracking numbers, what was ordered, expected dates and anything personal. Notes are shown in a preview before publishing, since a note can hold personal details, and the owner can drop any of them.
- **Slices:** first, import from the repo's shared projects. Later, an export that anyone can use to publish a project, which needs review so nothing personal or abusive lands in the repo.

Journals are not shared. A journal is `journal.md` beside `project.json`: dated notes that an AI agent writes when the owner asks, or when the owner made a decision worth recording. The app doesn't show it today.

### Price seen-on dates

Each price records the day it was last set or confirmed, as `seen` (`YYYY-MM-DD`).

- The app sets it whenever a price is saved, including when the owner saves the same price again to confirm it is still current. The owner never types it.
- The price form shows it, such as "seen 3 months ago", and the grid can mark prices older than a few months so they get checked before ordering.
- Shared projects carry it, so an importer can tell a fresh price from an old one.
- Older prices with no date show nothing until they are next saved.
