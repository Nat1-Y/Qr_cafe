#!/usr/bin/env node
// Data changes: send menu and setup data made on one computer to the live
// server, for ONE café, through git.
//
//   1. On your computer (the database with the new data):
//        node scripts/data-changes.js export --business "Fikre Kunspagna" --since 2026-12-20
//      writes data-changes/<time>-<café>.json  (check it, commit it, push it)
//   2. Coolify deploys the push. Nothing is applied by itself: the deploy log
//      lists the files that wait. Someone who may change the live data confirms:
//        node scripts/data-changes.js check          (Coolify: backend -> Terminal)
//        node scripts/data-changes.js apply --yes
//      Only with DATA_CHANGES_AUTO_APPLY=true on a server are new files applied
//      at start-up without asking (see applyOnDeploy below).
//
// Other commands (run them where the database is, e.g. Coolify: backend -> Terminal):
//   node scripts/data-changes.js check          what the new files would change here (saves nothing)
//   node scripts/data-changes.js apply --yes    apply the new files now
//   node scripts/data-changes.js status         which files were applied here, and when
//
// What it carries (TABLES below): menu sections and items, photos, stores,
// stock items and their links, recipes, tables, suppliers, payment and delivery
// methods, couriers, credit customers, the café's colour and logo.
// What it never carries: orders, payments, stock amounts, staff logins,
// settings and anything else that happens live. New tables and columns are
// not data: they reach the server as migrations, which run first.
//
// Rules that keep the live cafés safe:
// - A file names one café (business) and its branches BY NAME. Only that café's
//   rows are read or written; a row that belongs to another café stops the file.
// - A row is found on the server by its id, else by its name (TABLES[].key).
//   Two matches, or a link to something the server does not have, stops the file.
// - A row that was only edited on the computer (made before --since) must
//   already exist on the server; it is never added as a new one.
// - Nothing is ever deleted. Live-only fields (a table's QR code, its waiter,
//   a credit customer's balance) are never overwritten.
// - Each file is applied in one transaction: all of it, or none of it. It is
//   recorded in data_changes.applied, so it runs once per server. A file that
//   fails changes nothing and can be tried again; the server starts anyway.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
try {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
} catch {
  // dotenv is optional (env may already be set, e.g. in Docker)
}
const pg = require('pg');

const FORMAT = 1;
const DIR = path.join(__dirname, '..', 'data-changes');
const LOG = '[data-changes]';

// Applied in this order, so the rows a row links to are there first.
//   key:    how a row is found on the server when its id is not there
//   refs:   columns that hold the id of another row (table it points to)
//   skip:   live fields: never written
//   parent: a table without timestamps goes with the changed rows of its parent
//   business: one row per café (no branch, no id)
const TABLES = {
  stock_locations: { key: ['slug'] },
  main_categories: { key: ['slug'] },
  categories: { key: ['slug'] },
  menu_items: { key: ['name', 'category', 'main_category'] },
  menu_item_categories: {
    key: ['menu_item_id', 'category_id'],
    refs: { menu_item_id: 'menu_items', category_id: 'categories' },
  },
  inventory_items: { key: ['name'] },
  inventory_item_links: {
    key: ['source_item_id'],
    refs: { source_item_id: 'inventory_items', target_item_id: 'inventory_items' },
  },
  recipes: {
    key: ['menu_item_id'],
    refs: { menu_item_id: 'menu_items', deduct_from_location_id: 'stock_locations' },
  },
  recipe_ingredients: {
    key: ['recipe_id', 'inventory_item_id'],
    refs: { recipe_id: 'recipes', inventory_item_id: 'inventory_items' },
    parent: { column: 'recipe_id', table: 'recipes' },
  },
  dining_tables: {
    key: ['table_number'],
    skip: ['qr_token', 'qr_rotated_at', 'assigned_waiter_id', 'status'],
  },
  suppliers: { key: ['name'], skip: ['created_by'] },
  delivery_methods: { key: ['name'] },
  payment_methods: { key: ['name'] },
  couriers: { key: ['name'] },
  organizations: { key: ['name'], skip: ['credit_balance'] },
  // kind "logo" -> ref_id is the branch, "menu_item" -> a menu item
  branch_images: { key: ['kind', 'ref_id'], refs: { ref_id: 'by_kind' } },
  business_branding: { business: true, key: [] },
};
const IMAGE_KINDS = { menu_item: 'menu_items', logo: 'branches' };
// Never copied from a row: who owns it, and what the server keeps itself.
const ALWAYS_SKIP = ['id', 'business_id', 'branch_id', 'created_at', 'updated_at', 'version'];
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

