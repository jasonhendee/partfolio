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

**Done: orders have their own file.** Orders live in `orders.json`, and each item names its project, so one order can cover parts in several projects. A project's Spent counts its own items plus its share of the order's shipping, tax and fees, by item cost, and its Orders list says when an order also covers other projects. Older data is moved over when the app opens. Deleting a project takes its items out of orders, and `validate` warns about an item whose project or part is gone.

Still to work out:

- The selection UI on desktop and on phones.
- Whether moving a section moves the whole section, or only its rows.

## 5. Share projects publicly

Publish a project as a starting point for others, such as a suspension overhaul for a given truck, so another owner can import it and adapt it.

**Decided:**

- **Where:** in this public repo, in a folder of shared projects that people can browse and search from the web app, then import with one click.
- **What rides along:** names, part numbers, quantities, sections, kinds, custom columns and notes. Prices ride too, each with the day it was seen (`seen`), so an importer can tell a fresh price from an old one.
- **Shops:** the project's shop columns and the shops' settings (name, website, international, duty, tax, what they sell) come along. When the importing owner already has a matching shop, the app offers to merge it with their own instead of adding a copy.
- **What never rides:** orders, tracking numbers, what was ordered, expected and received dates, and anything personal. Notes are shown in a preview before publishing, since a note can hold personal details, and the owner can drop any of them.
- **Slices:** first, import from the repo's shared projects. Later, an export that anyone can use to publish a project, which needs review so nothing personal or abusive lands in the repo.

Journals are not shared. A journal is `journal.md` beside `project.json`: dated notes that an AI agent writes when the owner asks, or when the owner made a decision worth recording. The app doesn't show it today.

## 6. Merge clashes in the local app

The web app merges a file changed in two places field by field (`lib/merge.mjs`). The local app still takes in GitHub's changes with `git pull --rebase`, so a clash there needs an agent to merge. It could use the same merge.

## 7. Chrome on iPad keeps a stale layout after rotating

On an iPad Mini (about 744 wide in portrait, 1133 in landscape), Chrome keeps the width the page loaded at: loaded in portrait, landscape shows the phone layout in the left two thirds of the screen; loaded in landscape, portrait stays on the desktop layout. Reloading doesn't always help. Safari switches layouts correctly, and Chrome's zoom and desktop-site settings make no difference, so the app's breakpoint (767) is behaving.

Still to work out:

- Whether rewriting the viewport meta tag on rotation (`orientationchange` or `resize`) makes Chrome lay the page out again. Test it on the iPad through `npm run tunnel` before shipping.
- If not, whether to read the width from `visualViewport` or `screen` instead of the CSS media query for the phone layout.
