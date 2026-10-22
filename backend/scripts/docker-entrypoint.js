// Container start-up: prepare the database, then hand over to the API.
//
// - Brand-new database: apply scripts/schema.sql (the full current schema —
//   the drizzle chain 0000+ can't build an empty DB on its own), stamp every
//   drizzle migration as applied, and optionally seed the default tenant.
// - Existing database: run any pending drizzle migrations.
//
// Never drops or rewrites existing data.
const path = require('path');
const fs = require('fs');
const { Client } = require('pg');
const { drizzle } = require('drizzle-orm/node-postgres');
const { migrate } = require('drizzle-orm/node-postgres/migrator');
const { readMigrationFiles } = require('drizzle-orm/migrator');
const { seedDefaults } = require('./setup_complete_db');

const MIGRATIONS_FOLDER = path.join(__dirname, '..', 'drizzle');

async function waitForDb(url) {
  for (let attempt = 1; ; attempt++) {
    const client = new Client({ connectionString: url });
    try {
      await client.connect();
      return client;
    } catch (err) {
      await client.end().catch(() => {});
      if (attempt >= 30) throw err;
      console.log(`[db] waiting for PostgreSQL (${err.message})`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');

  const client = await waitForDb(url);
  try {
    const { rows } = await client.query(
      "SELECT to_regclass('public.businesses') IS NOT NULL AS ready",
    );

    if (!rows[0].ready) {
      console.log('[db] empty database: applying scripts/schema.sql');
      const ddl = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
      const migrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });

      await client.query('BEGIN');
      await client.query(ddl);
      // schema.sql already contains every migration; record them so the
      // migrator only runs ones added after it.
      await client.query('CREATE SCHEMA IF NOT EXISTS drizzle');
      await client.query(`CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
        id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`);
      for (const m of migrations) {
        await client.query(
          'INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)',
          [m.hash, m.folderMillis],
        );
      }
      await client.query('COMMIT');

      if (process.env.SEED_DEFAULT_USERS === 'true') {
        await seedDefaults(client);
      }
    }

    console.log('[db] applying pending migrations');
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
    console.log('[db] ready');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('[db] start-up failed:', err);
  process.exit(1);
});
