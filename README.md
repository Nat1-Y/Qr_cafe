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

## Development without Docker

See [docs/QR_ORDERING.md](docs/QR_ORDERING.md).
