import { expect, test } from "@playwright/test";

// Owner's Store: Store → Store locations → add a store → open it → "New item"
// (name, unit, how many, low stock alert), pick the same item again from the
// list, add more, change the amount. Needs the QR demo seed.

const OWNER_USER = process.env.E2E_OWNER_USER || "owner";
const OWNER_PASS = process.env.E2E_OWNER_PASS || "owner123";
const SHOTS = process.env.E2E_SHOTS; // folder for screenshots (optional)

test.skip(!process.env.E2E_GUEST_URL, "Needs the QR demo seed (set E2E_GUEST_URL)");
test.use({ viewport: { width: 1280, height: 900 } });

test("owner adds a store, then items in it", async ({ page }) => {
  const shot = async (name: string) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  };
  const name = `Test sugar ${Date.now()}`;

  await page.goto("/login");
  await page.getByRole("textbox", { name: "Username" }).fill(OWNER_USER);
  await page.getByRole("textbox", { name: "Password" }).fill(OWNER_PASS);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/dashboard/);

  // The Store opens from its home card and shows one card: Store locations.
  await page.getByRole("navigation", { name: "Places" }).getByRole("link", { name: "Store" }).click();
  await page.waitForURL(/\/dashboard\/store$/);
  await shot("1-store");
  await page.getByRole("link", { name: /Store locations/ }).click();
  await page.waitForURL(/\/dashboard\/store\/locations$/);

  // A store of its own, so the test never touches real stock.
  const first = `Test store ${Date.now()}`;
  const place = `${first} B`;
  const addPlace = page.getByRole("dialog", { name: "Add store" });
  const none = page.getByText("No stores yet");
  await expect(none.or(page.getByRole("article").first())).toBeVisible();
  if (await none.isVisible()) {
    // The first store becomes the main one, which can't be deleted.
    await page.getByRole("button", { name: "Add store" }).click();
    await addPlace.getByRole("textbox").fill("Main store");
    await addPlace.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("article", { name: "Main store" })).toBeVisible();
  }
  await page.getByRole("button", { name: "Add store" }).click();
  // Adding a store asks only for its name.
  await expect(addPlace.getByRole("textbox")).toHaveCount(1);
  await expect(addPlace.getByRole("combobox")).toHaveCount(0);
  await addPlace.getByRole("textbox").fill(first);
  await addPlace.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("article", { name: first })).toBeVisible();

  // Rename it: the name the server saves is the one typed.
  await page.getByRole("button", { name: `Edit ${first}` }).click();
  const editPlace = page.getByRole("dialog", { name: "Edit store" });
  await editPlace.getByRole("textbox").fill(place);
  await editPlace.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Store saved")).toBeVisible();
  const placeCard = page.getByRole("article", { name: place });
  await expect(placeCard).toBeVisible();
  await shot("2-locations");

  // Open the store.
  await placeCard.getByRole("link", { name: `Open ${place}` }).click();
  await expect(page.getByRole("heading", { name: place, level: 1 })).toBeVisible();

  // New item: just name, unit, how many, low stock alert.
  await page.getByRole("button", { name: "New item" }).first().click();
  let create = page.getByRole("dialog", { name: "New item" });
  await create.getByLabel("Name").fill(name);
  await create.getByRole("combobox").selectOption("kg");
  await create.getByLabel("How many").fill("5");
  await create.getByLabel("Low stock alert").fill("2");
  await shot("3-new-item");
  await create.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText(`${name} added to ${place}`)).toBeVisible();
  const row = page.getByRole("article", { name });
  await expect(row).toContainText("5 kg");

  // Pick it again from the store's list: the unit fills in by itself.
  await page.getByRole("button", { name: "New item" }).first().click();
  create = page.getByRole("dialog", { name: "New item" });
  await create.getByRole("button", { name: "Show this store's items" }).click();
  await create.getByRole("option", { name: new RegExp(name) }).click();
  await expect(create.getByText("Known item. What you enter is added to it.")).toBeVisible();
  await expect(create.getByRole("combobox")).toHaveCount(0);
  await expect(create.getByLabel("Low stock alert")).toHaveValue("2");
  await create.getByLabel("How many").fill("3");
  await shot("4-known-item");
  await create.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText(`Added 3 kg of ${name}`)).toBeVisible();
  await expect(row).toContainText("8 kg");

  // "Add" on the card.
  await row.getByRole("button", { name: "Add" }).click();
  const more = page.getByRole("dialog", { name: `Add ${name}` });
  await more.getByRole("spinbutton").fill("2");
  await more.getByRole("button", { name: "Add", exact: true }).click();
  await expect(row).toContainText("10 kg");
  await shot("5-store-page");

  // The store page holds only what is needed: no tool links, two buttons per item.
  for (const gone of ["Move items", "Item history", "Pack contents", "Add many items"])
    await expect(page.getByRole("link", { name: gone })).toHaveCount(0);
  await expect(row.getByRole("button")).toHaveCount(2);

  // Managers fix everything in one form: here the exact amount.
  await row.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit item" });
  await expect(edit.getByLabel("How many now")).toHaveValue("10");
  await edit.getByLabel("How many now").fill("5");
  await edit.getByRole("button", { name: "One less" }).click();
  await shot("6-edit-item");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Item saved")).toBeVisible();
  await expect(row).toContainText("4 kg");

  // Clean up: the item, then the store.
  await row.getByRole("button", { name: "Edit" }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("dialog", { name: "Edit item" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Item deleted")).toBeVisible();

  await page.getByRole("link", { name: "Store locations" }).first().click();
  await page.waitForURL(/\/dashboard\/store\/locations$/);
  await page.getByRole("button", { name: `Edit ${place}` }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("dialog", { name: "Edit store" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Store deleted")).toBeVisible();
});
