# QR self-ordering

Each café has **one QR code**, the same on every table. Guests scan it, tap
their table number, browse the live menu, order, and follow their order until
it's served. The guest app is built to be easy for anyone to use: big text and
buttons, three plain steps (table → choose → send), English and Amharic.
QR orders use the same pipeline as waiter orders: same queue, same order
numbers, same printing, same settlement.

Print the cards from Dashboard › Settings › QR ordering › "Print table cards".
"Make a new QR code" there replaces the code everywhere at once, for example if
the link was shared outside the café. Tables guests can pick are managed under
Dashboard › Tables ("Guests can choose this table").

**The guest page's look** — Dashboard › Settings › QR ordering › "Your guest
page": upload the café's logo, set the name guests see ("Welcome to …") and a
welcome message, with a live phone preview. Pictures are shrunk in the browser
before upload and served to phones from `branch_images` (migration 0020).

**The guest menu** — Dashboard › Menu & stock › Guest menu: every dish as guests
see it. Add a photo (tap or drop a picture), write a description, switch
"Show on guest menu" off to hide a dish from the QR menu only (staff can still
sell it), switch "Available today" off to stop selling it everywhere, and star
dishes to recommend them (they show first, with a badge). Names and prices stay
on the Menu page.

Because the code is shared, the table is the guest's own choice: someone holding
the link could pick any table. Every QR order is paid before it exists, so a
prank order costs the prankster; if the link spreads anyway, make a new code.

Old per-table cards (`/t/<token>`, from before the café-wide code) still work:
they open the café's page with that table already picked.

## Waiters and tables

Each table can have an assigned waiter (Dashboard › Tables › edit a table ›
"Waiter for this table"). A QR order for that table belongs to that waiter:
their name is on the kitchen/barista tickets, the till and web cashier alerts
and the order; it appears in their own orders; and their waiter app shows
only their tables' QR orders and guest requests (plus tables with no waiter,
so nothing is missed). A table with no waiter shows "No waiter assigned"
everywhere so staff know to pick it up.

## Run it locally

Needs Node 22, Docker, and pnpm 9 (`npx -y pnpm@9.15.9` works without a global install).

```bash
# 1. A throwaway Postgres (never point this at a real database)
docker run --name qr-test-pg -e POSTGRES_PASSWORD=test -p 5433:5432 -d postgres:16
docker exec qr-test-pg psql -U postgres -c "CREATE DATABASE qr_cafe_dev;"

# 2. Backend
cd backend
cp .env.example .env        # then set DATABASE_URL=postgresql://postgres:test@localhost:5433/qr_cafe_dev
                            # and WEB_ORIGIN=http://localhost:3100,http://<your-LAN-IP>:3100
pnpm install
npx drizzle-kit push        # fresh dev DB from the current schema
pnpm init-db                # super admin
pnpm db:seed-qr-demo        # demo café, staff, menu, tables + QR links (printed)
pnpm build && node dist/src/main.js          # http://localhost:5000

# 3. Web (owner dashboard, cashier, waiter, guest app)
cd ../web
pnpm install --config.node-linker=hoisted     # hoisted: avoids Windows path-length errors in OneDrive
pnpm build && pnpm start -p 3100 -H 0.0.0.0   # http://localhost:3100
```

`pnpm db:seed-qr-demo` prints the café's guest link (`/c/<token>`) and the logins:

| Who | Where | Sign in |
| --- | --- | --- |
| Owner | `/login` | `owner` / `owner123` |
| Cashier | `/cashier` | setup code `BUNADEMO2026`, then Selam / `cashier123` |
| Waiter | `/waiter` | setup code `BUNADEMO2026`, then Dawit / PIN `1234` |

To try it on a phone, open `http://<your-LAN-IP>:3100/c/<token>` (the IP must
be in `WEB_ORIGIN`). For printed cards to work on phones, open the dashboard
from that same address (or set `NEXT_PUBLIC_GUEST_BASE_URL` / `GUEST_BASE_URL`).

## Deploying

1. **Run migrations 0017 to 0021 on the real database:** `pnpm db:migrate` in `backend/`.
   The server does **not** migrate on start (the call in `db.module.ts` is
   commented out). Try it on a copy first.
