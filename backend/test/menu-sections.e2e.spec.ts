// The owner's menu sections: change a name, delete one, and say what happens
// to its items (move them to another section, or delete them too).
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { and, eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { mainCategories, menuItems, syncEvents, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let owner: string;
const http = () => request(app.getHttpServer());
const as = (token: string) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", A.branchId).set("X-Device-Token", A.deviceToken);

const sectionId = async (slug: string) =>
  (await db.select().from(mainCategories).where(and(eq(mainCategories.branch_id, A.branchId), eq(mainCategories.slug, slug))))[0]?.id;
const item = async (id: string) => (await db.select().from(menuItems).where(eq(menuItems.id, id)))[0];
const addSection = async (name: string, slug: string) => {
  const [row] = await db
    .insert(mainCategories)
    .values({ business_id: A.businessId, branch_id: A.branchId, name, slug, display_order: 9 })
    .returning();
  return row.id;
};
const addItem = async (name: string, main_category: string) => {
  const id = randomUUID();
  await db.insert(menuItems).values({
    id, business_id: A.businessId, branch_id: A.branchId, name, price: "50.00", main_category, type: "cafe", is_available: true,
  });
  return id;
};
const updateEvents = async (id: string) =>
  (await db.select().from(syncEvents).where(eq(syncEvents.entity_id, id))).map((e) => e.event_type);

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  const username = `own-${randomUUID().slice(0, 8)}`;
  await db.insert(users).values({
    business_id: A.businessId, branch_id: null, name: "Owner", username, role: "owner", is_active: true,
    password_hash: await hash("own-pass-1234", 4),
  });
  const res = await http().post("/api/auth/login").set("X-Device-Token", A.deviceToken)
    .send({ username, password: "own-pass-1234" }).expect(201);
  owner = res.body.token.access_token;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(() => resetRateLimits(app));

describe("changing a section's name", () => {
  it("keeps the slug, so its items and cashiers stay with it", async () => {
    const id = await sectionId("barista");
    const res = await as(owner)(http().put(`/api/menu/main-categories/${id}`)).send({ name: "  Coffee bar " }).expect(200);
    expect(res.body.data.mainCategories[0]).toMatchObject({ name: "Coffee bar", slug: "barista" });
    expect((await item(A.items.macchiato)).main_category).toBe("barista");
  });

  it("moves items saved with the old name onto the slug, and tells the tills", async () => {
    const id = await addSection("Bar 3", "bar-3");
    const byName = await addItem("Ambo water", "Bar 3");
    await as(owner)(http().put(`/api/menu/main-categories/${id}`)).send({ name: "Garden bar" }).expect(200);
    expect((await item(byName)).main_category).toBe("bar-3");
    expect(await updateEvents(byName)).toContain("MENU_ITEM_UPDATED");
  });

  it("refuses an empty name or one another section has", async () => {
    const id = await sectionId("kitchen");
    const empty = await as(owner)(http().put(`/api/menu/main-categories/${id}`)).send({ name: "  " });
    expect(empty.status).toBeGreaterThanOrEqual(400);
    const same = await as(owner)(http().put(`/api/menu/main-categories/${id}`)).send({ name: "coffee BAR" });
    expect(same.status).toBeGreaterThanOrEqual(400);
    expect(same.body.message).toMatch(/already have this section/);
  });

  it("can't change another business's section", async () => {
    const B = await seedBranch();
    const [other] = await db.select().from(mainCategories).where(eq(mainCategories.branch_id, B.branchId));
    const res = await as(owner)(http().put(`/api/menu/main-categories/${other.id}`)).send({ name: "Hacked" });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect((await db.select().from(mainCategories).where(eq(mainCategories.id, other.id)))[0].name).toBe(other.name);
  });
});

describe("deleting a section", () => {
  it("deletes an empty section straight away", async () => {
    const id = await addSection("Empty corner", "empty-corner");
    await as(owner)(http().delete(`/api/menu/main-categories/${id}`)).expect(200);
    expect(await sectionId("empty-corner")).toBeUndefined();
  });

  it("asks what to do when the section still has items", async () => {
    const id = await addSection("Bar 1", "bar-1");
    const beer = await addItem("Habesha beer", "bar-1");
    const res = await as(owner)(http().delete(`/api/menu/main-categories/${id}`));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.body.message).toMatch(/still has items/);
    expect(await sectionId("bar-1")).toBe(id);
    expect(await item(beer)).toBeDefined();
  });

  it("moves the items to the section picked, and tells the tills", async () => {
    const id = await addSection("Bar 2", "bar-2");
    const beer = await addItem("Walia beer", "bar-2");
    const res = await as(owner)(http().delete(`/api/menu/main-categories/${id}?move_to=kitchen`)).expect(200);
    expect(res.body.data).toMatchObject({ items: 1, moved_to: "kitchen", items_deleted: 0 });
    expect((await item(beer)).main_category).toBe("kitchen");
    expect(await updateEvents(beer)).toContain("MENU_ITEM_UPDATED");
    expect(await sectionId("bar-2")).toBeUndefined();
  });

  it("refuses to move the items to a section that is not there", async () => {
    const id = await sectionId("bar-1");
    const res = await as(owner)(http().delete(`/api/menu/main-categories/${id}?move_to=nowhere`));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await sectionId("bar-1")).toBe(id);
  });

  it("deletes the items too when asked, like the item's own Delete button", async () => {
    const id = await sectionId("bar-1");
    const [beer] = await db.select().from(menuItems).where(eq(menuItems.main_category, "bar-1"));
    const res = await as(owner)(http().delete(`/api/menu/main-categories/${id}?items=delete`)).expect(200);
    expect(res.body.data).toMatchObject({ items: 1, items_deleted: 1 });
    expect(await item(beer.id)).toBeUndefined();
    expect(await updateEvents(beer.id)).toContain("MENU_ITEM_DELETED");
    expect(await sectionId("bar-1")).toBeUndefined();
  });
});
