# Order tablets (kitchen and bar)

A business can get its orders on a tablet instead of a printed ticket.

## Set-up

1. **Platform admin** → Businesses → the business → "Where orders go" →
   **Printer + tablet** (the other choice is **Printer only**). A place can mix
   both: only the sections the owner puts on a tablet go to it, every other
   section still prints.
2. **Owner or manager** → Settings → Order tablets. For each kitchen or bar: a
   name, its menu sections, and the people who use it (role **Tablet**; the old
   Kitchen and Barista roles became Tablet in migration 0040). A person
   is on one tablet only. Sections on no tablet still print.
3. **On the tablet**: scan the person's sign-in QR, type the PIN. It opens
   `/kitchen` and stays signed in for a year (tied to that tablet). Tap to
   start, then turn on "Alerts when the app is closed" in the tablet settings.

A Tablet person sees only their tablet: no dashboard page, no menu, store or
money (`role-pages.ts` sends them to `/kitchen`; the role has no permissions).

Each tablet has **How long a new order stays**: Always (until Ready), or 10 s,
30 s, 1, 2 or 5 min. With a time set, a new order rings, says who sent it, shows
for that time and then leaves the tablet (`hide_after` on the tablet section).
When the waiter adds items, the order comes back for that time with only the new
items. Their time is read from `order_item_additions`, because more of the same
dish only makes the old row's number bigger.

Menu, recipes and stock work exactly as before.

## Where things are kept (no new tables)

- `businesses.meta.order_screen` ("tablet" or "printer") and `order_screen_since`
- `system_settings` key `order_screens`, per branch: the tablet sections. `since`
  is when a section came to its tablet; older orders stay off it.
- `orders.meta.screens[<tablet id>]`: started, ready, and how many of each dish
  were made. Dishes are counted by dish + note, not by row, so one more of the
  same dish comes back as new and an edited order stays ready.
- `orders.meta.on_paper`: dishes a till printed because it had no internet.

Code: `backend/src/modules/screens`, `web/lib/screens.ts`,
`web/components/kitchen`.

## No internet

- **Tablet**: the page and the last orders open from the tablet itself
  (`keepForOffline` and `public/sw.js`, only for `/kitchen`). Taps are kept and
  sent later. A tap carries what was on the card, so a late "Ready" never covers
  food that was added after it.
- **Till**: it prints no ticket for a tablet section once the order is on the
  server. If the order does not get there within 8 seconds it prints on paper,
  and says so when it syncs, so the tablet does not ask for the same food again.
  This needs a till version with this change; older tills print as before *and*
  the tablet shows the order.
- QR orders a cashier must accept reach the tablet only after that.