class Stop extends Error {}

// Dates and times stay as the database's own text, so they never move by a
// time zone between the computer and the server.
const RAW_TIME = new Set([1082, 1083, 1114, 1184, 1266]);
const types = {
  getTypeParser(oid, format) {
    if (RAW_TIME.has(oid)) return (v) => v;
    return pg.types.getTypeParser(oid, format);
  },
};

async function connect(url) {
  if (!url) throw new Stop('DATABASE_URL is not set');
  const client = new pg.Client({ connectionString: url, types, application_name: 'qrcafe-data-changes' });
  await client.connect();
  return client;
}

const q = (name) => '"' + String(name).replace(/"/g, '""') + '"';

async function columnsOf(client, table) {
  const { rows } = await client.query(
    `SELECT column_name, udt_name, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
    [table],
  );
  if (rows.length === 0) throw new Stop(`table ${table} is missing on this database`);
  const cols = {};
  for (const r of rows) cols[r.column_name] = { udt: r.udt_name, nullable: r.is_nullable === 'YES' };
  return cols;
}

const castOf = (udt) => (udt.startsWith('_') ? `${udt.slice(1)}[]` : udt);
const isJson = (udt) => udt === 'json' || udt === 'jsonb';
const param = (udt, v) => (v != null && isJson(udt) ? JSON.stringify(v) : v);

function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  }
  return JSON.stringify(v === undefined ? null : v);
}

function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'cafe';
}

async function findBusiness(client, name) {
  const { rows } = await client.query(
    `SELECT id, name FROM businesses
      WHERE deleted_at IS NULL AND lower(btrim(name)) = lower(btrim($1))`,
    [name],
  );
  if (rows.length > 1) throw new Stop(`${rows.length} cafés are named "${name}"`);
  return rows[0] || null;
}

async function branchesOf(client, businessId) {
  const { rows } = await client.query(
    `SELECT id, name FROM branches WHERE business_id = $1 AND deleted_at IS NULL ORDER BY created_at`,
    [businessId],
  );
  return rows;
}

// ---------------------------------------------------------------- export

async function exportChanges(opts) {
  opts = { branches: [], map: {}, out: DIR, ...opts };
  const client = await connect(opts.url || process.env.DATABASE_URL);
  try {
    const business = await findBusiness(client, opts.business);
    if (!business) throw new Stop(`no café named "${opts.business}" in this database`);
    const liveName = opts.to || business.name;

    let since = opts.since || null;
    if (!since && !opts.all) {
      since = lastExportTime(opts.out, liveName);
      if (!since) {
        throw new Stop(
          'say which changes to send: --since "2026-12-20" (changed on or after that day) or --all',
        );
      }
    }
    if (since) {
      // Same shape as the database's own text ("2026-12-20 10:00:00"), so the
      // two compare correctly as text too.
      since = String(since).trim().replace('T', ' ');
      if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/.test(since)) {
        throw new Stop(`--since "${since}" is not a date like 2026-12-20 or "2026-12-20 14:30"`);
      }
    }

    // Branches: all of the café's, or the ones named with --branch.
    let branches = await branchesOf(client, business.id);
    if (opts.branches.length) {
      const wanted = opts.branches.map((b) => b.toLowerCase().trim());
      for (const w of wanted) {
        if (!branches.some((b) => b.name.toLowerCase().trim() === w)) {
          throw new Stop(`"${business.name}" has no branch named "${w}"`);
        }
      }
      branches = branches.filter((b) => wanted.includes(b.name.toLowerCase().trim()));
    }
    const branchMap = {};
    for (const b of branches) branchMap[b.id] = opts.map[b.name.toLowerCase().trim()] || b.name;
    const branchIds = Object.keys(branchMap);

    const { rows: nowRows } = await client.query('SELECT localtimestamp::text AS now');
    const exportedAt = nowRows[0].now;

    const rows = [];
    const picked = new Set(); // table:id
    const count = {};
    for (const [table, def] of Object.entries(TABLES)) {
      const cols = await columnsOf(client, table);
      checkKnownLinks(table, def, cols);
      const stamp = ['updated_at', 'created_at'].filter((c) => cols[c]);
      const where = [`business_id = $1`];
      const args = [business.id];
      if (!def.business) {
        args.push(branchIds);
        where.push(`branch_id = ANY($${args.length}::uuid[])`);
      }
      if (since && def.parent) {
        const parentIds = rows.filter((r) => r.table === def.parent.table).map((r) => r.id);
        if (parentIds.length === 0) continue;
        args.push(parentIds);
        where.push(`${q(def.parent.column)} = ANY($${args.length}::uuid[])`);
      } else if (since) {
        if (stamp.length === 0) throw new Stop(`${table} has no time columns to tell what changed`);
        args.push(since);
        where.push(`coalesce(${stamp.map(q).join(', ')}) >= $${args.length}::timestamp`);
      }
      const { rows: found } = await client.query(
        `SELECT * FROM ${q(table)} WHERE ${where.join(' AND ')}`,
        args,
      );
      for (const r of found) {
        const values = {};
        for (const c of Object.keys(cols)) {
          if (ALWAYS_SKIP.includes(c) || (def.skip || []).includes(c)) continue;
          values[c] = r[c];
          if (cols[c].udt.startsWith('json') && r[c] != null && UUID_RE.test(JSON.stringify(r[c]))) {
            throw new Stop(
              `${table} "${label(r)}" keeps a link to another row inside ${c}; ` +
                'this tool cannot carry that safely, so nothing was written',
            );
          }
        }
        const isNew = !since || !cols.created_at || (r.created_at != null && r.created_at >= since);
        rows.push({
          table,
          id: def.business || !cols.id ? null : r.id,
          branch: def.business ? null : r.branch_id,
          isNew,
          label: label(r),
          values,
        });
        if (!def.business && cols.id) picked.add(`${table}:${r.id}`);
        count[table] = (count[table] || 0) + 1;
      }
    }
    if (rows.length === 0) throw new Stop(`nothing changed for "${business.name}"${since ? ` since ${since}` : ''}`);

    // Rows the changes link to but that did not change themselves: send how
    // to find them on the server (their name), never their data.
    const refs = [];
    const queue = rows.filter((r) => r.branch).map((r) => ({ table: r.table, branch: r.branch, values: r.values }));
    while (queue.length) {
      const item = queue.shift();
      for (const [col, target] of Object.entries(TABLES[item.table].refs || {})) {
        const id = item.values[col];
        if (id == null) continue;
        const table = target === 'by_kind' ? IMAGE_KINDS[item.values.kind] : target;
        if (!table) throw new Stop(`${item.table}: unknown kind "${item.values.kind}"`);
        if (table === 'branches') {
          if (!branchMap[id]) throw new Stop(`${item.table} links to a branch that is not being sent`);
          continue;
        }
        if (picked.has(`${table}:${id}`)) continue;
        const { rows: found } = await client.query(`SELECT * FROM ${q(table)} WHERE id = $1`, [id]);
        const r = found[0];
        if (!r) throw new Stop(`${item.table} links to a ${table} row that does not exist`);
        if (r.business_id !== business.id || !branchMap[r.branch_id]) {
          throw new Stop(`${item.table} links to a ${table} row of another café or branch`);
        }
        const key = {};
        for (const k of TABLES[table].key) key[k] = r[k];
        refs.push({ table, id, branch: r.branch_id, label: label(r), key });
        picked.add(`${table}:${id}`);
        queue.push({ table, branch: r.branch_id, values: key });
      }
    }

    const doc = {
      format: FORMAT,
      exportedAt,
      since,
      note: opts.note || '',
      business: liveName,
      branches: branchMap,
      rows,
      refs,
    };
    const stampName = exportedAt.replace(/[-: ]/g, '').replace(/\..*$/, '').replace(/^(\d{8})(\d{6})$/, '$1-$2');
    const body = JSON.stringify(doc, null, 1) + '\n';
    const tag = crypto.createHash('sha256').update(body).digest('hex').slice(0, 6);
    const file = path.join(opts.out, `${stampName}-${slugify(liveName)}-${tag}.json`);
    fs.mkdirSync(opts.out, { recursive: true });
    fs.writeFileSync(file, body);

    console.log(`For café "${liveName}" (branches: ${Object.values(branchMap).join(', ')})`);
    for (const [t, n] of Object.entries(count)) console.log(`  ${t}: ${n}`);
    if (refs.length) console.log(`  (+ ${refs.length} linked rows the server must already have)`);
    console.log(`Wrote ${file}`);
    console.log('Check it, then commit and push it. To preview it on a server: node scripts/data-changes.js check');
    if (fs.existsSync('/.dockerenv') && !opts.outGiven) {
      console.log('Running inside Docker: copy it out with  docker compose cp backend:' + file.replace(/\\/g, '/') + ' backend/data-changes/');
    }
    return { file, doc };
  } finally {
    await client.end();
  }
}

function label(r) {
  const v = r.name ?? r.slug ?? r.table_number ?? r.kind ?? r.id ?? r.business_id;
  return String(v).slice(0, 80);
}

// A column that holds another row's id but is not described in TABLES would
// be copied as a local id that means nothing on the server: refuse.
function checkKnownLinks(table, def, cols) {
  for (const [c, info] of Object.entries(cols)) {
    if (info.udt !== 'uuid' || ALWAYS_SKIP.includes(c)) continue;
    if ((def.refs && def.refs[c]) || (def.skip || []).includes(c)) continue;
    throw new Stop(`${table}.${c} links to other rows and is not set up in scripts/data-changes.js`);
  }
}

function lastExportTime(dir, liveName) {
  if (!fs.existsSync(dir)) return null;
  let last = null;
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
    try {
      const doc = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (String(doc.business).toLowerCase().trim() === String(liveName).toLowerCase().trim()) last = doc.exportedAt;
    } catch {
      // not ours
    }
  }
  return last;
}

// ---------------------------------------------------------------- apply

async function ensureLogTable(client) {
  await client.query('CREATE SCHEMA IF NOT EXISTS data_changes');
  await client.query(`CREATE TABLE IF NOT EXISTS data_changes.applied (
    file text PRIMARY KEY,
    sha256 text NOT NULL,
    business_id uuid,
    applied_at timestamptz NOT NULL DEFAULT now(),
    summary jsonb
  )`);
}

function readFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort()
    .map((name) => {
      const text = fs.readFileSync(path.join(dir, name), 'utf8');
      return { name, text, sha256: crypto.createHash('sha256').update(text).digest('hex') };
    });
}

// One file, inside the caller's transaction. Returns what changed.
async function applyDoc(client, doc) {
  if (doc.format !== FORMAT) throw new Stop(`unknown file format ${doc.format}`);
  const business = await findBusiness(client, doc.business);
  if (!business) return { skipped: `no café named "${doc.business}" on this server` };

  const liveBranches = await branchesOf(client, business.id);
  const branchOf = {}; // local branch id -> live branch id
  for (const [localId, name] of Object.entries(doc.branches || {})) {
    const m = liveBranches.filter((b) => b.name.toLowerCase().trim() === String(name).toLowerCase().trim());
    if (m.length !== 1) {
      throw new Stop(`"${business.name}" has ${m.length === 0 ? 'no' : m.length} branch named "${name}"`);
    }
    branchOf[localId] = m[0].id;
  }

  const colsCache = {};
  const cols = async (t) => (colsCache[t] ||= await columnsOf(client, t));
  const byId = new Map(); // table:localId -> entry
  for (const r of doc.rows) if (r.id) byId.set(`${r.table}:${r.id}`, { kind: 'row', ...r });
  for (const r of doc.refs || []) byId.set(`${r.table}:${r.id}`, { kind: 'ref', ...r });
  const done = new Map(); // table:localId -> live id
  const busy = new Set();
  const summary = {};
  const add = (t, what) => {
    summary[t] ||= { added: 0, updated: 0, same: 0 };
    summary[t][what] += 1;
  };

  async function liveIdOf(table, localId, localBranch) {
    if (localId == null) return null;
    if (table === 'branches') {
      if (!branchOf[localId]) throw new Stop('a link points to a branch that is not in this file');
      return branchOf[localId];
    }
    const k = `${table}:${localId}`;
    if (done.has(k)) return done.get(k);
    const entry = byId.get(k);
    if (entry) return place(entry);
    // Not in the file: only if the server already has that very row.
    const { rows } = await client.query(
      `SELECT id FROM ${q(table)} WHERE id = $1 AND business_id = $2 AND branch_id = $3`,
      [localId, business.id, branchOf[localBranch]],
    );
    if (rows.length) return rows[0].id;
    throw new Stop(`a ${table} row this file links to is not on this server`);
  }

  async function resolveLinks(entry, values) {
    const def = TABLES[entry.table];
    const out = { ...values };
    for (const [col, target] of Object.entries(def.refs || {})) {
      if (!(col in out)) continue;
      const table = target === 'by_kind' ? IMAGE_KINDS[values.kind] : target;
      if (!table) throw new Stop(`${entry.table}: unknown kind "${values.kind}"`);
      out[col] = await liveIdOf(table, out[col], entry.branch);
    }
    return out;
  }

  // Find (or add/update) one row of the file on the server; returns its live id.
  async function place(entry) {
    const def = TABLES[entry.table];
    if (!def) throw new Stop(`this server does not take ${entry.table}`);
    // A row without an id (a table keyed by its links) is never linked to.
    const k = entry.id ? `${entry.table}:${entry.id}` : null;
    if (k && done.has(k)) return done.get(k);
    if (k && busy.has(k)) throw new Stop(`${entry.table} rows link to each other in a circle`);
    if (k) busy.add(k);
    const t = entry.table;
    const c = await cols(t);
    const branchId = def.business ? null : branchOf[entry.branch];
    if (!def.business && !branchId) throw new Stop(`${t} "${entry.label}" is for a branch not in this file`);
    const what = `${t} "${entry.label}"`;

    let liveId = null;
    let current = null;
    const hasId = !def.business && !!c.id;
    if (!def.business && !hasId && entry.id) throw new Stop(`${t} has no id column on this server`);
    let keyWhere = null; // for a table without ids: how to point at the row
    if (def.business) {
      const { rows } = await client.query(`SELECT * FROM ${q(t)} WHERE business_id = $1`, [business.id]);
      current = rows[0] || null;
    } else {
      // 1. the same row (the computer's data started as a copy of the server's)
      const { rows } = hasId
        ? await client.query(`SELECT * FROM ${q(t)} WHERE id = $1`, [entry.id])
        : { rows: [] };
      if (rows.length) {
        if (rows[0].business_id !== business.id || rows[0].branch_id !== branchId) {
          throw new Stop(`${what} belongs to another café or branch on this server`);
        }
        current = rows[0];
      } else {
        // 2. the same name
        const key = await resolveLinks(entry, entry.kind === 'ref' ? entry.key : pick(entry.values, def.key));
        const args = [business.id, branchId];
        const cond = def.key.map((col) => {
          if (!c[col]) throw new Stop(`${t}.${col} is missing on this server`);
          args.push(param(c[col].udt, key[col]));
          return `${q(col)} IS NOT DISTINCT FROM $${args.length}::${castOf(c[col].udt)}`;
        });
        const { rows: same } = await client.query(
          `SELECT * FROM ${q(t)} WHERE business_id = $1 AND branch_id = $2 AND ${cond.join(' AND ')} LIMIT 2`,
          args,
        );
        if (same.length > 1) throw new Stop(`${what}: the server has more than one, so it can't tell which`);
        current = same[0] || null;
        keyWhere = { cond, args };
      }
    }

    if (entry.kind === 'ref') {
      if (!current) throw new Stop(`${what} is not on this server; send it too (an earlier --since)`);
      liveId = current.id;
    } else {
      const values = await resolveLinks(entry, entry.values);
      const write = {};
      for (const [col, v] of Object.entries(values)) {
        if (ALWAYS_SKIP.includes(col) || (def.skip || []).includes(col)) continue;
        if (!c[col]) throw new Stop(`${t}.${col} is missing on this server (deploy the code first)`);
        write[col] = v;
      }
      if (current) {
        const changed = Object.keys(write).filter((col) => stable(write[col]) !== stable(current[col]));
        if (changed.length === 0) {
          add(t, 'same');
        } else {
          const args = [];
          const sets = changed.map((col) => {
            args.push(param(c[col].udt, write[col]));
            return `${q(col)} = $${args.length}::${castOf(c[col].udt)}`;
          });
          if (c.updated_at) sets.push(`updated_at = now()`);
          if (c.version) sets.push(`version = version + 1`);
          args.push(business.id);
          let where = `business_id = $${args.length}`;
          if (hasId) {
            args.push(current.id, branchId);
            where += ` AND id = $${args.length - 1} AND branch_id = $${args.length}`;
          } else if (!def.business) {
            // keyWhere's own $1, $2 are the business and branch
            const base = args.length;
            args.push(branchId, ...keyWhere.args.slice(2));
            where += ` AND branch_id = $${base + 1}`;
            keyWhere.cond.forEach((cnd, i) => {
              where += ' AND ' + cnd.replace(/\$(\d+)/, () => `$${base + 2 + i}`);
            });
          }
          const res = await client.query(`UPDATE ${q(t)} SET ${sets.join(', ')} WHERE ${where}`, args);
          if (res.rowCount !== 1) throw new Stop(`${what}: expected to change 1 row, changed ${res.rowCount}`);
          add(t, 'updated');
        }
        liveId = hasId ? current.id : null;
      } else {
        if (!entry.isNew) {
          throw new Stop(`${what} was edited on the computer but the server does not have it`);
        }
        const names = ['business_id'];
        const args = [business.id];
        const marks = ['$1::uuid'];
        if (!def.business) {
          names.push('branch_id');
          args.push(branchId);
          marks.push('$2::uuid');
        }
        if (hasId) {
          names.push('id');
          args.push(entry.id);
          marks.push(`$${args.length}::uuid`);
        }
        for (const [col, v] of Object.entries(write)) {
          names.push(col);
          args.push(param(c[col].udt, v));
          marks.push(`$${args.length}::${castOf(c[col].udt)}`);
        }
        for (const col of ['created_at', 'updated_at']) {
          if (c[col]) {
            names.push(col);
            marks.push('now()');
          }
        }
        await client.query(
          `INSERT INTO ${q(t)} (${names.map(q).join(', ')}) VALUES (${marks.join(', ')})`,
          args,
        );
        add(t, 'added');
        liveId = hasId ? entry.id : null;
      }
    }
    if (k) {
      busy.delete(k);
      done.set(k, liveId);
    }
    return liveId;
  }

  const order = Object.keys(TABLES);
  const rows = [...doc.rows].sort((a, b) => order.indexOf(a.table) - order.indexOf(b.table));
  for (const r of rows) {
    if (!TABLES[r.table]) throw new Stop(`this server does not take ${r.table}`);
    await place({ kind: 'row', ...r });
  }
  return { business, summary };
}

