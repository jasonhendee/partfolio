# Using Partfolio

## Trying the demo

On the web app, **Try the demo** opens two sample lists with no GitHub account: repairs and upgrades for a Lexus GX 470, and a Christmas list that calls each row a Gift and each section a Person. Everything works as it does with your own repo, except backing up. A banner says it's a demo. **Reset demo** puts the samples back the way they started, and **Connect your own repo** leaves the demo. The demo's changes stay only in that browser and can vanish whenever it clears its storage.

## Shops and settings

In **Settings** (the gear at the top right), set your home sales tax rate. You can also say whether shops charge tax on shipping, and list the kinds of row you buy, such as parts and services, each taxed or not.

On **Shops**, add the shops you buy from. Set **Ships from** to **International** for a shop that ships from abroad, and give it a duty rate. A shop's **Edit** dialog covers the rest: its tax, tax on shipping, which kinds it sells and taxes, and when its prices count as old.

## Projects

On **Projects**, click **+ Project**, name it, such as "Front brakes", and say what it is for, such as your truck. Projects for the same truck are listed together. The page shows when each project was added and last changed. To delete a project, open the **⋮** menu at the end of its row.

Inside a project, click its name to rename it, or the switcher beside it to jump to any other project.

## Parts and prices

Add shop columns and sections, then type parts into the last row of a section.

- **Prices:** click a price cell, or press Enter on it, to enter a price and a link. When you save or press Escape, the cell keeps the focus, so the arrow keys move on to the next one. If a shop sells a set, such as a pair of shocks for one price, enter the set's size in **Sold as a set of**; Partfolio compares it with shops that sell single units. **Arrives in** is how many days the shop says it takes to come, such as 1 for next-day delivery. Point at a row's **Best Remaining** to see it.
- **International shops:** Partfolio estimates duties and taxes from the shop's rates, marked **est.** Paste the amounts from your cart to check them.
- **Fields:** click **Fields** to track more about each part, such as a part name code: text, number, date, link or Yes/No. There you can also say what the project calls its rows and the groups they sit in, such as Items grouped by Room instead of Parts grouped by Section. **Settings** sets these words for every project that doesn't choose its own. The list at the bottom shows the grid's columns in order.
- **Kinds:** a row can be a service, a fee or anything else, not only a part. Pick a row's kind from its **⋮** menu.
- **Alternatives:** set a part's quantity to 0 to keep it in the list without buying it, such as a kit you might buy instead.
- **Moving rows:** drag a part by the handle at the left of its row, or drop it into another section. The arrows beside a section's name, which show when you point at it, move the whole section. To move a shop column, drag its header left or right; on a phone, drag a shop by its handle in a part's sheet.
- **Collapsing:** click a section's row to collapse or expand it (click its name to rename it), or the arrow beside **Name** for all of them.
- **Search:** the search box finds parts by name, part number, section or any of your own fields. Dashes and spaces don't matter, so 4851060121 finds 48510-60121.
- **Showing some rows:** click **Needed**, **Ordered** or **Received** in the legend above the grid to show only those rows. Pick more than one to show each kind; click a picked one again to drop it. With none picked, every row shows. On a phone, the chips sit behind the filter button beside the search, which counts how many you've picked. This browser remembers your picks for every project. Needed rows are the ones still to buy, priced or not yet, with their best price in yellow.
- **Notes:** point at a part's name and click the note icon to add notes. **Remove** clears them.
- **Editing:** clicking into a text or number field selects what's in it, ready to copy or type over.

## Old prices

Each price remembers the day you last saved it. A clock marks prices you haven't checked in 90 days; change that or turn it off in **Settings**, or give a shop its own number of days. The price form asks whether an old price is still current. To confirm many at once, use **Prices still current** in a shop's menu, or click the old-price count beside the legend.

## Totals and orders

