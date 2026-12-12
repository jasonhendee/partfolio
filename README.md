<img src="assets/partfolio.svg" width="64" height="64" alt="">

# Partfolio

Partfolio is a parts list that works like a spreadsheet. Each project has parts down the side and one column per shop with that shop's price. A shop is anywhere you pay for parts or services: a dealer, a website, a machine shop. For each part, Partfolio highlights the cheapest shop once sales tax, or an overseas shop's duties and taxes, are counted. It totals each shop's column with its shipping and keeps track of what you have ordered. It works for anything with parts: a truck, a mower, a 3D printer.

## Open it on the web

Go to **https://jasonhendee.github.io/partfolio/** on any computer, phone or tablet. There is nothing to install, and you always get the latest version.

Your lists live in a private repo in your own free GitHub account, and only you can see them. The page walks you through the setup:

1. Make a free GitHub account, if you don't have one.
2. Make a private repo for your lists. Do this once.
3. Make a key for each device you use. The key opens that one repo and nothing else, and it stays on that device. Never send it to anyone.
4. Paste your repo name and the key into the page.

Changes save in your browser right away. Click **Back up** to send them to GitHub, so your other devices get them. The button turns orange after an hour and red after a day, so you don't forget. Partfolio has no server of its own, and your lists only ever go between your browser and GitHub. On an iPhone or iPad, add Partfolio to your Home Screen: Safari may clear a website's saved data after a week without a visit.

## Run it on your computer

1. Install [Node.js](https://nodejs.org) (the LTS version).
2. Download this repo: green **Code** button, then **Download ZIP**, and unzip it.
3. Double-click **Start Partfolio.command** (Mac) or **Start Partfolio.bat** (Windows). On a Mac, if it says it can't verify the developer, right-click the file and choose **Open**.

The first start downloads what Partfolio needs, which takes a minute. Partfolio then opens in your browser and saves to the `data` folder. Keep the small window open while you use it. To look around with made-up data first, run `npm install`, then `node bin/partfolio.mjs ui --data example`. To use the same lists as the web app, clone your lists repo into the `data` folder.

## Use it

1. In **Settings** (the gear at the top right), set your home sales tax rate. On **Shops**, add the shops you buy from, and set **Ships from** to **International** for a shop that ships from abroad.
2. On **Projects**, click **+ Project**, name it, such as "Front brakes", and say what it is for, such as your truck. Projects for the same truck are listed together.
3. In the project, add shop columns and sections. Type parts into the last row of a section. Click **Fields** to track more about each part, such as a part name code for Toyota parts: text, number, date, link or Yes/No, each shown after whichever column you choose. Click the arrow beside a section to collapse it, or the one beside **Name** to collapse or expand them all; each browser remembers this per project. Click a price cell to enter a price and a link. If a shop sells a set, such as a pair of shocks for one price, enter the set's price and its size in **Sold as a set of**; Partfolio compares it with shops that sell single units. For an international shop, give the shop its duty rate and Partfolio estimates duties and taxes, marked **est.**; paste the amounts from your cart to check them.
4. The cheapest shop for each part is highlighted green, and the **Best** column shows what that part costs there. The totals at the top of each shop column are what that shop's order should cost. Click **Totals** to see the parts, tax, duties and shipping in each, and choose **Estimate shipping** in a shop's **...** menu to add the shipping you expect to pay it.
5. When you buy, open the **...** menu on that shop's column and choose **Record an order**. Tick the parts in that order; a shop can have several orders. Add tracking numbers and Partfolio links each to its carrier. The **Orders** button lists every order, where you can edit or delete one.

Set a part's quantity to 0 to keep it in the list without buying it, such as a kit you might buy instead.

A row can be a service, a fee or anything else, not only a part. Add kinds in **Settings** and say whether each is taxed, then pick a row's kind from its **...** menu. A shop's **Edit** dialog says which kinds it sells and taxes, and whether it taxes shipping.

Drag a part by the handle at the left of its row to reorder it, or drop it into another section. Use the arrows beside a section's name to move the whole section up or down.

The Projects page shows when each project was added and last changed. To delete a project, open the **...** menu at the end of its row.

Every change saves the moment you make it: to your browser on the web, or to the `data` folder on your computer. Press **Cmd+Z** (Ctrl+Z on Windows) to undo the last change, and **Cmd+Shift+Z** to redo it.

On your computer, if your `data` folder is a git repo with a GitHub remote, a **Back up** button appears at the top right whenever something is not on GitHub yet. Click it to commit and push. It shows **Backed up** when GitHub has everything. If GitHub has changes made elsewhere, Back up takes them in first. If they clash with yours, it tells you and keeps your changes.

## With an AI assistant

On the web, open the **...** menu and choose **Use your own AI agent** for the steps. On your computer, open this folder in an assistant such as Claude Code. It reads [AGENTS.md](AGENTS.md), so it can answer questions about your projects and run the plan. It only changes your files when you ask it to. For example:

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
