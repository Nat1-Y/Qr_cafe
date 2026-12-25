#!/usr/bin/env node
// Delete everything one business has recorded (orders, payments, expenses,
// debts, buying, cleaning…) and tell its tills to clear their own copies. The
// store stays exactly as it is, unless --with-store. Other businesses are never touched.
//
//   node scripts/delete-business-data.js                          list the businesses
//   node scripts/delete-business-data.js --business "Fikre"       only show what would go
//   node scripts/delete-business-data.js --business "Fikre" --yes delete it (no undo)
//
// Add --with-store (with or without --yes) to delete the store as well: store
// locations, store items, amounts, stock history, and the ingredient lists of
// recipes, because they are made of store items. Menu items can still be sold.
//
// --business takes the exact name, slug or id. Kept: the business, branches,
// staff and sign-ins, paired devices, menu, recipes, tables, the whole store
// (items, amounts, locations, stock history), suppliers, credit customers (what
// they owe goes to 0), settings.
//
// On the live server run it in Coolify: QR-Cafe backend -> Terminal.
const path = require('path');
try {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
} catch {
  // dotenv is optional (env may already be set, e.g. in Docker)
}
const { Client } = require('pg');

// In this order, so nothing is deleted while another row still needs it.
const DELETE = [
  'receipt_checks', 'transfer_receipts', 'payment_intents', 'payments', 'delivery_payments',
  'delivery_order_details', 'org_credit_transactions', 'org_credit_payments',
  'order_item_additions', 'order_status_logs', 'order_items', 'orders', 'customer_sessions',
  'purchase_returns', 'supplier_payments', 'purchase_invoices', 'goods_receipts',
  'purchase_orders', 'purchase_requests', 'purchase_events', 'store_requests', 'request_prints',
  'debt_entries', 'debt_people', 'expenses', 'housekeeping_done',
  'housekeeping_photos', 'housekeeping_problem_steps', 'housekeeping_problems',
  'staff_penalties', 'notifications', 'sync_events',
];
const KEEP = [
  'branches', 'branch_images', 'business_branding', 'branch_devices', 'users',
  'role_permissions', 'payment_methods', 'delivery_methods', 'couriers',
  'menu_items', 'main_categories', 'categories', 'menu_item_categories',
  'inventory_items', 'inventory_item_links', 'inventory_stock', 'stock_locations',
  'stock_movements', 'stock_transfers', 'stock_transfer_items',
  'recipes', 'recipe_ingredients', 'system_settings', 'dining_tables',
  'organizations', 'suppliers', 'housekeeping_jobs', 'telegram_links',
  'telegram_link_codes', 'telegram_sent', 'platform_audit_logs',
  'data_cleanup_requests',
];
// Only with --with-store, after DELETE. Also in this order.
const STORE = [
  'stock_movements', 'stock_transfer_items', 'stock_transfers', 'inventory_stock',
  'inventory_item_links', 'recipe_ingredients', 'inventory_items', 'stock_locations',
];
// Places that remember a store or a store item by its id.
const STORE_RESET = [
  ['storekeepers with no store now', "UPDATE users SET meta = meta - 'store_location_ids' WHERE business_id = $1 AND meta ? 'store_location_ids'"],
  ['roles with no store now', "UPDATE role_permissions SET permissions = permissions #- '{inventory,locations}' #- '{transfers,locations}' WHERE business_id = $1 AND (permissions #> '{inventory,locations}' IS NOT NULL OR permissions #> '{transfers,locations}' IS NOT NULL)"],
  ['list of store items waiters see', "DELETE FROM system_settings WHERE business_id = $1 AND key = 'waiter_visible_inventory_items'"],
];
// Kept rows that also hold recorded amounts: [what, sql].
const RESET = [
  ['credit customers set to owe 0', 'UPDATE organizations SET credit_balance = 0 WHERE business_id = $1 AND credit_balance <> 0'],
  ['tables set to free', "UPDATE dining_tables SET status = 'available' WHERE business_id = $1 AND status <> 'available'"],
  ['waiter wallet payouts', "DELETE FROM system_settings WHERE business_id = $1 AND key = 'waiter_wallet_payouts'"],
  ['order numbers start again at 1', 'DELETE FROM order_counters WHERE branch_id IN (SELECT id FROM branches WHERE business_id = $1)'],
];

async function findBusiness(client, wanted) {
  const { rows } = await client.query(
    `SELECT id, name, slug FROM businesses
      WHERE id::text = $1 OR lower(slug) = lower($1) OR lower(trim(name)) = lower($1)`,
    [wanted.trim()],
  );
  if (rows.length !== 1) {
    throw new Error(
      `${rows.length ? 'More than one' : 'No'} business matches "${wanted}". ` +
        'Run without --business to see the list, then use the id.',
    );
  }
  return rows[0];
}

