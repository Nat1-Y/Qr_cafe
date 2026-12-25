# Amharic in QR Café

Every screen opens in Amharic. An **English** button (and **አማርኛ** back)
switches language, and each device remembers its choice in the `qr_lang`
cookie (web) or local storage (till).

## How it works

- The English text in the code is the key. Word lists map English → Amharic.
  **Edit them in `shared/i18n/am/*.ts`** and run `node scripts/sync-shared.mjs`:
  that copies them into `web/lib/i18n/am/` and `app/src/i18n/am/` (the copies
  are generated; don't edit them). `server.ts` holds the server's error
  messages. Words only the till uses are in `app/src/i18n/am/till.ts`. Each
  app's `am/index.ts` lists the lists it loads.
- The engine (`shared/i18n/engine.ts`) and the React parts
  (`shared/i18n/react/`: JSX runtime, `translate-props`, `dates`) are shared
  the same way.
- Web and till use a custom JSX runtime (`jsxImportSource`). Any plain text
  child and the text props (placeholder, title, label, aria-label…) are looked
  up automatically, so `<Button>Save</Button>` needs no code change. Just add
  `"Save": "አስቀምጥ"` to a word list.
- Text with values inside uses holes: `t("Table {n}", { n })` with the entry
  `"Table {n}": "ጠረጴዛ {n}"`. One or many: `tn(n, "{n} order", "{n} orders")`.
  Amharic word order often differs, so never glue a sentence together from
  pieces (`${n} item${n > 1 ? "s" : ""}` can't be translated).
- Ready-made text with values (a toast built with `${…}`, a printed ticket
  line) is matched against the `{hole}` keys. A key that is mostly holes, like
  `"{amount} to {merchant}"`, only matches when the holes hold values
  (numbers, names, dates), never pieces of an English sentence.
- Toasts: import `toast` from `@/lib/i18n/toast` (web, sonner) or
  `@/i18n/toast` (till, react-hot-toast).
- Dates: in Amharic, `toLocaleDateString` / `toLocaleString` calls with
  "en-GB", "en-US" or no locale show Amharic month names (ዲሴም 14 2026). Times
  always use the 24-hour clock (19:41): ጥዋት/ከሰዓት would be read as Ethiopian
  time.
- Printed tickets and receipts on the till are drawn as pictures with an
  Ethiopic font (`utils/receiptImage.ts`), so every line goes through the word
  lists just before it is drawn.
- Server messages stay English in the API. `friendlyError()` and the screens
  translate them through the same lists.
- Telegram has its own words in `backend/src/modules/telegram/telegram-text.ts`
  (en and am). Every new chat starts in Amharic; /language switches it.
- Missing entries just show English. `node scripts/i18n/coverage.mjs web` (or
  `app`) lists the English text that has no Amharic yet.
- An element with `data-no-translate` (or `translate="no"`) is left alone. Use
  it for names people typed, such as menu items or staff names.

## How to write it

Write it the way staff talk in a café in Addis, never word for word from
English. Read the Amharic out loud: if a waiter would not say it, rewrite it.

- Keep it short. Buttons get one or two words.
- **Buttons** use the plain command form: አስቀምጥ, ጨምር, ሰርዝ, ፈልግ.
- **Sentences to the reader** use the polite form, which is the same for men
  and women: እባክዎ እንደገና ይሞክሩ, ማናጀርዎን ይጠይቁ. Never ህ/ሽ forms.
- Use the loanwords people really use. Don't invent formal words.
- Numbers stay as 0–9. Money is "ብር": `{amount} ብር`.
- Keep `{holes}` exactly as they are in the English key.

## Glossary

| English | Amharic | Notes |
|---|---|---|
| order / orders | ኦርደር / ኦርደሮች | not ትዕዛዝ |
| menu | ሜኑ | not ምናሌ |
| menu item | የሜኑ አይነት | "items" on a menu: አይነቶች |
| stock item (store) | እቃ | |
| was in store (before sales) | የነበረ | Items sold cards: የነበረ − የተሸጠ = ቀሪ |
| left (after sales) | ቀሪ | |
| category | ምድብ | |
| table | ጠረጴዛ | |
| bill | ቢል | |
| receipt | ደረሰኝ | |
| kitchen ticket | ቲኬት | the printed slip for the kitchen or bar |
| printer | ፕሪንተር | |
| order tablet | የኦርደር ታብሌት | the tablet in the kitchen or bar |
| till (the desktop app) | ካሽ | |
| new version (app update) | አዲስ ቨርዥን | "update" as a verb: አዘምን |
| send updates (sync) | ለውጦችን ላክ | |
| cashier | ካሸር | |
| waiter | ዌይተር | |
| owner | ባለቤት | |
| manager | ማናጀር | |
| storekeeper | ስቶር ኪፐር | |
| buyer / purchaser | ገዢ | |
| control person (takes the cash at closing) | ኮንትሮል | not ገንዘብ ተቀባይ: that is easy to mix up with ካሸር |
| cash in | ካሽ ገቢ | |
| staff / staff member | ሰራተኞች / ሰራተኛ | |
| store / stock | ስቶር / ክምችት | "in stock" = ያለ, "out of stock" = አልቋል |
| kitchen / bar | ኩሽና / ባር | |
| customer / guest | ደንበኛ | |
| branch | ቅርንጫፍ | |
| business | ቢዝነስ | |
| payment / pay / paid | ክፍያ / ክፈል / ተከፍሏል | |
| unpaid | ያልተከፈለ | |
| cash | ካሽ | |
| bank transfer | ባንክ ትራንስፈር | |
| debt, sale on credit | ዱቤ | person owes = ዕዳ አለበት |
| sales | ሽያጭ | |
| profit / cost / expense | ትርፍ / ወጪ / ወጪ | |
| price | ዋጋ | |
| total | ድምር | |
| amount (of money) | መጠን | "how much" = ስንት |
| quantity | ብዛት | |
| discount | ቅናሽ | |
| VAT | ቫት | |
| report | ሪፖርት | |
| shift | ፈረቃ | |
| start work / end work | ስራ ጀምር / ስራ ጨርስ | |
| PIN | ፒን | |
| sign in / sign out | ግባ / ውጣ | |
| settings | ሴቲንግ | |
| home | መነሻ | |
| dashboard | ዳሽቦርድ | |
| save / cancel / delete | አስቀምጥ / ተው / አጥፋ | cancel an order = ኦርደር ሰርዝ |
| edit / add / remove | አስተካክል / ጨምር / አስወግድ | |
| search / filter | ፈልግ / ለይ | |
| close / back / next | ዝጋ / ተመለስ / ቀጥል | |
| confirm / approve / reject | አረጋግጥ / አጽድቅ / አትቀበል | |
| send back | መልስ | |
| print | ፕሪንት | |
| loading… | እየጫነ ነው… | |
| pending / ready / served | በመጠበቅ ላይ / ደርሷል / ቀርቧል | |
| cancelled | ተሰርዟል | |
| takeaway / dine in | ቴክአዌይ / እዚሁ | |
| today / yesterday | ዛሬ / ትላንት | |
| this week / this month | ይህ ሳምንት / ይህ ወር | |
| supplier | አቅራቢ | |
| request | ጥያቄ | |
| warning / fine | ማስጠንቀቂያ / ቅጣት | |
| alerts | ማሳወቂያዎች | |
| housekeeping / cleaning | ጽዳት | |
| housekeeper | ሃውስኪፐር | |
| supervisor | ሱፐርቫይዘር | |
| tip | ቲፕ | |
