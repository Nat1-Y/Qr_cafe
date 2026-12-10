# Branding

QR Café has two kinds of branding.

**The platform: NYT Software Solutions.** Everyone sees this before signing in, at `/login` (owners) and `/admin` (platform admins). Platform admins always see it too. The logo's navy is `#032551` and its blue is `#107CE2`. The screens wear that blue light (see "The look" below). The logo files are `web/public/brand/nyt-logo.png` (the full logo) and `nyt-mark.png` (just the NYT letters). The app icons and favicon are made from the mark. Names and colours are in `web/lib/brand.ts`.

**The till app's icon is NYT too** (since 0.4.7): the icon a cashier sees after downloading and installing it (desktop shortcut, taskbar, Start menu, Android and iOS). The sources are in `app/icon-source/`. After changing them, run `icon-source/build.sh` from `app/` (needs ImageMagick).

**App updates in the till** (the App updates page and the "new version ready" pop-up) always wear NYT's own look: the NYT logo on a navy-to-blue banner, "QR Café by NYT Software Solutions" and nyttechnology.com, whichever business the till belongs to.

**Inside the till (since 0.4.8)** the name and logo follow the business. Before a device is set up for a branch, the till shows the NYT mark and "QR Café · NYT Software Solutions". Once it is set up (and on every screen after signing in) the sidebar, sign-in screen, loading screen, window title and printed reports show that business's logo and name, from `GET /api/branding`, or its initials if it has no logo. The look is cached with the logo, so it still shows offline. It lives in `app/src/lib/tenant-brand.ts`. The taskbar and window icon follow the business too (`app/src/lib/brand-icon.ts`).

**The installed app is "QR Café" (since 0.4.10)**, with the NYT icon on the desktop shortcut, Start menu and installer. Until 0.4.9 it was installed as "Fikre Kunspagna": installing or updating to 0.4.10 removes that copy and its shortcuts and keeps sales, pairing and settings (`app/src-tauri/windows/hooks.nsh`).

**Each business: only its own logo.** Since 2026-11-14 every screen uses NYT colours, for every business. A platform admin uploads a business's logo on **Businesses → New business**, or later in the **Logo** section of the business's page. A live preview shows it. The logo (and the business name) is shown here:

- every screen after its people sign in: owner dashboard, branch, waiter and cashier
- the business's own sign-in pages (`/<slug>`, `/<slug>/branch`) and sign-in on a device set up for one of its branches
- the guest QR menu and the printed table cards, unless that café uploaded its own logo on the Guest page

If a business has no logo, its initials are shown. The old `color` column in `business_branding` is kept, but nothing reads it any more.

## Promoting NYT

NYT Software Solutions is shown, quietly, wherever a business's logo is. All of it is in `web/components/brand/nyt-promo.tsx`. The website is set once in `web/lib/brand.ts` (`PLATFORM.website`).

- **Guest menu:** a card at the end of the menu and on the "your order" screen: "Do you own a café or restaurant? Get a QR menu like this one…" with a link to the website (English and Amharic).
- **Guest welcome screen:** a small "Powered by NYT Software Solutions" line.
- **Printed table cards:** "Powered by NYT Software Solutions · nyttechnology.com" at the bottom of every card.
- **Staff sidebar:** just the website link (nyttechnology.com) for a business's people (hidden for platform admins and when the sidebar is folded).
- **Sign-in pages:** "Powered by NYT Software Solutions" on business sign-in pages, and the website on `/login`.

Every link carries `utm_source=qrcafe` and `utm_content=<place>` (`guest-menu`, `guest-orders`, `guest-welcome`, `staff-sidebar`, `sign-in`, `business-sign-in`), so the website's analytics show which place brings visitors.

## How it reaches the screens

