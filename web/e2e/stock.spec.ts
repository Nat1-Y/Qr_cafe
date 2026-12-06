import { expect, test } from "@playwright/test";

// Owner's Store: add an item to a stock place, then change its amount
// using the buying unit (1 kg = 1000 g). Needs the QR demo seed.

const OWNER_USER = process.env.E2E_OWNER_USER || "owner";
const OWNER_PASS = process.env.E2E_OWNER_PASS || "owner123";

test.skip(!process.env.E2E_GUEST_URL, "Needs the QR demo seed (set E2E_GUEST_URL)");
test.use({ viewport: { width: 1280, height: 900 } });

test("owner adds a stock item and changes its amount", async ({ page }) => {
  const name = `Test sugar ${Date.now()}`;

  await page.goto("/login");
  await page.getByRole("textbox", { name: "Username" }).fill(OWNER_USER);
  await page.getByRole("textbox", { name: "Password" }).fill(OWNER_PASS);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/dashboard/);

  // A stock place of its own, so the test never touches real stock.
  const place = `Test store ${Date.now()}`;
  // The Store is not in the side menu for owners: it opens from its home card.
  await page.getByRole("navigation", { name: "Places" }).getByRole("link", { name: "Store" }).click();
  await page.waitForURL(/\/dashboard\/store$/);
  const storeTabs = page.getByRole("navigation", { name: "Store", exact: true });
  await storeTabs.getByRole("link", { name: "Store locations" }).click();
  await page.getByRole("button", { name: "Add stock place" }).click();
  const addPlace = page.getByRole("dialog", { name: "Add stock place" });
  await addPlace.getByRole("textbox").first().fill(place);
  await addPlace.getByRole("button", { name: "Save" }).click();
  const placeCard = page.getByRole("article", { name: place });
  await expect(placeCard).toBeVisible();

  // "See items" opens Inventory on that place.
  await placeCard.getByRole("link", { name: "See items" }).click();
  await expect(page.getByRole("tab", { name: place })).toHaveAttribute("aria-selected", "true");

  // New item: bought by the kg, counted in grams.
  await page.getByRole("button", { name: "New item" }).click();
  const create = page.getByRole("dialog");
  await create.getByRole("textbox").first().fill(name);
  const selects = create.getByRole("combobox");
  await selects.nth(0).selectOption("g");
  await selects.nth(1).selectOption("kg");
  await expect(create.getByRole("spinbutton").first()).toHaveValue("1000");
  await create.getByRole("button", { name: "Add item" }).click();
  await expect(page.getByText("Item added")).toBeVisible();

  // Set the amount to 2 kg → saved as 2000 g.
  const row = page.getByRole("article", { name });
  await row.getByRole("button", { name: "Change" }).click();
  const adjust = page.getByRole("dialog");
  await adjust.getByRole("spinbutton").fill("2");
  await adjust.getByRole("combobox").selectOption("purchase");
  await expect(adjust.getByText("2000 g")).toBeVisible();
  await adjust.getByRole("button", { name: "Save amount" }).click();
  await expect(page.getByText("Stock saved")).toBeVisible();
  await expect(row).toContainText("2000 g");

  // Clean up.
  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Item deleted")).toBeVisible();
});
