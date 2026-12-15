import { expect, test } from "@playwright/test";

// Owner's Menu: tap a section → tap an item → change it. Sections are the only
// grouping the owner sees. Adds a section and an item of its own, moves the
// item to another section, then deletes it. Needs the QR demo seed.

const OWNER_USER = process.env.E2E_OWNER_USER || "owner";
const OWNER_PASS = process.env.E2E_OWNER_PASS || "owner123";
const SHOTS = process.env.E2E_SHOTS; // folder for screenshots (optional)

test.skip(!process.env.E2E_GUEST_URL, "Needs the QR demo seed (set E2E_GUEST_URL)");

test("owner adds an item, moves it to another section, deletes it", async ({ page }) => {
  const shot = async (name: string) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
  };
  const stamp = Date.now();
  const section = `Test bar ${stamp}`;
  const dish = `Test drink ${stamp}`;

  await page.goto("/login");
  await page.getByRole("textbox", { name: "Username" }).fill(OWNER_USER);
  await page.getByRole("textbox", { name: "Password" }).fill(OWNER_PASS);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Places" })).toBeVisible();

  // The Menu shows sections only: no categories anywhere.
  await page.goto("/dashboard/menu");
  const tiles = page.getByRole("button", { name: /menu items?$/ });
  await expect(tiles.first()).toBeVisible();
  await expect(page.getByText("Categories")).toHaveCount(0);
  const other = (await tiles.first().innerText()).split("\n")[0].trim();
  await shot("menu-1-sections");

  // Add a section: it opens, empty.
  await page.getByRole("button", { name: "New section" }).click();
  const sectionForm = page.getByRole("dialog", { name: "New section" });
  await sectionForm.getByRole("textbox").fill(section);
  await sectionForm.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/section=/);
  await expect(page.getByRole("heading", { name: section })).toBeVisible();
  await expect(page.getByText("Nothing here yet")).toBeVisible();

  // Add an item: the open section is already picked.
  await page.getByRole("button", { name: "Add to menu" }).first().click();
  const add = page.getByRole("dialog", { name: "Add an item" });
  await expect(add.getByRole("button", { name: section })).toHaveAttribute("aria-pressed", "true");
  await add.getByLabel("Name").fill(dish);
  await add.getByLabel("Price (ETB)").fill("60");
  await shot("menu-2-add");
  await add.getByRole("button", { name: "Add to menu" }).click();
  const item = page.getByRole("button", { name: `Edit ${dish}` });
  const card = page.getByRole("article", { name: dish });
  await expect(item).toContainText("60");

  // The recipe opens straight from the card.
  await card.getByRole("button", { name: "Recipe" }).click();
  await expect(page.getByRole("dialog", { name: /^Recipe/ })).toBeVisible();
  await shot("menu-recipe");
  await page.keyboard.press("Escape");

  // Change the price and move it to another section.
  await item.click();
  const edit = page.getByRole("dialog", { name: "Change item" });
  await edit.getByLabel("Price (ETB)").fill("75");
  await edit.getByRole("button", { name: other, exact: true }).click();
  await shot("menu-3-edit");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Nothing here yet")).toBeVisible();

  // The phone's Back button goes back to the sections; the item moved.
  await page.goBack();
  await expect(page.getByRole("button", { name: "New section" })).toBeVisible();
  await page.getByRole("button", { name: new RegExp(`^${other}`) }).first().click();
  await expect(item).toContainText("75");
  await shot("menu-4-section");

  // Search finds it from anywhere and says which section it is in.
  await page.getByRole("searchbox", { name: "Find an item" }).fill(dish);
  await expect(item).toContainText(other);

  // Delete is on the card, and asks first.
  await card.getByRole("button", { name: "Delete" }).click();
  await shot("menu-5-delete");
  await page.getByRole("dialog", { name: `Delete ${dish}?` }).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("No item found")).toBeVisible();
});