function pick(values, keys) {
  const out = {};
  for (const k of keys) out[k] = values[k];
  return out;
}

function describe(summary) {
  const parts = Object.entries(summary).map(
    ([t, s]) => `${t}: ${[s.added && `${s.added} added`, s.updated && `${s.updated} updated`, s.same && `${s.same} same`].filter(Boolean).join(', ')}`,
  );
  return parts.length ? parts.join('; ') : 'nothing';
}

// Apply (or, with dryRun, only try) every file not applied yet. Each file in
// its own transaction; the first failure stops the rest (later files may
// build on it). Returns a list of { file, status, ... }.
async function applyPending({ url = process.env.DATABASE_URL, dir = DIR, dryRun = false, log = console.log } = {}) {
  const files = readFiles(dir);
  if (files.length === 0) return [];
  const client = await connect(url);
  const results = [];
  try {
    await client.query("SET lock_timeout = '10s'");
    await client.query("SET statement_timeout = '120s'");
    await ensureLogTable(client);
    for (const f of files) {
      const { rows: seen } = await client.query('SELECT sha256 FROM data_changes.applied WHERE file = $1', [f.name]);
      if (seen.length) {
        if (seen[0].sha256 !== f.sha256) {
          log(`${LOG} ${f.name}: changed after it was applied here; not applied again (make a new file instead)`);
          results.push({ file: f.name, status: 'changed-after-apply' });
        }
        continue;
      }
      await client.query('BEGIN');
      try {
        // One deploy at a time, even if two containers start together.
        await client.query("SELECT pg_advisory_xact_lock(hashtext('qrcafe-data-changes'))");
        const { rows: again } = await client.query('SELECT 1 FROM data_changes.applied WHERE file = $1', [f.name]);
        if (again.length) {
          await client.query('ROLLBACK');
          continue;
        }
        let doc;
        try {
          doc = JSON.parse(f.text);
        } catch {
          throw new Stop('not valid JSON');
        }
        const res = await applyDoc(client, doc);
        if (res.skipped) {
          await client.query('ROLLBACK');
          log(`${LOG} ${f.name}: skipped, ${res.skipped}`);
          results.push({ file: f.name, status: 'skipped', reason: res.skipped });
          continue;
        }
        if (dryRun) {
          await client.query('ROLLBACK');
          log(`${LOG} ${f.name}: would change "${res.business.name}": ${describe(res.summary)}`);
          results.push({ file: f.name, status: 'would-apply', summary: res.summary });
          continue;
        }
        await client.query(
          'INSERT INTO data_changes.applied (file, sha256, business_id, summary) VALUES ($1, $2, $3, $4)',
          [f.name, f.sha256, res.business.id, JSON.stringify(res.summary)],
        );
        await client.query('COMMIT');
        log(`${LOG} ${f.name}: applied to "${res.business.name}": ${describe(res.summary)}`);
        results.push({ file: f.name, status: 'applied', summary: res.summary });
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        const why = err instanceof Stop ? err.message : `${err.message}${err.code ? ` (${err.code})` : ''}`;
        log(`${LOG} ${f.name}: NOT applied, nothing changed: ${why}`);
        results.push({ file: f.name, status: 'failed', reason: why });
        if (!dryRun) break;
      }
    }
  } finally {
    await client.end();
  }
  return results;
}