2. Backend env: `WEB_ORIGIN` (the guest app's public origin(s)), `GUEST_BASE_URL`
   (address printed in QR codes), `TRUST_PROXY=1` behind a reverse proxy (the
   rate limiter keys on client IPs). Let the proxy gzip responses.
3. Web env: `NEXT_PUBLIC_API_URL` (browser → API), `INTERNAL_API_URL` (web
   server → API, for the server-rendered welcome screen), and optionally
   `NEXT_PUBLIC_GUEST_BASE_URL`.
4. Turn it on per branch: Dashboard › Settings › QR ordering. It's **off** by default.
5. Rebuild and roll out the desktop POS (printing changes are in the app).

Security change shipped with this (M9): requests without a device token or JWT
are refused, except sign-in, enrollment, health and the guest API.
`LEGACY_UNAUTHENTICATED_TENANT=true` restores the old behaviour in an emergency.

## Tests

```bash
cd backend && pnpm test     # needs the qr-test-pg container; uses its own qr_e2e database
```

## Guests pay online first (Chapa / EthSwitch)

QR ordering is **always pay-first**; there is no "pay at the counter". Guests
check their order, tap "Pay" (choosing Chapa or EthSwitch when both are on),
pay on the gateway's page and come back to their order. **Nothing is ordered
until the payment succeeds**: the priced cart waits on the payment attempt
(`payment_intents.checkout`), and the order is created — paid, open for the
kitchen, `meta.paid_online` — exactly once, when the payment is confirmed:

- by the gateway's notice (Chapa webhook / callback, EthSwitch callback),
- by the guest coming back to the page, or
- by the background check (`CheckoutReconciler`, every 20 s), so a guest who
  paid and closed the page still gets their order. A payment confirmed after
  we gave up on it (30 min) still becomes its order.

Every notice only says *which* payment to look at: the outcome always comes
from asking the gateway with our own keys, and a gateway reporting less than
the total never counts. The same basket paid twice makes one order; the extra
payment is flagged `needs_refund` (`reason: "paid_twice"`). The API refuses
orders and added items that skip paying (`409 pay_first`).

**Printing:** a paid order goes straight to the printers (header "QR ORDER ·
Table N" and "PAID ONLINE"). No cashier accepts or confirms anything; the old
"A cashier accepts each order first" and "Print QR orders automatically"
settings are gone.

**Cashiers** see these orders on their own **Customer orders** page (web
cashier header, POS sidebar): what was ordered, for which table, and where it
stands, with no prices or money. They are kept off the Waiters pages
(`exclude_source=qr`). The money shows to the owner under Customer payments.

### Setting up the gateways (platform admin)

Dashboard › Platform › **Online payments** (`/dashboard/payment-gateways`):

- **Chapa**: the secret key (`CHASECK_TEST-…` for test payments,
  `CHASECK-…` for live) and, optionally, the webhook secret hash.
- **EthSwitch**: the gateway API address, merchant API username and password
  from EthSwitch, and optionally the callback checksum key. The adapter uses the
  gateway's e-commerce REST API (`register.do` / `getOrderStatusExtended.do`,
  amounts in cents, currency 230); confirm the details against EthSwitch's
  merchant documentation when you get your account.
- **Payment notices address**: the API's public address (e.g.
  `https://api.mycafe.et/api`). The page then shows the webhook/callback URL
  to give Chapa or EthSwitch.

"Test connection" checks the saved keys. Keys are stored encrypted
(AES-256-GCM, keyed by `SETTINGS_ENCRYPTION_KEY`, else `JWT_SECRET`) and never
shown again; changing that secret means entering the keys again. Every change
is in Activity history, without the keys.

**Pay at the counter (testing only).** The same page has a "Pay at the
counter" switch, off by default. When on, guests can choose it next to the
online gateways: the order goes in straight away, unpaid (`meta.pay_at_counter`,
"PAY AT COUNTER" on the ticket), prints like any QR order, and the cashier
collects at the Till. Switch it off before going live.

Until a gateway (or the counter switch) is on, guests can't order from their
phones (the guest page says so). Outside production, the **test gateway**
(`mock.provider.ts`, page `/pay/test/<ref>`) is offered instead, as long as no
real gateway is on; on a live server it only exists with
`ALLOW_MOCK_PAYMENTS=true`. No money moves on it.

## Hands-on checklist: real printers and POS

Automated tests cover the server and the print-job logic, but not physical
printers. Run this once in the café before going live.

**Setup**
1. Install the new POS build on the till and sign in as the cashier.
2. In the POS, go to Printer settings: barista section → barista printer, kitchen section → kitchen printer.
   Leave one section (e.g. Juice) with no printer.
3. In the web dashboard, open Settings › QR ordering:
   - Turn on "Let guests order from their phone".
   - Check that the Juice section shows the "no printer, so its orders will print on the main printer" warning.
4. Press "Print a test QR ticket" for each section. Check that each test page
   comes out of the right printer, and that Juice prints on the main printer.

**Normal order**

5. Assign a waiter to a table (Tables › edit › "Waiter for this table"). Print a card (Settings › QR ordering › Print table cards). Scan it with a phone on the café Wi-Fi and tap that table's number.
6. Order one coffee with the note "No sugar" and one food item with "Extra spicy".
7. Check each ticket:
   - The coffee prints **only** on the barista printer and the food **only** on the kitchen printer, each **once**.
   - Each ticket's header shows "QR ORDER · Table N", "Waiter: <the table's waiter>" and the order number.
   - The notes print in bold.
8. On the phone, the tracker moves to "In the kitchen" within a few seconds.
9. On the web cashier, the order shows "QR · Table N" and "Waiter: <name> · ordered by QR". The "Not printed yet" badge disappears.
   In the waiter app, signed in as that waiter, the order is under "My tables · QR orders". Repeat with a table that has no waiter: tickets say "Waiter: not assigned" and the screens show "No waiter assigned".

**Ordering more**

10. On the phone, press "Order more", add one coffee and pay. It is a new order with its own number and prints on its own.

**Guest requests**

11. Press "Call waiter", then "Ask for the bill". Both alerts appear with a chime on the POS, the web cashier and the waiter app.
12. Press "On it" on one screen. The alert clears on the others.

**Payment**

13. Every ticket says "PAID ONLINE"; there is nothing to collect at the till. On the web cashier and the POS, open **Customer orders**: the order is there with its items and status and no prices. It is not on the Waiters page.

**Printer failure**

14. Unplug the kitchen printer (or take the paper out) and place another drink + food order.
15. The barista ticket prints. The POS shows the print-failure banner for the order. The phone stays on "Order sent".
16. Plug the printer back in. Within a few seconds **only the kitchen ticket** prints. The barista ticket is **not** printed again.

**Offline POS**

17. Turn the POS off and place a QR order. The web cashier shows it with "Not printed yet".
18. Turn the POS on. The order prints once.

**Amharic**

19. Switch the guest app to አማርኛ, place an order with an Amharic note (e.g. ያለ ስኳር), and check that the note prints legibly.

**Paying and leaving**

20. Pay for an order and close the phone's browser before it comes back. Within about 20 seconds the order appears and prints anyway, once.
