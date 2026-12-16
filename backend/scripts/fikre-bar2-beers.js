#!/usr/bin/env node
// Fikre, Bar 2: save the count from the second paper of December 2026, one amount
// for each beer and soft drink, and connect each of them on the menu to its own
// amount, so a sale takes 1 bottle of that drink.
//
//   node scripts/fikre-bar2-beers.js          only show what would change
//   node scripts/fikre-bar2-beers.js --yes    save it
//
// Safe to run twice: a count that is already saved is never saved again.
//
// Options:
//   --set bedele=80,meta=21         use these amounts in place of the paper's
//                                   (only before the count is saved)
//   --all-sections   also do this for the other menu sections (Bar 1, sport bar)
//                    that take their drinks from Bar 2
//   --business "<id>"  --branch "<id>"  --store "<id>"   when there are several
//
// The old amounts "normal beer", "special beer" and "soft drink" in Bar 2 are the
// same bottles counted as a group, so they go to 0. A group that another menu
// section still sells from is left alone, or its guests would see it as sold out.
//
// On the live server run it in Coolify: QR-Cafe backend -> Terminal.
const path = require('path');
try {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
} catch {
  // dotenv is optional (env may already be set, e.g. in Docker)
}
const { Client } = require('pg');

const NOTE = 'Bar 2 paper no. 2, Dec 2026';
// Dashen is not on the second paper: its amount is the one of the first paper,
// and stays as it is when that one is saved already.
const FIRST_PAPER = 'Bar 2 beer paper, 16 Dec 2026';
const noteOf = (key) => (key === 'dashen' ? FIRST_PAPER : NOTE);
// [key, name in the store, name on the menu, price group, bottles on the paper]
// null = not in Bar 2: only moved off the group if it is on the menu already.
const DRINKS = [
  ['habesha', 'ሃበሻ ቢራ', 'ሃበሻ ቢራ (Habesha)', 'normal', 191],
  ['giorgis', 'ጊዮርጊስ ቢራ', 'ጊዮርጊስ ቢራ (Giorgis)', 'normal', 68],
  ['harar', 'ሃረር ቢራ', 'ሃረር ቢራ (Harar)', 'normal', 237],
  ['dashen', 'ዳሽን ቢራ', 'ዳሽን ቢራ (Dashen)', 'normal', 130],
  ['meta', 'ሜታ ትልቁ', 'ሜታ ትልቁ (Meta Big)', 'normal', 24],
  ['bedele', 'በደሌ ትልቁ', 'በደሌ ትልቁ (Bedele Big)', 'normal', 90],
  ['castel-big', 'ካስትል ትልቁ', 'ካስትል ትልቁ (Castel Big)', 'special', 21],
  ['castel-small', 'ካስትል ትንሹ', 'ካስትል ትንሹ (Castel Small)', 'normal', 138],
  ['heineken', 'ሄንከን ቢራ', 'ሄንከን ቢራ (Heineken)', 'special', 71],
  ['arada', 'አራዳ ቢራ', 'አራዳ ቢራ (Arada)', 'special', 158],
  ['sofi', 'ሶፊ', 'ሶፊ (Sofi)', 'normal', 38],
  ['nigus', 'ንጉስ', 'ንጉስ ቢራ (Nigus)', 'normal', 14],
  ['anbessa', 'አንበሳ ቢራ', 'አንበሳ ቢራ (Anbessa)', 'normal', 4],
  ['kegna', 'ቀኛ ቢራ', 'ቀኛ ቢራ (Kegna)', 'normal', 3],
  ['sinq', 'ስንቅ ቢራ', 'ስንቅ (Sinq)', 'normal', null],
  ['coca', 'ኮካ', 'ኮካ (Coca-Cola)', 'soft', 183],
  ['sprite', 'እስፕራይት', 'ስፕራይት (Sprite)', 'soft', 165],
  ['fanta-pineapple', 'ፋንታ አናናስ', 'ፋንታ አናናስ (Fanta Pineapple)', 'soft', 91],
  ['ambo', 'አምቦ ውሃ', 'አምቦ ውሃ (Ambo Water)', 'soft', 69],
  ['schweppes', 'ሽዌፕስ', 'ሽዌፕስ (Schweppes)', 'soft', 53],
  ['fanta-orange', 'ፋንታ ኦሬንጅ', 'ፋንታ ኦሬንጅ (Fanta Orange)', 'soft', 6],
  ['novida', 'ኖቪዳ', 'ኖቪዳ (Novida)', 'soft', null],
];
// Names used before. The store item and the menu item are renamed, not copied.
const OLD_NAMES = { meta: 'ሜታ ቢራ', bedele: 'በደሌ ቢራ' };
const GROUPS = {
  special: { menu: /special beer|ስፔሻል ቢራ/, store: 'እስፔሻል ቢራ' },
  normal: { menu: /(regular|normal) beer|ኖርማል ቢራ/, store: 'ኖርማል ቢራ' },
  soft: { menu: /soft drink|ለስላሳ/, store: 'ለስላሳ' },
};

