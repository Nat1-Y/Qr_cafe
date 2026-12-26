// Data changes (scripts/data-changes.js): menu and setup data made on a
// computer reach the live server through git, for one café only, and never
// touch another café. Two throwaway databases stand in for "the computer" and
// "the live server"; their ids differ, as they do in real life.
import { execSync } from "child_process";
import { mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { Client } from "pg";
import { TEST_DATABASE_URL, assertTestDatabase } from "./test-db";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const dc = require("../scripts/data-changes.js");

const urlFor = (name: string) => {
  const u = new URL(TEST_DATABASE_URL);
  u.pathname = "/" + name;
  return u.toString();
};
const SRC = urlFor("qr_e2e_dc_computer");
const LIVE = urlFor("qr_e2e_dc_live");

let src: Client;
let live: Client;
let dir: string;
const quiet = () => undefined;

async function freshDb(name: string) {
  const { adminUrl } = assertTestDatabase(urlFor(name));
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();
  // The real start-up: schema, migrations, then (no files yet) data changes.
  execSync("node scripts/docker-entrypoint.js", {
    cwd: join(__dirname, ".."),
    env: { ...process.env, DATABASE_URL: urlFor(name), SEED_DEFAULT_USERS: "false" },
    stdio: "ignore",
  });
}

async function cafe(c: Client, name: string, branch = "Main") {
  const slug = name.toLowerCase().replace(/\W+/g, "-") + "-" + Math.random().toString(36).slice(2, 7);
  const b = await c.query(`INSERT INTO businesses (name, slug) VALUES ($1, $2) RETURNING id`, [name, slug]);
  const br = await c.query(
    `INSERT INTO branches (business_id, name, slug) VALUES ($1, $2, $3) RETURNING id`,
    [b.rows[0].id, branch, slug + "-b"],
  );
  return { biz: b.rows[0].id as string, branch: br.rows[0].id as string };
}

async function one(c: Client, sql: string, args: unknown[] = []) {
  const { rows } = await c.query(sql, args);
  return rows[0];
}

const OLD = "2026-12-01 09:00:00";
const SINCE = "2026-12-20";

async function exportTo(opts: Record<string, unknown>) {
  const log = console.log;
  console.log = quiet;
  try {
    return await dc.exportChanges({ url: SRC, out: dir, outGiven: true, ...opts });
  } finally {
    console.log = log;
  }
}
const apply = (dryRun = false) => dc.applyPending({ url: LIVE, dir, dryRun, log: quiet });

beforeAll(async () => {
  await freshDb("qr_e2e_dc_computer");
  await freshDb("qr_e2e_dc_live");
  src = new Client({ connectionString: SRC });
  live = new Client({ connectionString: LIVE });
  await src.connect();
  await live.connect();
}, 180000);

afterAll(async () => {
  await src?.end();
  await live?.end();
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "data-changes-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("data changes", () => {
  let s: { biz: string; branch: string };
  let l: { biz: string; branch: string };
  let other: { biz: string; branch: string };
  let liveMacchiato: string;
  let liveHot: string;

  beforeAll(async () => {
    // The computer: Fikre with an older category and item, and new things.
    s = await cafe(src, "Fikre Cafe");
    const hot = await one(
      src,
      `INSERT INTO categories (business_id, branch_id, name, slug, created_at, updated_at)
       VALUES ($1, $2, 'Hot drinks', 'hot', $3, $3) RETURNING id`,
      [s.biz, s.branch, OLD],
    );
    await src.query(
      `INSERT INTO menu_items (business_id, branch_id, name, category, price, created_at, updated_at)
       VALUES ($1, $2, 'Macchiato', 'Hot drinks', 45, $3, now())`,
      [s.biz, s.branch, OLD],
    );
    const latte = await one(
      src,
      `INSERT INTO menu_items (business_id, branch_id, name, category, price, meta)
       VALUES ($1, $2, 'Latte', 'Hot drinks', 60, '{"qr_hidden": false}') RETURNING id`,
      [s.biz, s.branch],
    );
    await src.query(
      `INSERT INTO menu_item_categories (business_id, branch_id, menu_item_id, category_id) VALUES ($1, $2, $3, $4)`,
      [s.biz, s.branch, latte.id, hot.id],
    );
    const milk = await one(
      src,
      `INSERT INTO inventory_items (business_id, branch_id, name, unit) VALUES ($1, $2, 'Milk', 'ml') RETURNING id`,
      [s.biz, s.branch],
    );
    const recipe = await one(
      src,
      `INSERT INTO recipes (business_id, branch_id, menu_item_id, name) VALUES ($1, $2, $3, 'Latte') RETURNING id`,
      [s.biz, s.branch, latte.id],
    );
    await src.query(
      `INSERT INTO recipe_ingredients (business_id, branch_id, recipe_id, inventory_item_id, quantity) VALUES ($1, $2, $3, $4, 200)`,
      [s.biz, s.branch, recipe.id, milk.id],
    );
    await src.query(
      `INSERT INTO dining_tables (business_id, branch_id, table_number, label, qr_token, status)
       VALUES ($1, $2, 7, 'Terrace 7', 'computer-token-7', 'occupied')`,
      [s.biz, s.branch],
    );
    await src.query(
      `INSERT INTO branch_images (business_id, branch_id, kind, ref_id, mime, data, bytes)
       VALUES ($1, $2, 'menu_item', $3, 'image/jpeg', 'AAAA', 3)`,
      [s.biz, s.branch, latte.id],
    );
    // Orders are never carried.
    await src.query(`INSERT INTO orders (business_id, branch_id) VALUES ($1, $2)`, [s.biz, s.branch]).catch(() => undefined);

    // The live server: the same café (other ids) and another café that has
    // an item with the very same name.
    l = await cafe(live, "Fikre Cafe");
    liveHot = (
      await one(
        live,
        `INSERT INTO categories (business_id, branch_id, name, slug) VALUES ($1, $2, 'Hot drinks', 'hot') RETURNING id`,
        [l.biz, l.branch],
      )
    ).id;
    liveMacchiato = (
      await one(
        live,
        `INSERT INTO menu_items (business_id, branch_id, name, category, price) VALUES ($1, $2, 'Macchiato', 'Hot drinks', 40) RETURNING id`,
        [l.biz, l.branch],
      )
    ).id;
    other = await cafe(live, "Other Cafe");
    await live.query(
      `INSERT INTO menu_items (business_id, branch_id, name, category, price) VALUES ($1, $2, 'Macchiato', 'Hot drinks', 99)`,
      [other.biz, other.branch],
    );
    await live.query(
      `INSERT INTO categories (business_id, branch_id, name, slug) VALUES ($1, $2, 'Hot drinks', 'hot')`,
      [other.biz, other.branch],
    );
  });

  it("exports only what changed, for that café", async () => {
    const { doc } = await exportTo({ business: "Fikre Cafe", since: SINCE });
    const tables = doc.rows.map((r: { table: string }) => r.table).sort();
    expect(tables).toEqual(
      [
        "branch_images",
        "dining_tables",
        "inventory_items",
        "menu_item_categories",
        "menu_items",
        "menu_items",
        "recipe_ingredients",
        "recipes",
      ].sort(),
    );
    // the unchanged category is only named, so the server can find its own
    expect(doc.refs).toEqual([expect.objectContaining({ table: "categories", key: { slug: "hot" } })]);
    const table = doc.rows.find((r: { table: string }) => r.table === "dining_tables");
    expect(table.values.qr_token).toBeUndefined();
    expect(table.values.status).toBeUndefined();
    const macchiato = doc.rows.find((r: { label: string }) => r.label === "Macchiato");
    expect(macchiato.isNew).toBe(false);
  });

  it("check changes nothing; apply puts it in the right café only, once", async () => {
    await exportTo({ business: "Fikre Cafe", since: SINCE });
    const before = await one(live, `SELECT count(*)::int AS n FROM menu_items`);

    const dry = await apply(true);
    expect(dry).toEqual([expect.objectContaining({ status: "would-apply" })]);
    expect((await one(live, `SELECT count(*)::int AS n FROM menu_items`)).n).toBe(before.n);

    const res = await apply();
    expect(res).toEqual([expect.objectContaining({ status: "applied" })]);

    // the edited item: found by name, updated in place
    const m = await one(live, `SELECT price, business_id FROM menu_items WHERE id = $1`, [liveMacchiato]);
    expect(Number(m.price)).toBe(45);
    // the other café's item with the same name is untouched
    const o = await one(live, `SELECT price FROM menu_items WHERE business_id = $1`, [other.biz]);
    expect(Number(o.price)).toBe(99);
    expect((await one(live, `SELECT count(*)::int AS n FROM menu_items WHERE business_id = $1`, [other.biz])).n).toBe(1);

    // the new item, its section link, recipe and photo all point at live rows
    const latte = await one(live, `SELECT * FROM menu_items WHERE name = 'Latte'`);
    expect(latte.business_id).toBe(l.biz);
    expect(latte.branch_id).toBe(l.branch);
    expect(latte.meta).toEqual({ qr_hidden: false });
    const link = await one(live, `SELECT * FROM menu_item_categories WHERE menu_item_id = $1`, [latte.id]);
    expect(link.category_id).toBe(liveHot);
    const recipe = await one(live, `SELECT * FROM recipes WHERE menu_item_id = $1`, [latte.id]);
    expect(recipe.branch_id).toBe(l.branch);
    const ing = await one(
      live,
      `SELECT ri.quantity, ii.name, ii.business_id FROM recipe_ingredients ri JOIN inventory_items ii ON ii.id = ri.inventory_item_id WHERE ri.recipe_id = $1`,
      [recipe.id],
    );
    expect(ing).toEqual({ quantity: 200, name: "Milk", business_id: l.biz });
    const img = await one(live, `SELECT ref_id, business_id FROM branch_images WHERE kind = 'menu_item'`);
    expect(img).toEqual({ ref_id: latte.id, business_id: l.biz });
    // a new table gets its own QR code and is free, not the computer's
    const t = await one(live, `SELECT qr_token, status, label FROM dining_tables WHERE table_number = 7`);
    expect(t.label).toBe("Terrace 7");
    expect(t.qr_token).not.toBe("computer-token-7");
    expect(t.status).toBe("available");
    // nothing live was carried
    expect((await one(live, `SELECT count(*)::int AS n FROM orders`)).n).toBe(0);

    // a second deploy does nothing
    const count = await one(live, `SELECT count(*)::int AS n FROM menu_items`);
    expect(await apply()).toEqual([]);
    expect((await one(live, `SELECT count(*)::int AS n FROM menu_items`)).n).toBe(count.n);
  });

  it("an edited thing the server does not have stops the whole file", async () => {
    await src.query(
      `INSERT INTO menu_items (business_id, branch_id, name, category, price, created_at, updated_at)
       VALUES ($1, $2, 'Old tea', 'Hot drinks', 20, $3, now())`,
      [s.biz, s.branch, OLD],
    );
    await src.query(
      `INSERT INTO menu_items (business_id, branch_id, name, category, price) VALUES ($1, $2, 'Brand new juice', 'Juice', 70)`,
      [s.biz, s.branch],
    );
    await exportTo({ business: "Fikre Cafe", since: SINCE });
    const res = await apply();
    expect(res[0].status).toBe("failed");
    expect(res[0].reason).toMatch(/Old tea.*server does not have it/);
    // all or nothing: the new juice did not arrive either
    expect((await one(live, `SELECT count(*)::int AS n FROM menu_items WHERE name = 'Brand new juice'`)).n).toBe(0);
    expect((await one(live, `SELECT count(*)::int AS n FROM data_changes.applied`)).n).toBe(1);
    await src.query(`DELETE FROM menu_items WHERE name IN ('Old tea', 'Brand new juice')`);
  });

  it("two matching rows on the server: it won't guess", async () => {
    await live.query(
      `INSERT INTO menu_items (business_id, branch_id, name, category, price) VALUES ($1, $2, 'Macchiato', 'Hot drinks', 41)`,
      [l.biz, l.branch],
    );
    await src.query(`UPDATE menu_items SET price = 47, updated_at = now() WHERE name = 'Macchiato'`);
    await exportTo({ business: "Fikre Cafe", since: SINCE });
    const res = await apply();
    expect(res.at(-1).status).toBe("failed");
    expect(res.at(-1).reason).toMatch(/more than one/);
    expect(Number((await one(live, `SELECT price FROM menu_items WHERE id = $1`, [liveMacchiato])).price)).toBe(45);
    await live.query(`DELETE FROM menu_items WHERE business_id = $1 AND price = 41`, [l.biz]);
  });

  it("a row whose id belongs to another café on the server stops the file", async () => {
    const otherItem = await one(live, `SELECT id FROM menu_items WHERE business_id = $1`, [other.biz]);
    // A computer row with the same id as the other café's item.
    await src.query(
      `INSERT INTO menu_items (id, business_id, branch_id, name, price) VALUES ($1, $2, $3, 'Sneaky', 1)`,
      [otherItem.id, s.biz, s.branch],
    );
    await exportTo({ business: "Fikre Cafe", since: SINCE });
    const res = await apply();
    expect(res.at(-1).status).toBe("failed");
    expect(res.at(-1).reason).toMatch(/another café/);
    expect(Number((await one(live, `SELECT price FROM menu_items WHERE id = $1`, [otherItem.id])).price)).toBe(99);
    await src.query(`DELETE FROM menu_items WHERE id = $1`, [otherItem.id]);
  });

  it("a café the server does not have is skipped and waits", async () => {
    const c = await cafe(src, "Not Live Yet");
    await src.query(`INSERT INTO menu_items (business_id, branch_id, name) VALUES ($1, $2, 'Water')`, [c.biz, c.branch]);
    await exportTo({ business: "Not Live Yet", since: SINCE });
    const res = await apply();
    expect(res.at(-1).status).toBe("skipped");
    expect((await one(live, `SELECT count(*)::int AS n FROM menu_items WHERE name = 'Water'`)).n).toBe(0);
  });

  it("on deploy nothing is applied until someone confirms", async () => {
    await src.query(
      `INSERT INTO menu_items (business_id, branch_id, name, category, price) VALUES ($1, $2, 'Deploy tea', 'Hot drinks', 30)`,
      [s.biz, s.branch],
    );
    const { file } = await exportTo({ business: "Fikre Cafe", since: SINCE });
    for (const f of readdirSync(dir)) if (join(dir, f) !== file) rmSync(join(dir, f));
    const name = file.split(/[\\/]/).pop();
    const lines: string[] = [];
    const log = (l: string) => lines.push(l);
    const tea = () => one(live, `SELECT count(*)::int AS n FROM menu_items WHERE name = 'Deploy tea'`);

    const was = process.env.DATA_CHANGES_AUTO_APPLY;
    try {
      delete process.env.DATA_CHANGES_AUTO_APPLY;
      await dc.applyOnDeploy({ url: LIVE, dir, log });
      expect((await tea()).n).toBe(0);
      expect(lines.join("\n")).toMatch(/1 data-change file\(s\) wait for a confirmation; nothing was applied/);
      expect(lines.join("\n")).toContain(name);

      process.env.DATA_CHANGES_AUTO_APPLY = "false";
      await dc.applyOnDeploy({ url: LIVE, dir, log });
      expect((await tea()).n).toBe(0);

      // the person confirms (what "apply --yes" runs)
      await apply();
      expect((await tea()).n).toBe(1);
      lines.length = 0;
      await dc.applyOnDeploy({ url: LIVE, dir, log });
      expect(lines).toEqual([]); // nothing waits any more

      // only DATA_CHANGES_AUTO_APPLY=true applies on deploy without asking
      await src.query(`UPDATE menu_items SET price = 33, updated_at = now() WHERE name = 'Deploy tea'`);
      const second = await exportTo({ business: "Fikre Cafe", since: SINCE });
      for (const f of readdirSync(dir)) if (join(dir, f) !== second.file) rmSync(join(dir, f));
      process.env.DATA_CHANGES_AUTO_APPLY = "true";
      await dc.applyOnDeploy({ url: LIVE, dir, log });
      expect(Number((await one(live, `SELECT price FROM menu_items WHERE name = 'Deploy tea'`)).price)).toBe(33);
    } finally {
      if (was === undefined) delete process.env.DATA_CHANGES_AUTO_APPLY;
      else process.env.DATA_CHANGES_AUTO_APPLY = was;
    }
  });

  it("a file changed after it was applied is not applied again", async () => {
    await src.query(`UPDATE menu_items SET price = 48, updated_at = now() WHERE name = 'Macchiato'`);
    await src.query(`DELETE FROM menu_items WHERE name = 'Sneaky'`);
    const { file } = await exportTo({ business: "Fikre Cafe", since: SINCE });
    // the failed files from the tests above wait in front; only keep this one
    for (const f of readdirSync(dir)) if (join(dir, f) !== file) rmSync(join(dir, f));
    const ok = await apply();
    expect(ok.at(-1).status).toBe("applied");
    expect(Number((await one(live, `SELECT price FROM menu_items WHERE id = $1`, [liveMacchiato])).price)).toBe(48);
    const doc = JSON.parse(readFileSync(file, "utf8"));
    doc.rows.find((r: { label: string }) => r.label === "Macchiato").values.price = "1.00";
    writeFileSync(file, JSON.stringify(doc));
    const res = await apply();
    expect(res).toEqual([expect.objectContaining({ status: "changed-after-apply" })]);
    expect(Number((await one(live, `SELECT price FROM menu_items WHERE id = $1`, [liveMacchiato])).price)).toBe(48);
  });
});
