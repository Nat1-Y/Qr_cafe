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
const { applyOnDeploy } = require('./data-changes');

const MIGRATIONS_FOLDER = path.join(__dirname, '..', 'drizzle');

async function waitForDb(url) {
  for (let attempt = 1; ; attempt++) {
    const client = new Client({ connectionString: url, application_name: APP_NAME });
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

// A database built outside this script (schema.sql run by hand, drizzle-kit
// push, an older image that never migrated) has tables but no rows in
// drizzle.__drizzle_migrations. The migrator would then replay 0000 and die
// on "relation already exists". For such a database, work out which
// migrations are already in place from objects each one creates, record
// those as applied, and let the migrator run only the rest.
//
// Each marker is an object created by that migration. Everything up to 0015
// is implied by the `businesses` table (checked before we get here).
const MIGRATION_MARKERS = {
  '0015_multi_tenant_phase1': { table: 'businesses' },
  '0016_conscious_ogun': { table: 'branch_devices' },
  '0017_qr_self_ordering': { table: 'customer_sessions' },
  '0018_table_waiter': { table: 'dining_tables', column: 'assigned_waiter_id' },
  '0019_cafe_qr_code': { table: 'branches', column: 'qr_token' },
  '0020_branch_images': { table: 'branch_images' },
  '0021_pay_first_checkout': { table: 'payment_intents', column: 'checkout' },
  '0022_business_branding': { table: 'business_branding' },
  '0023_device_kind': { table: 'branch_devices', column: 'kind' },
  '0024_admin_two_step': { table: 'user_two_step' },
};

async function markerPresent(client, { table, column }) {
  const { rows } = column
    ? await client.query(
        `SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
        [table, column],
      )
    : await client.query(
        `SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = $1`,
        [table],
      );
  return rows.length > 0;
}

async function baselineUnmanagedDb(client) {
  const { rows: tbl } = await client.query(
    "SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS present",
  );
  if (tbl[0].present) {
    const { rows } = await client.query(
      'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations',
    );
    if (rows[0].n > 0) return; // already managed by drizzle
  }

  const journal = JSON.parse(
    fs.readFileSync(path.join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'),
  );
  const tags = journal.entries.map((e) => e.tag);
  const migrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });

  // Highest migration whose marker is present; all before 0015 count as done.
  let appliedThrough = tags.indexOf('0015_multi_tenant_phase1');
  const missing = [];
  for (let i = 0; i < tags.length; i++) {
    const marker = MIGRATION_MARKERS[tags[i]];
    if (!marker) continue;
    if (await markerPresent(client, marker)) {
      if (missing.length) {
        throw new Error(
          `database has ${tags[i]} but not ${missing.join(', ')}; ` +
            'fix the schema by hand before starting',
        );
      }
      appliedThrough = i;
    } else {
      missing.push(tags[i]);
    }
  }

  console.log(
    `[db] existing database without migration history: recording ` +
      `${tags[0]} .. ${tags[appliedThrough]} as already applied`,
  );
  await client.query('BEGIN');
  await client.query('CREATE SCHEMA IF NOT EXISTS drizzle');
  await client.query(`CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
    id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)`);
  for (let i = 0; i <= appliedThrough; i++) {
    await client.query(
      'INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)',
      [migrations[i].hash, migrations[i].folderMillis],
    );
  }
  await client.query('COMMIT');
}

// A migration that links a new table to users/branches/businesses needs a
// short lock on those tables. If another session (a stuck request in the old
// server, a database tool left open) sits in an unfinished transaction that
// touched them, the migration waits forever, the new container never starts
// and the deploy is rolled back (Dec 2026: every deploy from 0028 on).
//
// Worse, when Coolify then kills that container, Postgres keeps the killed
// start-up's half-done update waiting in the lock queue (a waiting session
// does not notice its client is gone), and the next deploy queues behind it.
//
// So, before updating: close sessions that have sat idle inside a transaction
// for minutes (nothing will ever finish them), sessions that have waited for
// a lock for minutes, and earlier start-ups of this script. Never wait for a
// lock without a limit, and say who is in the way.
const STUCK_TX_SECONDS = Number(process.env.DB_STUCK_TX_SECONDS) || 120;
const LOCK_WAIT = process.env.DB_MIGRATION_LOCK_TIMEOUT || '15s';
const MIGRATION_TRIES = 3;
const APP_NAME = 'qrcafe-migrate';

async function endStuckTransactions(client) {
  const { rows } = await client.query(
    `SELECT pid, usename, application_name, client_addr::text AS addr, state,
            extract(epoch FROM now() - coalesce(xact_start, state_change))::int AS open_secs,
            left(query, 120) AS last_query
       FROM pg_stat_activity
      WHERE datname = current_database()
        AND pid <> pg_backend_pid()
        AND (
              application_name = $2
           OR (state IN ('idle in transaction', 'idle in transaction (aborted)')
               AND now() - state_change > make_interval(secs => $1))
           OR (state = 'active' AND wait_event_type = 'Lock'
               AND now() - xact_start > make_interval(secs => $1))
        )`,
    [STUCK_TX_SECONDS, APP_NAME],
  );
  for (const r of rows) {
    console.log(
      `[db] closing a stuck session (pid ${r.pid}, user ${r.usename}, ` +
        `app "${r.application_name}", from ${r.addr}, ${r.state}, transaction ` +
        `open ${r.open_secs}s, last query: ${r.last_query})`,
    );
    try {
      await client.query('SELECT pg_terminate_backend($1)', [r.pid]);
    } catch (err) {
      console.log(`[db] could not close pid ${r.pid}: ${err.message}`);
    }
  }
  if (rows.length) await new Promise((r) => setTimeout(r, 1000));
}

async function logOpenTransactions(client) {
  const { rows } = await client.query(
    `SELECT pid, usename, application_name, client_addr::text AS addr, state,
            extract(epoch FROM now() - xact_start)::int AS open_secs,
            left(query, 120) AS last_query
       FROM pg_stat_activity
      WHERE datname = current_database()
        AND pid <> pg_backend_pid()
        AND xact_start IS NOT NULL
      ORDER BY xact_start`,
  );
  for (const r of rows) {
    console.log(
      `[db]   open transaction: pid ${r.pid}, user ${r.usename}, app ` +
        `"${r.application_name}", from ${r.addr}, ${r.state}, open ` +
        `${r.open_secs}s, last query: ${r.last_query}`,
    );
  }
}

async function migrateWithoutHanging(client) {
  await client.query(`SET lock_timeout = '${LOCK_WAIT.replace(/'/g, '')}'`);
  // Postgres 14+: notice within 5s if this container is killed mid-update, so
  // a dead start-up never stays in the lock queue. Older servers: skip.
  await client.query("SET client_connection_check_interval = '5s'").catch(() => {});
  for (let attempt = 1; ; attempt++) {
    await endStuckTransactions(client);
    console.log('[db] applying pending migrations');
    try {
      await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
      break;
    } catch (err) {
      // 55P03 = lock_not_available (lock_timeout reached)
      const code = err.code || (err.cause && err.cause.code);
      if (code !== '55P03' || attempt >= MIGRATION_TRIES) throw err;
      console.log(
        `[db] another database session is holding a table the update needs ` +
          `(try ${attempt} of ${MIGRATION_TRIES}); trying again`,
      );
      await logOpenTransactions(client);
    }
  }
  await client.query('RESET lock_timeout');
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

    await baselineUnmanagedDb(client);

    await migrateWithoutHanging(client);
  } finally {
    await client.end();
  }
  // Menu and setup data sent through git (data-changes/*.json): lists the files
  // that wait for a confirmation (applies them only with
  // DATA_CHANGES_AUTO_APPLY=true). Never stops the start-up.
  await applyOnDeploy();
  console.log('[db] ready');
}

main().catch((err) => {
  console.error('[db] start-up failed:', err);
  process.exit(1);
});