// Same sound, different letter (ሀ ሃ ሐ, ሰ ሠ, አ ዐ, ጸ ፀ): treat as one.
const plain = (t) => t.toLowerCase().replace(/[ሀ-ፚ]/g, (c) => {
  const n = c.charCodeAt(0);
  const to = (x) => String.fromCharCode(x);
  if (n === 0x1203 || n === 0x1213 || n === 0x1283) return to(0x1200);
  if (n === 0x12a3 || n === 0x12d3) return to(0x12a0);
  if (n === 0x12c9) return to(0x12cd);
  if (n >= 0x1210 && n <= 0x1217) return to(n - 0x10);
  if (n >= 0x1280 && n <= 0x1287) return to(n - 0x80);
  if (n >= 0x1220 && n <= 0x1227) return to(n + 0x10);
  if (n >= 0x12d0 && n <= 0x12d6) return to(n - 0x30);
  if (n >= 0x1340 && n <= 0x1346) return to(n - 8);
  return c;
}).replace(/\s+/g, ' ').trim();
// "X (Y)" is the same beer as "X" and as "Y"; the word beer does not matter.
const forms = (t) => [t, t.replace(/\([^)]*\)/g, ' '), (/\(([^)]*)\)/.exec(t) || [])[1] || '']
  .map((x) => plain(x).replace(/ (beer|ቢራ)$/, '')).filter(Boolean);
const same = (a, b) => forms(a).some((x) => forms(b).includes(x));

const yes = process.argv.includes('--yes');
const allSections = process.argv.includes('--all-sections');
const opt = (n) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] || '' : '';
};
const show = (title, list) => {
  if (list.length) console.log(`\n${title}\n${list.map((x) => `  ${x}`).join('\n')}`);
};
const pick = (rows, what, flag) => {
  if (rows.length === 1) return rows[0];
  for (const r of rows) console.log(`  ${r.name}   id: ${r.id}`);
  throw new Error(`${rows.length} ${what} found. Add ${flag} "<id>" to the command.`);
};

function paperAmounts() {
  const amounts = Object.fromEntries(DRINKS.map((b) => [b[0], b[4]]));
  for (const part of opt('--set').split(',').filter(Boolean)) {
    const [, key, n] = /^\s*([a-z-]+)=(\d+)\s*$/.exec(part) || [];
    if (!key || amounts[key] == null) throw new Error(`I do not understand --set ${part}. Example: --set bedele=80`);
    amounts[key] = Number(n);
  }
  return amounts;
}