- **API.** `GET /api/branding` returns the signed-in business's name and logo version. Platform admins get `null`. It works with a staff JWT or a device token. Logos are served at `GET /api/public/brand/:businessId/logo?v=…`, and the web app relays them at `/brand/:businessId/logo`.
- **Storage.** The data lives in the `business_branding` table (migration 0022). Only `PUT/DELETE /api/platform/businesses/:id/brand/logo` changes the logo.
- **Staff screens.** `components/brand/tenant-brand.tsx` caches the business's name and logo for each portal (dashboard, waiter, cashier) and shows them in the header.

## Each business's own sign-in page

Every business has its own sign-in address, made from its short name. For example, Fikre is at `https://qrcafe.fikrekunspagna22.com/fikre`.

- The page shows the business's logo and name from the first paint. Only that business's owners can sign in there. Anyone else gets the usual "Wrong username, password or PIN", which doesn't reveal that their account exists elsewhere. `/login` stays the NYT page for owners. Platform admins sign in only at `/admin` (see docs/ADMIN_SIGN_IN.md).
- Signing out, or a session running out, goes back to the page the person signed in on. A `pa_signin` cookie remembers it.
- Saved to a phone's home screen, the page opens as an app with the business's name and logo (`/<slug>/manifest.webmanifest`).
- The platform admin sees the link on the business's page, in **Sign-in link**, and can copy or change it there. Changing the short name stops the old link working. Owners see their own link on their **Profile** page.
- The short name is made from the business name when the business is created: `tomoca-bole`, then `tomoca-bole-2` if that's taken, and `cafe` if the name has no Latin letters. Words the app uses itself (`login`, `dashboard`, `menu`…) can't be taken. The list is in `backend/src/common/business-slug.ts` and `web/lib/business-link.ts`.
- API: `GET /api/public/brand/by-slug/:slug` returns the page's name and look. `POST /api/auth/login` takes an optional `business_slug`, which limits sign-in to that business.
- **Staff on the business page.** `/<slug>` has a **Managers, F&B and finance** card that leads to `/<slug>/branch`. That page does the same device setup and sign-in as `/branch`, with the business's logo from the first screen. It refuses another business's setup codes ("That setup code isn't for …") and another business's staff. A device set up earlier for a different business says so and offers to set it up again. Signing out comes back to `/<slug>/branch`. The waiter (`/waiter`) and cashier (`/cashier`) apps are unchanged; they already use the business's look once their device is set up.

## The look: "fresh air" (since 2026-11-15)

Every screen (guest menu, owner dashboard, cashier, waiter, and the desktop till) shares one look, meant to feel like open air: light, quiet, nothing heavy.

- **Sky behind everything.** Pale blue at the top that clears to white, with soft light that drifts very slowly. Drawn once in `web/app/globals.css` (`body::before` / `body::after`) and `app/src/index.css`. Pages must not paint their own full-screen background over it.
- **Colours.** White, pale sky blue, soft deep-blue text (never black). The main button is sky blue `#0b72d0`; green `#0b7d72` for small labels and good numbers. Only the one main action on a screen is a solid colour.
- **No outlines.** Cards, buttons and fields are white and float on a wide, faint blue shadow (`shadow-soft`). The main button has a soft glow (`shadow-glow`). Pop-ups rest on pale mist (`bg-overlay` + blur), never on a dark screen.
- **Shapes and type.** Big round corners, pill buttons, the Figtree font, lighter headings.
- **The breath.** `breath` puts a slow pulse of light behind a logo or big icon (about one breath every 7 seconds). `glass` is the frosted bar for sticky headers. Both stop moving when the device asks for less motion.
- **Icons.** Soft two-tone line icons (drawings from Phosphor Icons, MIT). They live in `web/components/icons` and `app/src/components/icons`, one small file each, so a page only downloads the ones it shows. Always import from `@/components/icons`. To add one, put its name in the list in `web/scripts/gen-icons.mjs` and run:
  - web: `node scripts/gen-icons.mjs` (from `web/`)
  - till: `node scripts/gen-icons.mjs ../app/src/components/icons --scan ../app/src` (from `web/`)
