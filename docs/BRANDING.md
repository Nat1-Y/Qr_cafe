# Branding

QR Café has two kinds of branding.

**The platform: NYT Software Solutions.** Everyone sees this before signing in, at `/login`. Platform admins always see it too. The navy is `#032551` and the blue is `#107CE2`. The logo files are `web/public/brand/nyt-logo.png` (the full logo) and `nyt-mark.png` (just the NYT letters). The app icons and favicon are made from the mark. Names and colours are in `web/lib/brand.ts`.

**Each business: its own logo and one colour.** A platform admin sets these on **Businesses → New business**, or later on the business's page in the **Brand** section. A live preview shows the result as you pick. After that, the business's look is used in these places:

- every screen after its people sign in: owner dashboard, branch, waiter and cashier
- sign-in pages on a device set up for one of its branches, marked "Powered by NYT Software Solutions"
- the guest QR menu and the printed table cards, unless that café uploaded its own logo on the Guest page

If a business has no logo, its initials are shown in its colour. If it has no colour, the NYT navy is used.

## How one colour becomes a theme

`web/lib/brand-theme.ts` (`deriveTheme`) works out every brand-related colour token from the one colour picked:

- primary, hover, accent, highlight, focus ring, sidebar tint and chart colours
- the greys, with a faint tint of the brand colour
- a full dark-mode set

Status colours (paid, late, error) never change.

If a colour is too light for white button text (such as yellow or mint), buttons use a deeper shade of the same colour so they stay readable. The picker says when this happens.

The defaults in `web/app/globals.css` are this same function's output for `#032551`.

## How it reaches the screens

- **API.** `GET /api/branding` returns the signed-in business's name, colour and logo version. Platform admins get `null`. It works with a staff JWT or a device token. Logos are served at `GET /api/public/brand/:businessId/logo?v=…`, and the web app relays them at `/brand/:businessId/logo`.
- **Storage.** The data lives in the `business_branding` table (migration 0022). Only `PUT/DELETE /api/platform/businesses/:id/brand[/logo]` can change it.
- **Staff screens.** `components/brand/tenant-brand.tsx` applies the theme and caches it for each portal (dashboard, waiter, cashier). A small script in `<head>` re-applies the cached theme before the page paints, so a reload never flashes the wrong colours.
- **Guest page.** The page gets `brand_color` from `/public/c/:token/info` and puts the theme into the first HTML.

## Each business's own sign-in page

Every business has its own sign-in address, made from its short name. For example, Fikre is at `https://qrcafe.e-ticketoffice.com/fikre`.

- The page shows the business's logo, name and colours from the first paint. Only that business's owners can sign in there. Anyone else gets the usual "Wrong username, password or PIN", which doesn't reveal that their account exists elsewhere. `/login` stays the NYT page for everyone.
- Signing out, or a session running out, goes back to the page the person signed in on. A `pa_signin` cookie remembers it.
- Saved to a phone's home screen, the page opens as an app with the business's name and logo (`/<slug>/manifest.webmanifest`).
- The platform admin sees the link on the business's page, in **Sign-in link**, and can copy or change it there. Changing the short name stops the old link working. Owners see their own link on their **Profile** page.
- The short name is made from the business name when the business is created: `tomoca-bole`, then `tomoca-bole-2` if that's taken, and `cafe` if the name has no Latin letters. Words the app uses itself (`login`, `dashboard`, `menu`…) can't be taken. The list is in `backend/src/common/business-slug.ts` and `web/lib/business-link.ts`.
- API: `GET /api/public/brand/by-slug/:slug` returns the page's name and look. `POST /api/auth/login` takes an optional `business_slug`, which limits sign-in to that business.
- **Staff on the business page.** `/<slug>` has a **Managers, F&B and finance** card that leads to `/<slug>/branch`. That page does the same device setup and sign-in as `/branch`, in the business's look from the first screen. It refuses another business's setup codes ("That setup code isn't for …") and another business's staff. A device set up earlier for a different business says so and offers to set it up again. Signing out comes back to `/<slug>/branch`. The waiter (`/waiter`) and cashier (`/cashier`) apps are unchanged; they already use the business's look once their device is set up.