async function run(db) {
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const amounts = paperAmounts();
  const b = pick(await q(`SELECT id, name FROM businesses WHERE deleted_at IS NULL AND
    CASE WHEN $1 <> '' THEN id::text = $1 ELSE name ILIKE '%fikre%' OR slug ILIKE '%fikre%'
    OR name LIKE '%ፍቅሬ%' END`, [opt('--business')]), 'businesses', '--business');
  const br = pick(await q(`SELECT id, name FROM branches WHERE business_id = $1 AND is_active
    AND deleted_at IS NULL AND ($2 = '' OR id::text = $2)`, [b.id, opt('--branch')]), 'branches', '--branch');
  const bar2 = pick(await q(`SELECT id, name FROM stock_locations WHERE branch_id = $1 AND is_active
    AND CASE WHEN $2 <> '' THEN id::text = $2 ELSE slug = 'bar-2' END`, [br.id, opt('--store')]), 'bar 2 stores', '--store');
  const T = [b.id, br.id];
  console.log(`Business: ${b.name}   Branch: ${br.name}   Store: ${bar2.name}`);

  // The tills learn about every change from these rows.
  const event = (type, kind, op, id, row) => q(`INSERT INTO sync_events (business_id, branch_id, event_type,
    entity_type, entity_id, operation, payload, version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [...T, type, kind, id, op, row, row.version || 1]);
  const itemEvent = async (id, op) => {
    const [row] = await q('SELECT * FROM inventory_items WHERE id = $1', [id]);
    row.stock_by_location = await q(`SELECT s.location_id, l.name AS location_name, s.quantity, s.min_quantity
      FROM inventory_stock s JOIN stock_locations l ON l.id = s.location_id WHERE s.inventory_item_id = $1`, [id]);
    await event(`INVENTORY_ITEM_${op.toUpperCase()}D`, 'inventory_item', op, id, row);
  };
  const menuEvent = async (id, op) => {
    const [row] = await q('SELECT * FROM menu_items WHERE id = $1', [id]);
    row.predefined_notes = Array.isArray(row.meta && row.meta.predefined_notes) ? row.meta.predefined_notes : [];
    row.categories = await q(`SELECT c.* FROM categories c JOIN menu_item_categories x ON x.category_id = c.id
      WHERE x.menu_item_id = $1`, [id]);
    await event(`MENU_ITEM_${op.toUpperCase()}D`, 'menu_item', op, id, row);
  };
  const recipeOf = async (menuId) => {
    const [r] = await q('SELECT * FROM recipes WHERE menu_item_id = $1', [menuId]);
    if (r) r.parts = await q('SELECT * FROM recipe_ingredients WHERE recipe_id = $1', [r.id]);
    return r;
  };
  const setAmount = async (itemId, qty, note = NOTE) => {
    const [has] = await q(`SELECT id, quantity FROM inventory_stock WHERE branch_id = $1
      AND inventory_item_id = $2 AND location_id = $3 FOR UPDATE`, [br.id, itemId, bar2.id]);
    const before = has ? has.quantity : 0;
    if (has) await q('UPDATE inventory_stock SET quantity = $2 WHERE id = $1', [has.id, qty]);
    else await q(`INSERT INTO inventory_stock (business_id, branch_id, inventory_item_id, location_id, quantity)
      VALUES ($1,$2,$3,$4,$5)`, [...T, itemId, bar2.id, qty]);
    await q(`INSERT INTO stock_movements (business_id, branch_id, inventory_item_id, movement_type,
      location_id, quantity_delta, quantity_after, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [...T, itemId, has ? 'count' : 'initial', bar2.id, qty - before, qty, note]);
    return before;
  };

  // 1. The amounts. An item that is in Bar 2 already wins over one of the same name elsewhere.
  const stock = await q(`SELECT i.id, i.name, i.base_unit, s.quantity FROM inventory_items i
    LEFT JOIN inventory_stock s ON s.inventory_item_id = i.id AND s.location_id = $2
    WHERE i.branch_id = $1 ORDER BY s.id IS NULL, i.created_at`, [br.id, bar2.id]);
  const findItem = (name) => stock.find((i) => plain(i.name) === plain(name)) || stock.find((i) => same(i.name, name));
  const counted = [];
  const renamed = [];
  const items = {};
  let total = 0;
  for (const [key, name] of DRINKS) {
    const qty = amounts[key];
    let item = findItem(name);
    if (!item && OLD_NAMES[key]) {
      item = findItem(OLD_NAMES[key]);
      if (item) {
        await q('UPDATE inventory_items SET name = $2, updated_at = now() WHERE id = $1', [item.id, name]);
        await itemEvent(item.id, 'update');
        renamed.push(`store: ${item.name} -> ${name}`);
        item.name = name;
      }
    }
    if (qty == null) { items[key] = item; continue; }
    if (item && item.base_unit !== 'piece') throw new Error(`${item.name} is counted in ${item.base_unit}, not piece`);
    const isNew = !item;
    if (isNew) {
      [item] = await q(`INSERT INTO inventory_items (business_id, branch_id, name, unit, base_unit)
        VALUES ($1,$2,$3,'piece','piece') RETURNING id, name`, [...T, name]);
    }
    items[key] = item;
    total += qty;
    const [done] = await q(`SELECT quantity_after FROM stock_movements WHERE inventory_item_id = $1 AND location_id = $2
      AND notes = $3 LIMIT 1`, [item.id, bar2.id, noteOf(key)]);
    if (done) {
      counted.push(`${item.name} (${key}): already saved as ${done.quantity_after}, now ${item.quantity}`);
      continue;
    }
    const before = await setAmount(item.id, qty, noteOf(key));
    await itemEvent(item.id, isNew ? 'create' : 'update');
    counted.push(`${item.name} (${key}): ${before} -> ${qty}${isNew ? '   (new store item)' : ''}`);
  }
  show(`DRINKS IN BAR 2 (${total} bottles counted):`, counted);

  // 2. The menu: one item for each drink, each taking 1 bottle of that drink from Bar 2.
  const menu = await q('SELECT * FROM menu_items WHERE branch_id = $1 ORDER BY created_at', [br.id]);
  const sectionOf = (m) => String(m.main_category || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const isSplit = (m) => Boolean(m.meta && m.meta.split_drink);
  const isGone = (m) => Boolean(m.meta && m.meta.retired);
  for (const [key, , name] of DRINKS) {
    if (!OLD_NAMES[key]) continue;
    for (const m of menu) {
      const mine = isSplit(m) ? m.meta.split_drink === key : !isGone(m) && same(m.name, OLD_NAMES[key]);
      if (!mine || m.name === name) continue;
      await q('UPDATE menu_items SET name = $2, updated_at = now() WHERE id = $1', [m.id, name]);
      await q('UPDATE recipes SET name = $2, updated_at = now() WHERE menu_item_id = $1', [m.id, name]);
      await menuEvent(m.id, 'update');
      renamed.push(`menu ${sectionOf(m)}: ${m.name} -> ${name}`);
      m.name = name;
    }
  }
  show('NEW NAMES:', renamed);
  const groupItems = (section, g) => menu.filter((m) => sectionOf(m) === section && !isSplit(m)
    && GROUPS[g].menu.test(m.name.toLowerCase()));
  const groupStore = Object.fromEntries(Object.keys(GROUPS).map((g) => [g, findItem(GROUPS[g].store)]));
  const groupStoreIds = Object.values(groupStore).filter(Boolean).map((i) => i.id);
  const takesGroup = async (m) => {
    const r = await recipeOf(m.id);
    return Boolean(r && r.is_active && r.deduct_from_location_id === bar2.id
      && r.parts.some((p) => groupStoreIds.includes(p.inventory_item_id)));
  };

  const [money] = await q(`SELECT value FROM system_settings WHERE branch_id = $1 AND key = 'waiter_wallet_rewards'
    FOR UPDATE`, [br.id]);
  let wallet = null;
  try { wallet = money && JSON.parse(money.value); } catch { wallet = null; }
  const pays = wallet && Array.isArray(wallet.versions) && wallet.versions.length
    ? wallet.versions[wallet.versions.length - 1].rewards : null;
  let walletChanged = false;

  const connect = async (m, item) => {
    const old = await recipeOf(m.id);
    if (old && old.is_active && old.deduct_strategy === 'fixed_location' && old.deduct_from_location_id === bar2.id
      && old.yield_quantity === 1 && old.parts.length === 1 && old.parts[0].inventory_item_id === item.id
      && old.parts[0].quantity === 1) return 'already connected';
    const [{ id }] = await q(`INSERT INTO recipes (business_id, branch_id, menu_item_id, name, yield_quantity,
      deduct_strategy, deduct_from_location_id) VALUES ($1,$2,$3,$4,1,'fixed_location',$5)
      ON CONFLICT (branch_id, menu_item_id) DO UPDATE SET is_active = true, yield_quantity = 1,
      deduct_strategy = 'fixed_location', deduct_from_location_id = $5, updated_at = now() RETURNING id`,
      [...T, m.id, m.name, bar2.id]);
    await q('DELETE FROM recipe_ingredients WHERE recipe_id = $1', [id]);
    await q(`INSERT INTO recipe_ingredients (business_id, branch_id, recipe_id, inventory_item_id, quantity)
      VALUES ($1,$2,$3,$4,1)`, [...T, id, item.id]);
    const [row] = await q('SELECT * FROM recipes WHERE id = $1', [id]);
    row.ingredients = await q(`SELECT x.id, x.recipe_id, x.inventory_item_id, x.quantity, i.name, i.unit, i.base_unit
      FROM recipe_ingredients x JOIN inventory_items i ON i.id = x.inventory_item_id WHERE x.recipe_id = $1`, [id]);
    const op = old ? 'update' : 'create';
    await event(`RECIPE_${op.toUpperCase()}D`, 'recipe', op, id, row);
    return 'CONNECTED';
  };

  const sections = ['bar2'];
  if (allSections) {
    for (const m of menu) {
      if (sections.includes(sectionOf(m)) || isGone(m)) continue;
      if (await takesGroup(m)) sections.push(sectionOf(m));
    }
  }
  if (!menu.some((m) => sectionOf(m) === 'bar2')) throw new Error('no menu items in the section bar2');

  for (const section of sections) {
    const lines = [];
    const problems = [];
    const ready = { special: 0, normal: 0, soft: 0 };
    const inSection = menu.filter((m) => sectionOf(m) === section);
    const from = {};
    for (const g of Object.keys(GROUPS)) {
      const all = groupItems(section, g);
      from[g] = all.find((m) => m.is_available) || all[0]
        || inSection.find((m) => isSplit(m) && m.meta.split_group === g);
    }
    for (const [key, , name, usual] of DRINKS) {
      const item = items[key];
      const onPaper = amounts[key] != null;
      let m = inSection.find((x) => isSplit(x) && x.meta.split_drink === key)
        || inSection.find((x) => !isGone(x) && same(x.name, name));
      if (!m && !onPaper) continue;
      // Another section may keep its own drink (Bar 1 sells Ambo from the main store): leave that one.
      if (m && section !== 'bar2' && !isSplit(m) && !(await takesGroup(m))) continue;
      if (!item) { problems.push(`${m.name}: no such store item, not connected`); continue; }
      let word = '';
      if (!m) {
        const src = from[usual];
        if (!src && section !== 'bar2') continue; // this section never sold that group
        if (!src) { problems.push(`${name}: not on the menu, and there is no ${usual} item to take the price from`); continue; }
        const meta = {
          predefined_notes: (src.meta && src.meta.predefined_notes) || [],
          source: 'split-drinks', split_drink: key, split_group: usual,
        };
        [m] = await q(`INSERT INTO menu_items (business_id, branch_id, name, price, category, main_category, type,
          is_available, prep_time_minutes, meta) VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8,$9) RETURNING *`,
          [...T, name, src.price, src.category, src.main_category, src.type, src.prep_time_minutes, meta]);
        await q(`INSERT INTO menu_item_categories (business_id, branch_id, menu_item_id, category_id)
          SELECT business_id, branch_id, $1, category_id FROM menu_item_categories WHERE menu_item_id = $2`, [m.id, src.id]);
        if (pays && pays[src.id]) { pays[m.id] = pays[src.id]; walletChanged = true; }
        await menuEvent(m.id, 'create');
        word = ', NEW on the menu';
      } else if (onPaper && m.meta && m.meta.waiting_for_stock) {
        const { waiting_for_stock: _, ...meta } = m.meta;
        [m] = await q(`UPDATE menu_items SET is_available = true, meta = $2, updated_at = now()
          WHERE id = $1 RETURNING *`, [m.id, meta]);
        await menuEvent(m.id, 'update');
        word = ', turned ON';
      }
      const state = await connect(m, item);
      if (m.is_available) ready[(m.meta && m.meta.split_group) || usual] += 1;
      lines.push(`${m.name}: ${Number(m.price)} birr  ->  1 ${item.name}   ${state}${word}${m.is_available ? '' : ', OFF on the menu'}`);
    }
    // The group names are hidden, not deleted: old orders still need them.
    const gone = [];
    for (const g of Object.keys(GROUPS)) {
      for (const m of groupItems(section, g)) {
        if (isGone(m) && !m.is_available) continue;
        if (!ready[g]) { problems.push(`${m.name}: stays, no drink is ready to take its place`); continue; }
        [m.row] = await q(`UPDATE menu_items SET is_available = false, updated_at = now(),
          meta = coalesce(meta, '{}'::jsonb) || '{"qr_hidden":true,"retired":true}'::jsonb WHERE id = $1 RETURNING *`, [m.id]);
        m.meta = m.row.meta;
        m.is_available = false;
        await menuEvent(m.id, 'update');
        gone.push(m.name);
      }
    }
    show(`MENU SECTION ${section}, EACH SALE TAKES 1 BOTTLE FROM BAR 2:`, lines);
    show(`GROUP NAMES TAKEN OFF THE MENU (${section}):`, gone);
    show(`PLEASE LOOK (${section}):`, problems);
  }
  if (walletChanged) {
    await q(`UPDATE system_settings SET value = $2, updated_at = now() WHERE branch_id = $1
      AND key = 'waiter_wallet_rewards'`, [br.id, JSON.stringify(wallet)]);
  }

  // 3. The old group amounts are the same bottles: 0, unless the menu still sells from them.
  const zeroed = [];
  const kept = [];
  for (const g of Object.keys(GROUPS)) {
    const item = groupStore[g];
    if (!item || item.quantity == null) continue;
    const users = await q(`SELECT m.name, m.main_category FROM menu_items m JOIN recipes r ON r.menu_item_id = m.id
      JOIN recipe_ingredients x ON x.recipe_id = r.id WHERE m.branch_id = $1 AND r.is_active
      AND r.deduct_from_location_id = $2 AND x.inventory_item_id = $3
      AND NOT coalesce((m.meta->>'retired')::boolean, false) ORDER BY m.main_category, m.name`, [br.id, bar2.id, item.id]);
    if (users.length) {
      kept.push(`${item.name}: still ${item.quantity}, used by ${users.map((u) => `${u.name} [${u.main_category}]`).join(', ')}`);
    } else if (item.quantity !== 0) {
      await setAmount(item.id, 0);
      await itemEvent(item.id, 'update');
      zeroed.push(`${item.name}: ${item.quantity} -> 0`);
    }
  }
  show('OLD GROUP AMOUNTS IN BAR 2, NOW COUNTED ONE BY ONE:', zeroed);
  show('OLD GROUP AMOUNTS LEFT IN BAR 2 (counted twice until these sections are split too, add --all-sections):', kept);
}

(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await db.query("SET timezone = 'UTC'");
    await db.query('BEGIN');
    await run(db);
    await db.query(yes ? 'COMMIT' : 'ROLLBACK');
    console.log(yes ? '\nDONE. Saved.' : '\nONLY A CHECK. Nothing saved. Run again with --yes to save.');
  } catch (e) {
    console.error(`STOPPED, nothing saved: ${e.message}`);
    process.exitCode = 1;
  } finally {
    await db.end().catch(() => {});
  }
})();
