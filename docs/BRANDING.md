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
