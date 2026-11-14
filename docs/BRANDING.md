# Branding

QR Café has two kinds of branding.

**The platform: NYT Software Solutions.** Everyone sees this before signing in, at `/login` (owners) and `/admin` (platform admins). Platform admins always see it too. The navy is `#032551` and the blue is `#107CE2`. The logo files are `web/public/brand/nyt-logo.png` (the full logo) and `nyt-mark.png` (just the NYT letters). The app icons and favicon are made from the mark. Names and colours are in `web/lib/brand.ts`.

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
- **Staff sidebar:** a small card for a business's people: "Need help, or more tools for your business?" (hidden for platform admins and when the sidebar is folded).
- **Sign-in pages:** "Powered by NYT Software Solutions" on business sign-in pages, and the website on `/login`.

Every link carries `utm_source=qrcafe` and `utm_content=<place>` (`guest-menu`, `guest-orders`, `guest-welcome`, `staff-sidebar`, `sign-in`, `business-sign-in`), so the website's analytics show which place brings visitors.

## How it reaches the screens

- **API.** `GET /api/branding` returns the signed-in business's name and logo version. Platform admins get `null`. It works with a staff JWT or a device token. Logos are served at `GET /api/public/brand/:businessId/logo?v=…`, and the web app relays them at `/brand/:businessId/logo`.
- **Storage.** The data lives in the `business_branding` table (migration 0022). Only `PUT/DELETE /api/platform/businesses/:id/brand/logo` changes the logo.
- **Staff screens.** `components/brand/tenant-brand.tsx` caches the business's name and logo for each portal (dashboard, waiter, cashier) and shows them in the header.

## Each business's own sign-in page

Every business has its own sign-in address, made from its short name. For example, Fikre is at `https://qrcafe.e-ticketoffice.com/fikre`.

- The page shows the business's logo and name from the first paint. Only that business's owners can sign in there. Anyone else gets the usual "Wrong username, password or PIN", which doesn't reveal that their account exists elsewhere. `/login` stays the NYT page for owners. Platform admins sign in only at `/admin` (see docs/ADMIN_SIGN_IN.md).
- Signing out, or a session running out, goes back to the page the person signed in on. A `pa_signin` cookie remembers it.
- Saved to a phone's home screen, the page opens as an app with the business's name and logo (`/<slug>/manifest.webmanifest`).
- The platform admin sees the link on the business's page, in **Sign-in link**, and can copy or change it there. Changing the short name stops the old link working. Owners see their own link on their **Profile** page.
- The short name is made from the business name when the business is created: `tomoca-bole`, then `tomoca-bole-2` if that's taken, and `cafe` if the name has no Latin letters. Words the app uses itself (`login`, `dashboard`, `menu`…) can't be taken. The list is in `backend/src/common/business-slug.ts` and `web/lib/business-link.ts`.
- API: `GET /api/public/brand/by-slug/:slug` returns the page's name and look. `POST /api/auth/login` takes an optional `business_slug`, which limits sign-in to that business.
- **Staff on the business page.** `/<slug>` has a **Managers, F&B and finance** card that leads to `/<slug>/branch`. That page does the same device setup and sign-in as `/branch`, with the business's logo from the first screen. It refuses another business's setup codes ("That setup code isn't for …") and another business's staff. A device set up earlier for a different business says so and offers to set it up again. Signing out comes back to `/<slug>/branch`. The waiter (`/waiter`) and cashier (`/cashier`) apps are unchanged; they already use the business's look once their device is set up.
