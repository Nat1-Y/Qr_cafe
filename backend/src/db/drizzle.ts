import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./tables/index";
import { config } from "dotenv";
config();

const connectionString =
  process.env.DATABASE_URL || "";

// A transaction left open (a request that hangs mid-way) keeps its table locks
// and blocks the next deploy's database update. Postgres ends any of ours that
// sit idle inside a transaction for 2 minutes.
//
// timestamp-without-time-zone columns store UTC wall clock. A local Postgres
// install often defaults the session to the PC zone, so now() writes local
// time and today's lists miss those rows. Pin every session to UTC.
export const pool = new Pool({
  connectionString,
  keepAlive: true,
  idle_in_transaction_session_timeout: 120_000,
  options: "-c timezone=UTC",
});

// node-postgres emits 'error' on the Pool when an *idle* pooled client hits a
// network-level error (e.g. the remote host or a NAT/firewall silently drops
// a connection over the public internet link to this DB). With no listener,
// that's an uncaught exception that crashes the whole process — not just the
// query in flight. Log and let the pool recycle the dead client instead.
pool.on("error", (err) => {
  console.error("Unexpected error on idle Postgres client:", err);
});

export const db = drizzle(pool, { schema });

export default db;

/** The client inside `db.transaction(async (tx) => …)`. */
export type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Either the pool or a transaction: anything that can run a query. */
export type DbClient = typeof db | DbTx;
