# QR-Cafe

Café management system: NestJS API (`backend/`), Next.js staff + guest web app
(`web/`), and the Tauri desktop POS (`app/`).

## Run with Docker

Needs Docker with Compose v2.

```sh
cp .env.example .env          # set POSTGRES_PASSWORD and JWT_SECRET
docker compose up -d --build
```

- Web app: http://localhost:3000
- API: http://localhost:5000/api (API docs at `/api/docs` — off on a live server unless `ENABLE_API_DOCS=true`)

The stack is three containers: `db` (PostgreSQL 16, data in the `db-data`
volume), `backend` and `web`. When the backend starts, it prepares the database:

- **Empty database:** applies `backend/scripts/schema.sql`, records every
  drizzle migration as applied, and, if `SEED_DEFAULT_USERS=true`, creates the
  default business, branch and demo logins (listed in
  `backend/scripts/setup_complete_db.js`).
- **Existing database:** applies any new migrations in `backend/drizzle/`.

It never drops data.

Useful commands:

```sh
docker compose logs -f backend      # API + migration output
docker compose exec db psql -U postgres qr_cafe
docker compose down                 # stop (keeps the database)
docker compose down -v              # stop and DELETE the database
```

### Phones and other devices

`PUBLIC_API_URL` is compiled into the web bundle, so the browser must be able to
reach it. To order from phones on your network, use the machine's LAN address
and rebuild:

```sh
PUBLIC_API_URL=http://192.168.1.20:5000/api
WEB_ORIGIN=http://192.168.1.20:3000
```

```sh
docker compose up -d --build
```

## Telegram alerts

Sales reports and alerts for owners, managers and staff groups. Set up the bot
once under Platform › Telegram bot; owners connect under Settings › Telegram.
See [docs/TELEGRAM.md](docs/TELEGRAM.md).

## Development without Docker

See [docs/QR_ORDERING.md](docs/QR_ORDERING.md).

## Tests and checks

GitHub Actions (`.github/workflows/ci.yml`) runs all of these on every push
and pull request.

| What | Command (in the folder) | Needs |
| --- | --- | --- |
| API tests | `backend: pnpm test` | Postgres; the test database name must start with `qr_e2e` (default `postgresql://postgres:test@localhost:5433/qr_e2e`, change with `TEST_DATABASE_URL`) |
| Web unit tests | `web: pnpm test` | nothing |
| Till unit tests | `app: npm test` | nothing |
| End-to-end | `web: pnpm e2e` | a running stack seeded with `pnpm db:seed-qr-demo`; set `E2E_BASE_URL` and `E2E_GUEST_URL` (the guest link the seed prints) |

The end-to-end tests play the real screens: a guest orders and pays by QR, a
waiter sends an order and the cashier takes the money, and the owner changes
stock. They make their own tables and stock places, but run them only against
a test database.

## Shared code

Order prices, totals and the money/label text must be the same in the API,
the web app and the till. They live once in `shared/` and are copied into each
app, because each app is built on its own (Docker builds one folder at a time):

```sh
node scripts/sync-shared.mjs          # after editing anything in shared/
node scripts/sync-shared.mjs --check  # CI fails if a copy is out of date
```

Never edit a copy (it starts with `GENERATED FILE`); edit the file in `shared/`.