The cheapest shop for each part is highlighted yellow, and the **Best Remaining** column shows what the part costs there. The **Total** row stays at the bottom of the grid as you scroll. A shop's total is what that shop comes to for this project: what you've ordered there plus what's still to buy. Point at it to see the shop's name, the split between ordered and still to buy once you have orders there, and the total. **Best Remaining** is what's still to buy and **Spent** is what you've paid. Point at any total to see its parts, tax, duties and shipping, and choose **Estimate shipping** in a shop's **⋮** menu to add the shipping you expect to pay. Each section's heading shows what its parts come to: those still to buy at their best prices, and those ordered at what you paid for them, before shipping. The heading also says how much is still to buy, such as **$5,500.00 ($1,200.00 remaining)**.

When you buy, click **Record order** in a part's price, which saves the price as you typed it first, so you can enter what you paid and order in one go. Or use the row's **⋮** menu, or **Record order at** in a part's sheet on a phone, to order it from its cheapest shop, or choose **Record an order** in a shop's **⋮** menu. The order starts with that part and every part cheapest at that shop ticked; parts priced there but cheaper elsewhere are listed unticked. Tick a section's name to take all of its parts; a shop can have several orders. Add tracking numbers and Partfolio links each to its carrier. **Expected** is the day the parts should arrive. It starts at the order date plus each price's **Arrives in** days. If parts will come on different days, tick **Different days** under it and give each part its own day, such as for a backorder. Each ticked part always shows its **Expected** and **Received** dates in two columns. A date the whole order shares is shown there to read, and you change it in its box at the top; with **Different days**, you change each part's date in its column. Only ordered parts have an Expected By date; change one on its row or in its order.

When an order arrives, open it and pick the day under **Received**. If its parts came on different days, tick **Different days** under it and give each part its own day. Either way, each part keeps its own date, and each part on the order's card shows the day it came, or the day it should. A part's tag says **ordered**, **late** once its Expected By date has passed, or **received**, and Expected By shows the day it came, in green. The colors keep one meaning each: yellow is the best price, violet is ordered, orange is late and green is received. Orders still on their way sit at the top of the Orders list, by the first day their parts should arrive, then in the order you placed them. A card shows a span, such as **Expected Dec 12 – 13**, when its parts are due on different days. Received orders fold away under **Received** at the bottom; click it to see them. The search at the top finds orders by their parts, the same way the grid's search does. Each part still on its way counts by its own Expected By date, so a card turns orange whenever one of its parts is late, such as **1 late, rest expected Dec 18**. Clicking a part's **ordered** tag, or its price at the shop it was bought from, opens its order. Its prices at other shops stay editable, for a return or a reorder. The **Orders** button lists every order; click one to open it. **Show orders** in a shop's **⋮** menu opens the list on just that shop's orders, and the shop picker at the top switches back to all of them. **Delete order** is at the bottom of an open order.

While parts are on their way, a truck button sits in the top bar, from every project. When some are due today or late, it counts them. Click it to open **Arriving**, which lists them by order, under each shop and its tracking numbers, late ones first. Parts due later are under **On the way**, in case they come early; click it to fold them away. The search at the top finds parts by name, part number, project, shop, order number or tracking. Tick the parts that came, set **Received on** (today unless you change it), and click **Check in**; both stay at the bottom while you scroll. A late part you forgot to check in can get the day it really came.

## Saving, undo and backup

Every change saves the moment you make it: to your browser on the web, or to the `data` folder on your computer. Press **Cmd+Z** (Ctrl+Z on Windows) to undo, and **Cmd+Shift+Z** to redo.

On your computer, if your `data` folder is a git repo with a GitHub remote, a **Back up** button appears whenever something is not on GitHub yet. Click it to commit and push. If GitHub has changes made elsewhere, Back up takes them in first. If they clash with yours, it tells you and keeps your changes.

Partfolio also backs up on its own once you stop editing for 2 minutes, and when you leave the app, so a burst of edits becomes one commit and your other devices see it. Until then the button says **Back up now** in gray; it turns orange only if a back up fails. Change the wait, or turn it off, under **Back up** in **Settings**. On the web, Partfolio also checks GitHub every minute while it is in front, for edits from another device.

When the same file changed on two devices, Partfolio merges them field by field: a part added on each device keeps both, and an edit to a price on one and a quantity on the other keeps both. Where both changed the same thing, the newer edit wins. Only a change it can't merge, such as a project deleted on one device and edited on the other, asks you which to keep.
