// Recipes ↔ Store: a recipe is saved with checks, and selling the item uses
// stock up from the same location the recipe screen shows — the location of
// the item's section, or the main location, or the one the owner picked.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { and, eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { inventoryStock, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";
import { resolveRecipeLocation } from "../src/modules/recipes/recipe-location";

let app: INestApplication;
let A: BranchFixture;
let token: string;
const http = () => request(app.getHttpServer());
const as = (r: request.Test) => r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", A.branchId);

let mainId: string;
let barId: string;
let milkId: string;

const stockAt = async (itemId: string, locationId: string) => {
  const [row] = await db
    .select({ quantity: inventoryStock.quantity })
    .from(inventoryStock)
    .where(and(eq(inventoryStock.inventory_item_id, itemId), eq(inventoryStock.location_id, locationId)));
  return Number(row?.quantity ?? 0);
};

const sellMacchiato = (quantity: number) =>
  http()
    .post("/api/orders/cafe")
    .set("X-Device-Token", A.deviceToken)
    .send({
      employee_id: A.waiterId,
      waiter_id: A.waiterId,
      created_by_id: A.waiterId,
      type: "cafe",
      table_number: 3,
      items: [
        {
          menu_item_id: A.items.macchiato,
          menu_item_name: "Macchiato",
          quantity,
          unit_price: 60,
          subtotal: 60 * quantity,
          main_category: "barista",
          item_type: "beverage",
        },
      ],
      total_amount: 60 * quantity,
    });

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  const username = `recipe-owner-${randomUUID().slice(0, 8)}`;
  await db.insert(users).values({
    business_id: A.businessId,
    name: "Owner",
    username,
    password_hash: await hash("owner-pass", 4),
    role: "owner",
    is_active: true,
  });
  token = (await http().post("/api/auth/login").send({ username, password: "owner-pass" }).expect(201)).body.token
    .access_token;

  mainId = (
    await as(http().post("/api/stock-locations"))
      .send({ name: "Main store", location_type: "storage", is_default: true })
      .expect(201)
  ).body.data.location.id;
  // The Bar is linked to the "barista" section (Macchiato's section).
  barId = (
    await as(http().post("/api/stock-locations"))
      .send({ name: "Bar", location_type: "prep_station", linked_main_category_slug: "barista" })
      .expect(201)
  ).body.data.location.id;

  milkId = (
    await as(http().post("/api/inventory"))
      .send({
        name: `Milk ${randomUUID().slice(0, 6)}`,
        unit: "litre",
        base_unit: "ml",
        pieces_per_unit: 1000,
        stock_by_location: [
          { location_id: barId, quantity: 1000 },
          { location_id: mainId, quantity: 5000 },
        ],
      })
      .expect(201)
  ).body.data.item.id;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Recipes and the Store", () => {
  it("shows where a new recipe would take stock from", async () => {
    const res = await as(http().get(`/api/recipes/menu-item/${A.items.macchiato}`)).expect(200);
    expect(res.body.data.recipe).toBeNull();
    expect(res.body.data.stock_source).toMatchObject({ location_id: barId, location_name: "Bar", reason: "section" });
  });

  it("refuses a recipe with bad amounts, unknown items or no picked location", async () => {
    const url = `/api/recipes/menu-item/${A.items.macchiato}`;
    await as(http().put(url)).send({ ingredients: [{ inventory_item_id: milkId, quantity: 0 }] }).expect(400);
    await as(http().put(url)).send({ ingredients: [{ inventory_item_id: randomUUID(), quantity: 10 }] }).expect(400);
    await as(http().put(url)).send({ ingredients: [{ inventory_item_id: "", quantity: 10 }] }).expect(400);
    await as(http().put(url))
      .send({ deduct_strategy: "fixed_location", ingredients: [{ inventory_item_id: milkId, quantity: 10 }] })
      .expect(400);
    await as(http().put(url))
      .send({ deduct_strategy: "somewhere", ingredients: [{ inventory_item_id: milkId, quantity: 10 }] })
      .expect(400);
    // Nothing was saved.
    const res = await as(http().get(url)).expect(200);
    expect(res.body.data.recipe).toBeNull();
  });

  it("saves a recipe: whole amounts, the same item twice is added together", async () => {
    const res = await as(http().put(`/api/recipes/menu-item/${A.items.macchiato}`))
      .send({
        ingredients: [
          { inventory_item_id: milkId, quantity: 120.4 },
          { inventory_item_id: milkId, quantity: 30 },
        ],
      })
      .expect(200);
    const recipe = res.body.data.recipe;
    expect(recipe.name).toBe("Macchiato");
    expect(recipe.deduct_strategy).toBe("by_menu_category");
    expect(recipe.ingredients).toHaveLength(1);
    expect(recipe.ingredients[0]).toMatchObject({ inventory_item_id: milkId, quantity: 150, base_unit: "ml" });

    // Saving again replaces it (no "already has a recipe" error).
    const again = await as(http().put(`/api/recipes/menu-item/${A.items.macchiato}`))
      .send({ ingredients: [{ inventory_item_id: milkId, quantity: 150 }] })
      .expect(200);
    expect(again.body.data.recipe.id).toBe(recipe.id);

    const list = await as(http().get("/api/recipes")).expect(200);
    expect(list.body.data.recipes.map((r: { menu_item_id: string }) => r.menu_item_id)).toContain(A.items.macchiato);
  });

  it("selling uses stock up from the section's location", async () => {
    await sellMacchiato(2).expect(201);
    expect(await stockAt(milkId, barId)).toBe(700);
    expect(await stockAt(milkId, mainId)).toBe(5000);

    // "How many can we make" counts the same location: 700 / 150 = 4.
    const avail = await as(http().get("/api/inventory/menu-availability")).expect(200);
    const mac = avail.body.data.items.find((i: { menu_item_id: string }) => i.menu_item_id === A.items.macchiato);
    expect(mac).toMatchObject({ makeable: 4, status: "low" });
  });

  it("a picked location is used, and a turned-off one falls back to the section", async () => {
    await as(http().put(`/api/recipes/menu-item/${A.items.macchiato}`))
      .send({ deduct_strategy: "fixed_location", deduct_from_location_id: mainId })
      .expect(200);
    const shown = await as(http().get(`/api/recipes/menu-item/${A.items.macchiato}`)).expect(200);
    expect(shown.body.data.stock_source).toMatchObject({ location_id: mainId, reason: "picked" });

    await sellMacchiato(1).expect(201);
    expect(await stockAt(milkId, mainId)).toBe(4850);
    expect(await stockAt(milkId, barId)).toBe(700);

    // The shared rule: a picked location that is turned off is skipped.
    const pick = resolveRecipeLocation(
      { deduct_strategy: "fixed_location", deduct_from_location_id: "gone" },
      { main_category: "BARISTA" },
      [
        { id: "gone", is_active: false, linked_main_category_slug: null },
        { id: "main", is_default: true, is_active: true },
        { id: "bar", is_active: true, linked_main_category_slug: "barista" },
      ],
    );
    expect(pick).toMatchObject({ location: { id: "bar" }, reason: "section" });
  });

  it("deleting the recipe stops using stock", async () => {
    const { body } = await as(http().get(`/api/recipes/menu-item/${A.items.macchiato}`)).expect(200);
    await as(http().delete(`/api/recipes/${body.data.recipe.id}`)).expect(200);
    await sellMacchiato(1).expect(201);
    expect(await stockAt(milkId, mainId)).toBe(4850);
    expect(await stockAt(milkId, barId)).toBe(700);
  });
});
