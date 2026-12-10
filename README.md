<img src="assets/icon.svg" width="64" height="64" alt="">

# Garage

Garage is a parts list that works like a spreadsheet. Each project has parts down the side and one column per store with that store's price. Garage picks the cheapest way to buy everything, counting sales tax, import fees and shipping, and keeps track of what you have ordered. It works for anything with parts: a truck, a mower, a 3D printer.

## Run it

1. Install [Node.js](https://nodejs.org) (the LTS version).
2. Download this repo: green **Code** button, then **Download ZIP**, and unzip it.
3. Double-click **Start Garage.command** (Mac) or **Start Garage.bat** (Windows). On a Mac, if it says it can't verify the developer, right-click the file and choose **Open**.

Garage opens in your browser and saves to the `data` folder. Keep the small window open while you use it. To look around with made-up data first, run `node bin/garage.mjs ui --data example`.

## Use it

1. On **Vendors**, set your home sales tax rate and add the stores you buy from.
2. Add a thing, such as your truck, then a project, such as "Front brakes".
3. In the project, add vendor columns and sections. Type parts into the last row of a section. Click a price cell to enter a price, an import fee or a link.
4. The cheapest store for each part is highlighted green. The totals under each column are what that store's order should cost.
5. When a store's checkout shows real shipping and tax, click **Cart totals** and enter them. When you buy, click **Mark ordered**.

Use the **...** menu on a row to park it (keep it, but leave it out, such as a kit you might buy instead) or pin it to one store.

## With an AI assistant

Open this folder in an assistant such as Claude Code. It reads [AGENTS.md](AGENTS.md), so it can answer questions about your projects and run the plan. It only changes your files when you ask it to. For example:

- "Which store gets most of my front brakes order, and why?"
- "Add Amayama's price of $61 plus $12 fees for the front discs."

## For developers

```sh
node bin/garage.mjs --help
npm test
npm run test:ui
```

See [AGENTS.md](AGENTS.md) for the file formats and how the code is laid out. The buy plan tries every combination of stores and picks the cheapest total.
