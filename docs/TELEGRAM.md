# Telegram alerts

Owners, managers and staff get alerts and sales reports on Telegram. One bot
(owned by the platform) serves every business.

## 1. Make the bot (platform admin, once)

1. In Telegram, open **@BotFather** and send `/newbot`.
2. Give it a name (for example "QR Café") and a username that ends in `bot`.
3. BotFather sends a **token** (looks like `123456789:AAH…`).
4. In the dashboard, sign in at `/admin` → **Platform › Telegram bot** → paste the
   token → **Save** → **Test connection**.
5. Optional but recommended: send BotFather `/setprivacy`, pick the bot,
   choose **Enable**. The bot then only sees commands in groups, not the chat.

The token is stored encrypted (like payment keys) and never shown again.
On a server set up by hand, `TELEGRAM_BOT_TOKEN` works too; the dashboard's
token wins when both are set.

### How Telegram reaches the server

- **With a public https address** (Platform › Online payments › "Payment
  notices address", for example `https://qrcafe.example.com/api`): Telegram
  calls `…/api/public/telegram/webhook`. Each call carries a secret only
  Telegram knows; anything else is refused.
- **Without one** (a café running the system on its own Wi-Fi): the server
  asks Telegram for new messages every few seconds. Nothing to set up.

It switches by itself when the address or token changes. Only **one server**
may use a bot at a time.

## 2. Connect people and groups (owner)

**Settings › Telegram**:

| What | Who gets it | How |
| --- | --- | --- |
| **Your Telegram** | The owner (every branch) or a manager (their branch) | "Connect my Telegram" → scan the QR or tap "Open Telegram" → **Start** |
| **Staff group** | The café's waiters and cashiers | "Add to a group" → pick the Telegram group |
| **Kitchen and bar groups** | The kitchen / bar | "Add a kitchen or bar group" → pick the group → choose its sections (for example only Food) |

Links work once and expire after one hour. Floor staff (waiters, cashiers,
kitchen) can't connect a personal chat; they use the groups.

## 3. What is sent

| Alert | To | When |
| --- | --- | --- |
| Daily sales report | People | At the report time (default 22:00). A time after midnight reports the day before. |
| Weekly summary | People | Monday at opening time: last week vs the week before. |
| Cancelled orders | People | One order cancelled for ≥ the limit (default 500 ETB), or one person cancels ≥ N (default 3) in a day. |
| Low stock | People | An item drops below its warning level (once per item per day, during opening hours). |
| New expenses | People | An expense ≥ the limit (default 1,000 ETB). |
| Till offline / back | People | A till is quiet for 30 minutes during opening hours, and when it is back. |
| Requests to approve | Owner only | A till asks to clear its data. **Approve / Reject** buttons work from Telegram. |
| Every order (record) | Owner only (on by default; switch off per chat) | Each order the moment it reaches the server, from the waiter app, the web, a QR guest or a till's sync (cancelled ones too): branch, table, waiter, time, each item with its price, total. Items added later get their own message with who added them. The bot never deletes these, so the record stays after an order is cancelled or deleted in the app (Settings › Data management, a till's "clear data"). A send Telegram refused is tried again on the next check (once a minute). |
| New QR orders | Staff group (people: off by default) | A guest's paid QR order. |
| Call waiter / bill | Staff group | With an **"I'm going"** button that also clears the request on the staff screens. |
| Orders waiting too long | Off by default | Only useful if staff mark orders as served. |
| What to make | Kitchen groups | New orders and added items from phones / QR, for the group's sections. |

People only get what their role may see in the dashboard (reports, stock,
expenses, devices…), checked again at every send. Sales numbers never go to
groups. Every alert is sent once, even after restarts or repeated till syncs.

**Bot commands** (in a person's own chat): `/today`, `/yesterday`, `/week`,
`/month`, `/branches`, `/stock`, `/open`, `/language`, `/help`, `/stop`.
A group admin can type `/stop` in a group.

Messages are in English or Amharic (chosen per chat; Amharic dates use the
Ethiopian calendar). The Amharic text is in
`backend/src/modules/telegram/telegram-text.ts`; have a native speaker check it.

## 4. For developers

- Code: `backend/src/modules/telegram/` — `telegram-core.module.ts` (sending,
  used by the orders gateway) and `telegram.module.ts` (bot, scheduler,
  webhook, dashboard API).
- Tables (migration `0027_telegram`): `telegram_links`, `telegram_link_codes`,
  `telegram_sent` (the "sent once" log, cleared after 45 days).
- Live alerts come from `OrdersGateway` (new order, items added, call waiter).
- The owner's order record is `telegram-order-log.service.ts`: sent live from
  `OrdersGateway` (`notifyNewOrder`, `notifyItemsAdded`, and
  `notifyOrdersArrived` for a till's sync), and `TelegramWatcher` resends
  anything from the last 20 minutes that Telegram did not take. Each chat's
  copy is claimed in `telegram_sent` (`olog:<order>:<chat>`,
  `oadd:<addition>:<chat>`) only after Telegram accepted it.
  Everything that arrives through till sync or depends on time is checked by
  `TelegramWatcher` once a minute (`TELEGRAM_TICK_MS`, 0 = off).
- Tests: `backend/test/telegram.e2e.spec.ts` runs against a fake Telegram
  (`TELEGRAM_API_BASE`), and `telegram-unit.spec.ts`.
