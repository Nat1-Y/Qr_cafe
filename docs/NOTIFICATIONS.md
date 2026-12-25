# Alerts (the bell) and Telegram

Every signed-in person has a bell in the web app: the owner dashboard header,
the cashier home and the waiter home. A new alert rings and vibrates the phone. Each device can switch these off under the bell's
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

## When the web app is closed (phone alerts)

Every bell alert also goes to the person's phones with Web Push, so the phone
shows it while the web app is closed. New QR orders and "Call waiter" / "Ask
for the bill" go to the branch's cashiers and the table's own waiter (these are
not kept in the bell).

- **Turning it on:** each person, once per phone: bell → **Turn on** → Allow.
  The bell's settings have the switch and "Send a test to this phone". On
  iPhone the app must first be added to the Home Screen and opened from there.
- **No internet on the phone:** nothing can arrive at that moment. The phone
  maker's service keeps the alert and shows it when the phone is online again:
  guest calls for 10 minutes, transfer problems 30 minutes, QR orders 1 hour,
  everything else 3 days (`keepMinutes`).
- **Signing out** stops alerts on that phone. A shared phone belongs to the
  last person who signed in. Switched-off staff get nothing.
- **App open:** the service worker asks the open page first. If the page rings
  by itself, the phone stays quiet (Safari always shows it; Apple requires it).
- **Code:** `backend/src/modules/web-push` (keys, phones, sending),
  `web/lib/notify/phone-alerts.ts`, `web/public/sw.js`. Table
  `web_push_devices` (migration 0035).
- **Nothing to set up.** The server makes its own keys the first time and keeps
  them encrypted in `platform_settings`. If JWT_SECRET (or
  SETTINGS_ENCRYPTION_KEY) changes, it makes new ones and each phone signs up
  again the next time the web app is opened there. Optional: `WEB_PUSH_CONTACT`
  (`mailto:…` or https address) tells Google/Apple/Mozilla who to contact.
- The server must reach Google, Apple, Mozilla and Microsoft push services on
  port 443. The website must be on https.

Order tablets (docs/ORDER_TABLETS.md): new orders and added items go to the people
of that tablet (`screen_order`, kept 1 hour). "Ready" goes to the order's waiter, or
to the cashiers when it has none (`order_ready`, kept 30 minutes).

## What sends what

| Event | In the app | Telegram alert |
|---|---|---|
| Buying request / buy order / return sent for approval | People who can approve (owner, admin, F&B manager) | `buying` |
| It was approved, sent back or rejected | The person who asked | `buying` (their own chat) |
| A request was approved | Buyers | — |
| A buy order was sent to the supplier | Storekeeper, buyer, managers | — |
| Goods late (after the expected day, or 3 days with none) | Buyers and whoever made the order | `buying` (one daily list) |
| A place that is not clean was sent, passed on or sent back (Housekeeping → Photos) | The person it is for | — |
| A place was cleaned | Whoever sent it or passed it on | — |
| Cleaning jobs not done at the check time (week jobs on Sunday) | Managers, supervisors and housekeepers | `housekeeping` |
| A guest's transfer check failed twice | Cashiers, admin, the table's waiter | `transfer_check` (staff group) |
| Daily profit at report time | Owner, only when low | `profit` (every day, loud when low) |
| Someone owing for 30+ days, or above the debt limit | Owner, once per person | `debts` |
| A warning or fine was written for a staff member | That person | — |
| Store request sent, approved, sent back, bought or received | The next person who has something to do | — |

The times and limits are on Settings › Telegram: "Check the cleaning list at"
(default 21:00), "Profit target" (default 10%) and "Debt limit" (default
off). The daily profit uses the report time; debts are checked at opening time.
