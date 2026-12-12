# Using Partfolio

## Shops and settings

In **Settings** (the gear at the top right), set your home sales tax rate. You can also say whether shops charge tax on shipping, and list the kinds of row you buy, such as parts and services, each taxed or not.

On **Shops**, add the shops you buy from. Set **Ships from** to **International** for a shop that ships from abroad, and give it a duty rate. A shop's **Edit** dialog covers the rest: its tax, tax on shipping, which kinds it sells and taxes, and when its prices count as old.

## Projects

On **Projects**, click **+ Project**, name it, such as "Front brakes", and say what it is for, such as your truck. Projects for the same truck are listed together. The page shows when each project was added and last changed. To delete a project, open the **⋮** menu at the end of its row.

Inside a project, click its name to rename it, or the switcher beside it to jump to any other project.

## Parts and prices

Add shop columns and sections, then type parts into the last row of a section.

- **Prices:** click a price cell to enter a price and a link. If a shop sells a set, such as a pair of shocks for one price, enter the set's size in **Sold as a set of**; Partfolio compares it with shops that sell single units.
- **International shops:** Partfolio estimates duties and taxes from the shop's rates, marked **est.** Paste the amounts from your cart to check them.
- **Fields:** click **Fields** to track more about each part, such as a part name code: text, number, date, link or Yes/No.
- **Kinds:** a row can be a service, a fee or anything else, not only a part. Pick a row's kind from its **⋮** menu.
- **Alternatives:** set a part's quantity to 0 to keep it in the list without buying it, such as a kit you might buy instead.
- **Moving rows:** drag a part by the handle at the left of its row, or drop it into another section. The arrows beside a section's name move the whole section.
- **Collapsing:** click the arrow beside a section to collapse it, or the one beside **Name** for all of them.

## Old prices

Each price remembers the day you last saved it. A clock marks prices you haven't checked in 90 days; change that or turn it off in **Settings**, or give a shop its own number of days. The price form asks whether an old price is still current. To confirm many at once, use **Prices still current** in a shop's menu, or click the old-price count beside the legend.

## Totals and orders

The cheapest shop for each part is highlighted green, and the **Best** column shows what the part costs there. The totals at the top of each shop column are what that shop's order should cost. Click **Totals** to see the parts, tax, duties and shipping in each, and choose **Estimate shipping** in a shop's **⋮** menu to add the shipping you expect to pay.

When you buy, choose **Record an order** in that shop's **⋮** menu and tick the parts in it; a shop can have several orders. Add tracking numbers and Partfolio links each to its carrier. The **Orders** button lists every order, where you can edit or delete one.

## Saving, undo and backup

Every change saves the moment you make it: to your browser on the web, or to the `data` folder on your computer. Press **Cmd+Z** (Ctrl+Z on Windows) to undo, and **Cmd+Shift+Z** to redo.

On your computer, if your `data` folder is a git repo with a GitHub remote, a **Back up** button appears whenever something is not on GitHub yet. Click it to commit and push. If GitHub has changes made elsewhere, Back up takes them in first. If they clash with yours, it tells you and keeps your changes.
