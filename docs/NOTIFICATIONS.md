# Alerts (the bell) and Telegram

Every signed-in person has a bell in the web app: the owner dashboard header,
the cashier home and the waiter home. A new alert rings, reads itself out
loud and vibrates the phone. Each device can switch these off under the bell's
settings button (saved in that browser).

## How it works

- `notifications` table (migration 0032): one row per person, with a `key`
  that is unique per person, so the same alert never reaches someone twice.
- `NotificationsWatcher` (backend `modules/notifications`) runs every 30 s
  (`NOTIFY_TICK_MS`, 0 = off) over every branch and writes alerts. Most of
  them also go to Telegram through `TelegramSender` (alert ids below).
- `NotificationsGateway`, socket.io namespace `/notifications`: the browser
  connects with its sign-in token and joins only its own room. When the socket
  is down the web app asks `GET /api/notifications` every 30 s.
- `GET /api/notifications` (newest 40), `POST /api/notifications/read`
  (`{ ids }`, or `{}` for all). A till with no signed-in person gets 401.
- Web: `lib/notify/alert-sound.ts` (loud bell chime and strong vibrate for about 4 s, a tap stops it; no voice; per-device
  settings), `lib/notify/use-notifications.ts` (list, socket, poll),
  `components/notify/notification-bell.tsx`. QR orders and "call waiter" on
  the cashier and waiter screens ring and vibrate the same way.

## What sends what

| Event | In the app | Telegram alert |
|---|---|---|
| Buying request / buy order / return sent for approval | People who can approve (owner, admin, F&B manager) | `buying` |
| It was approved, sent back or rejected | The person who asked | `buying` (their own chat) |
| A request was approved | Buyers | — |
| A buy order was sent to the supplier | Storekeeper, buyer, managers | — |
| Goods late (after the expected day, or 3 days with none) | Buyers and whoever made the order | `buying` (one daily list) |
| Cleaning jobs not done at the check time (week jobs on Sunday) | Managers and cleaners | `housekeeping` |
| A guest's transfer check failed twice | Cashiers, admin, the table's waiter | `transfer_check` (staff group) |
| Daily profit at report time | Owner, only when low | `profit` (every day, loud when low) |
| Someone owing for 30+ days, or above the debt limit | Owner, once per person | `debts` |
| A warning or fine was written for a staff member | That person | — |

The times and limits are on Settings › Telegram: "Check the cleaning list at"
(default 21:00), "Profit target" (default 10%) and "Debt limit" (default
off). The daily profit uses the report time; debts are checked at opening time.