// Called by docker-entrypoint.js after the migrations. Never stops the server
// from starting: a problem is only logged.
//
// By default nothing is applied: a person confirms with "check" and
// "apply --yes". The deploy log only lists the files that wait (read-only).
// DATA_CHANGES_AUTO_APPLY=true applies them here without asking.
async function applyOnDeploy({ url = process.env.DATABASE_URL, dir = DIR, log = console.log } = {}) {
  try {
    if (String(process.env.DATA_CHANGES_AUTO_APPLY || '').toLowerCase() === 'true') {
      await applyPending({ url, dir, log });
      return;
    }
    const waiting = await waitingFiles(url, dir);
    if (waiting.length === 0) return;
    log(`${LOG} ${waiting.length} data-change file(s) wait for a confirmation; nothing was applied:`);
    for (const f of waiting) log(`${LOG}   ${f}`);
    log(`${LOG} to see what they change: node scripts/data-changes.js check`);
    log(`${LOG} to apply them:           node scripts/data-changes.js apply --yes`);
  } catch (err) {
    log(`${LOG} could not look at data changes (the server starts anyway): ${err.message}`);
  }
}

// Files in the folder that this database has not applied. Only reads.
async function waitingFiles(url, dir) {
  const files = readFiles(dir);
  if (files.length === 0) return [];
  const client = await connect(url);
  try {
    const { rows } = await client.query("SELECT to_regclass('data_changes.applied') IS NOT NULL AS present");
    if (!rows[0].present) return files.map((f) => f.name);
    const { rows: done } = await client.query('SELECT file FROM data_changes.applied');
    const applied = new Set(done.map((r) => r.file));
    return files.filter((f) => !applied.has(f.name)).map((f) => f.name);
  } finally {
    await client.end();
  }
}