async function presentTables(client) {
  const { rows } = await client.query(
    `SELECT c.table_name AS name FROM information_schema.columns c
       JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE c.table_schema = 'public' AND c.column_name = 'business_id'
        AND t.table_type = 'BASE TABLE'`,
  );
  return new Set(rows.map((r) => r.name));
}

/** Deletes in one go: all of it or nothing. Without `apply`, only counts. */
async function deleteBusinessData(client, businessId, { apply = false, withStore = false } = {}) {
  const tables = withStore ? [...DELETE, ...STORE] : DELETE;
  const resets = withStore ? [...RESET, ...STORE_RESET] : RESET;
  const present = await presentTables(client);
  const unknown = [...present].filter((t) => !DELETE.includes(t) && !KEEP.includes(t));
  const done = [];
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL lock_timeout = '15s'");
    // Same clock rule as the server: times are stored in UTC.
    await client.query("SET LOCAL timezone = 'UTC'");
    for (const table of tables) {
      if (!present.has(table)) continue;
      const { rows } = await client.query(
        `SELECT count(*)::int AS n FROM "${table}" WHERE business_id = $1`,
        [businessId],
      );
      if (rows[0].n) done.push([table, rows[0].n]);
    }
    // The dry run does the same work and then takes it all back, so a problem
    // shows up before anything is really deleted.
    for (const table of tables) {
      if (present.has(table)) {
        await client.query(`DELETE FROM "${table}" WHERE business_id = $1`, [businessId]);
      }
    }
    for (const [what, sql] of resets) {
      const { rowCount } = await client.query(sql, [businessId]);
      if (rowCount) done.push([what, rowCount]);
    }
    // Tills keep their own copy: queue a clear for each (see till-wipe.ts).
    const tills = `SELECT id FROM branch_devices
      WHERE business_id = $1 AND status = 'active' AND kind = 'pos'`;
    await client.query(
      `DELETE FROM data_cleanup_requests
        WHERE status IN ('pending', 'approved') AND device_id IN (${tills})`,
      [businessId],
    );
    const queued = await client.query(
      `INSERT INTO data_cleanup_requests
         (business_id, branch_id, device_id, device_name, reason, status, requested_at, reviewed_at)
       SELECT business_id, branch_id, id, name, 'All data was deleted', 'approved', now(), now()
         FROM branch_devices WHERE id IN (${tills})
       RETURNING device_name`,
      [businessId],
    );
    await client.query(apply ? 'COMMIT' : 'ROLLBACK');
    return { done, unknown, tills: queued.rows.map((r) => r.device_name || 'Till') };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

async function main() {
  const at = process.argv.indexOf('--business');
  const wanted = at > -1 ? process.argv[at + 1] : undefined;
  const apply = process.argv.includes('--yes');
  const withStore = process.argv.includes('--with-store');
  // A mistyped option must never quietly do something else.
  const odd = process.argv.slice(2).filter(
    (a, i, all) => !['--business', '--yes', '--with-store'].includes(a) && all[i - 1] !== '--business',
  );
  if (odd.length) throw new Error(`Unknown option: ${odd.join(' ')}. Nothing was changed.`);
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.');

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    if (!wanted) {
      const { rows } = await client.query(
        `SELECT b.id, b.name, b.slug,
                (SELECT count(*)::int FROM orders o WHERE o.business_id = b.id) AS orders
           FROM businesses b ORDER BY b.name`,
      );
      console.log('\nBusinesses:');
      for (const b of rows) console.log(`  ${b.name}   slug: ${b.slug}   id: ${b.id}   orders: ${b.orders}`);
      console.log('\nNext: node scripts/delete-business-data.js --business "<slug or id>"\n');
      return;
    }
    const business = await findBusiness(client, wanted);
    const { done, unknown, tills } = await deleteBusinessData(client, business.id, { apply, withStore });

    console.log(`\n${apply ? 'DELETED' : 'Would delete'} for ${business.name} (${business.id}), ${withStore ? 'store included' : 'store kept'}:`);
    if (!done.length) console.log('  nothing, it is already empty');
    for (const [what, n] of done) console.log(`  ${String(n).padStart(8)}  ${what}`);
    console.log(`\nTills ${apply ? 'told' : 'to be told'} to clear their copy: ${tills.length ? tills.join(', ') : 'none paired'}`);
    if (unknown.length) console.log(`Not touched (new tables this script does not know): ${unknown.join(', ')}`);
    console.log(
      apply
        ? '\nDone. Keep each till open and online for a minute so it clears itself.\n'
        : '\nNothing was changed. Add --yes to really delete. There is no undo.\n',
    );
  } finally {
    await client.end();
  }
}

module.exports = { DELETE, KEEP, STORE, deleteBusinessData, findBusiness, presentTables };

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
