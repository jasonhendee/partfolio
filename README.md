<img src="assets/partfolio.svg" width="64" height="64" alt="">

# Partfolio

Partfolio is a parts list that works like a spreadsheet. Each project has parts down the side and one column per shop with that shop's price. A shop is anywhere you pay for parts or services: a dealer, a website, a machine shop. For each part, Partfolio highlights the cheapest shop once sales tax, or an overseas shop's duties and taxes, are counted. It totals each shop's column with its shipping and keeps track of what you have ordered. It works for anything with parts: a truck, a mower, a 3D printer.

## Open it on the web

Go to **https://jasonhendee.github.io/partfolio/** on any computer, phone or tablet. There is nothing to install, and you always get the latest version.

To look around first, click **Try the demo**. It needs no account and opens two sample lists, a car's repairs and a Christmas list. The demo keeps its changes only in that browser, where they can vanish, so connect your own repo for lists you want to keep.

Your lists live in a private repo in your own free GitHub account, and only you can see them. The page walks you through the setup:

1. Make a free GitHub account, if you don't have one.
2. Make a private repo for your lists. Do this once.
3. Make a key for each device you use. The key opens that one repo and nothing else, and it stays on that device. Never send it to anyone.
4. Paste your repo name and the key into the page.

Changes save in your browser right away, and Partfolio backs them up to GitHub on its own once you stop editing for a couple of minutes, so your other devices get them. **Back up now** sends them sooner, and the button turns red if a back up fails. Partfolio has no server of its own, and your lists only ever go between your browser and GitHub. On an iPhone or iPad, add Partfolio to your Home Screen: Safari may clear a website's saved data after a week without a visit.

## Run it on your computer

1. Install [Node.js](https://nodejs.org) (the LTS version).
2. Download this repo: green **Code** button, then **Download ZIP**, and unzip it.
3. Double-click **Start Partfolio.command** (Mac) or **Start Partfolio.bat** (Windows). On a Mac, if it says it can't verify the developer, right-click the file and choose **Open**.

The first start downloads what Partfolio needs, which takes a minute. Partfolio then opens in your browser and saves to the `data` folder. Keep the small window open while you use it. To look around with made-up data first, run `npm install`, then `node bin/partfolio.mjs ui --data example`. To use the same lists as the web app, clone your lists repo into the `data` folder.

## Use it

1. In **Settings** (the gear at the top right), set your home sales tax rate. On **Shops**, add the shops you buy from.
2. On **Projects**, click **+ Project** and say what it is for, such as your truck.
3. Add shop columns and sections, type in your parts, and click a price cell to enter a price.
4. The cheapest shop for each part is highlighted yellow, and each shop column totals what that order should cost.
5. When you buy, choose **Record an order** in that shop's **⋮** menu.

Every change saves right away, and **Cmd+Z** (Ctrl+Z on Windows) undoes it. The [guide](docs/guide.md) covers the rest: international shops, kinds of row, old prices, orders and backups.

## With an AI assistant

On the web, open the **⋮** menu and choose **Use your own AI agent** for the steps. On your computer, open this folder in an assistant such as Claude Code. It reads [AGENTS.md](AGENTS.md), so it can answer questions about your projects and run the plan. It only changes your files when you ask it to. For example:

- "Which shop gets most of my front brakes order, and why?"
- "Add Overseas Parts' price of $61 with $3.20 duties and $3.30 taxes for the front discs."

## For developers

```sh
npm install
node bin/partfolio.mjs --help
npm test
npm run test:ui
```

The browser app is React with the Mantine component library, built by Vite. Every push to `main` runs the tests and publishes the web app to GitHub Pages (`.github/workflows/pages.yml`). See [AGENTS.md](AGENTS.md) for the file formats and how the code is laid out. Each row's best shop is simply the lowest landed unit cost; there is no search across shop combinations.
