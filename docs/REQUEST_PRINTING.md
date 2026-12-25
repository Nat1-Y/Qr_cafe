# Request printing

Item requests and purchase requests come out on a printer the owner picks.

## For the owner

Settings → **Request printing**. Item requests: tap a store, then its printer. For the other papers, tap a printer:

| Paper | When it prints |
|---|---|
| Item requests, one printer per store | by itself, when one is sent (and when it is fixed and sent again), on the printer of the store that **gives** the items |
| Purchase requests | by itself, the same way |
| History and item lists | when someone taps **Print list** |

"No printer" turns it off. The Print buttons still work then: they open the normal print window on that phone or computer.

Print buttons are on every request card, in History & report (one request, or everything on the screen) and in each store (its items and amounts). People can print only what they can see. Prices are never on these papers.

## Items sold (owner)

Daily work → Items sold → **Print**. Pick the days, section and item on the page first; the paper shows the same. Then tap one of the café's printers (any till's). A café with no till printer yet gets the normal print window instead. The last printer is remembered.

It is the cashier's Items sold paper: item, how many, birr, a total per section, **paid items only**. An order paid for one section counts for that section only. When nothing on the page is paid yet, the paper lists what is not paid and says "Not paid yet". Items are listed under their section on the menu now, like the page. This paper has money on it, so only the owner can print it.

## What it needs

The printer must be on a computer with the till app **0.4.37 or newer**, open and with someone signed in. The till tells the server which printers it has. If it is closed, papers wait and come out when it opens; after 24 hours they are not printed any more.

## How it works

- `shared/print/paper.ts`: the paper as plain data. The server makes it (`store-requests/request-papers.ts`), the till draws it (`app/src/utils/receipt/request-paper.ts`) and the web shows it (`web/lib/request-print.ts`).
- `store-requests/request-printer.service.ts`: the owner's choice (`system_settings` key `request_printers`; `stores` in it is store id → printer) and the waiting papers (table `request_prints`, migration 0044).
- `shared/reports/items-sold.ts`: adds up what was sold, the same for the cashier's till and the owner's print. The till draws both with `app/src/utils/receipt/items-sold-blocks.ts`.
- `app/src/hooks/useRequestPapers.ts`: the till sends its printer names, takes its papers (at once over the socket, or every 15 s), prints, and answers. A failed print is tried again.