async function status() {
  const client = await connect(process.env.DATABASE_URL);
  try {
    await ensureLogTable(client);
    const { rows } = await client.query(
      `SELECT a.file, a.applied_at, b.name, a.summary FROM data_changes.applied a
         LEFT JOIN businesses b ON b.id = a.business_id ORDER BY a.file`,
    );
    const applied = new Set(rows.map((r) => r.file));
    for (const r of rows) console.log(`applied  ${r.file}  ${r.applied_at}  ${r.name || ''}  ${describe(r.summary || {})}`);
    for (const f of readFiles(DIR)) if (!applied.has(f.name)) console.log(`waiting  ${f.name}`);
    if (rows.length === 0 && readFiles(DIR).length === 0) console.log('no data-change files');
  } finally {
    await client.end();
  }
}

// ---------------------------------------------------------------- command line

function parseArgs(argv) {
  const opts = { cmd: argv[0], branches: [], map: {}, out: DIR, outGiven: false };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Stop(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--business') opts.business = next();
    else if (a === '--to') opts.to = next();
    else if (a === '--since') opts.since = next();
    else if (a === '--all') opts.all = true;
    else if (a === '--note') opts.note = next();
    else if (a === '--branch') opts.branches.push(next());
    else if (a === '--map') {
      const [from, to] = next().split('=');
      if (!from || !to) throw new Stop('--map needs "Branch here=Branch on the server"');
      opts.map[from.toLowerCase().trim()] = to.trim();
    } else if (a === '--out') {
      opts.out = path.resolve(next());
      opts.outGiven = true;
    } else if (a === '--yes') opts.yes = true;
    else throw new Stop(`unknown option ${a}`);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.cmd === 'export') {
    if (!opts.business) throw new Stop('--business "<café name>" is required');
    await exportChanges(opts);
  } else if (opts.cmd === 'check') {
    const res = await applyPending({ dryRun: true });
    if (res.length === 0) console.log('no new data-change files');
  } else if (opts.cmd === 'apply') {
    if (!opts.yes) throw new Stop('run "check" first, then "apply --yes"');
    const res = await applyPending();
    if (res.length === 0) console.log('no new data-change files');
    if (res.some((r) => r.status === 'failed')) process.exitCode = 1;
  } else if (opts.cmd === 'status') {
    await status();
  } else {
    console.log('usage: node scripts/data-changes.js export|check|apply --yes|status   (see the top of this file)');
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Stop ? `${LOG} ${err.message}` : err);
    process.exit(1);
  });
}

module.exports = { applyPending, applyOnDeploy, exportChanges, TABLES };
