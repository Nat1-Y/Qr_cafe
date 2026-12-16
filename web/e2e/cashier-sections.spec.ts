import { expect, test, type Page } from "@playwright/test";

// The owner adds a cashier for Drinks only. A waiter sends one order with food
// and a drink. The Drinks cashier sees and collects only the drink, the main
// cashier ("All sections") collects the rest. Needs the QR demo seed.

const SETUP_CODE = process.env.E2E_SETUP_CODE || "BUNADEMO2026";
const OWNER_USER = process.env.E2E_OWNER_USER || "owner";
const OWNER_PASS = process.env.E2E_OWNER_PASS || "owner123";
const WAITER = process.env.E2E_WAITER || "Dawit";
const WAITER_PIN = process.env.E2E_WAITER_PIN || "1234";
const SHOTS = process.env.E2E_SHOTS; // folder for screenshots (optional)
const TABLE = "5";

test.skip(!process.env.E2E_GUEST_URL, "Needs the QR demo seed (set E2E_GUEST_URL)");

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function enroll(page: Page, path: "/waiter" | "/cashier") {
  await page.goto(path);
  await page.getByRole("textbox", { name: "Setup code" }).fill(SETUP_CODE);
  await page.getByRole("button", { name: "Set up this device" }).click();
}

test("a cashier sees and collects only their own section", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  const drinks = `Dr${stamp} Cashier`;
  const main = `Mn${stamp} Cashier`;

  // --- Owner adds both cashiers ---
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Username" }).fill(OWNER_USER);
  await page.getByRole("textbox", { name: "Password" }).fill(OWNER_PASS);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Places" })).toBeVisible();

  for (const [name, section] of [
    [drinks, /^Drinks$/],
    [main, /^All sections/],
  ] as const) {
    await page.goto("/dashboard/staff");
    await page.getByRole("button", { name: "Add staff" }).first().click();
    const form = page.getByRole("dialog", { name: "Add staff" });
    await form.getByPlaceholder("For example Abebe Kebede").fill(name);
    await form.getByRole("button", { name: "Cashier", exact: true }).click();
    await form.getByPlaceholder("0000").fill("4821");
    await expect(form.getByRole("button", { name: "Drinks", exact: true })).toBeVisible();
    // Nothing is chosen for them: adding without a section is refused.
    await form.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("Pick a section, or tap All sections.").first()).toBeVisible();
    await form.getByRole("button", { name: section }).click();
    await shot(page, section.source.includes("All") ? "sections-2-all" : "sections-1-one");
    await form.getByRole("button", { name: "Add", exact: true }).click();
    await expect(form).toBeHidden();
  }

  // --- Waiter: food 180 + drink 55 ---
  const waiterCtx = await browser.newContext({ viewport: { width: 412, height: 900 } });
  const waiter = await waiterCtx.newPage();
  await enroll(waiter, "/waiter");
  await waiter.getByRole("button", { name: WAITER }).click();
  for (const d of WAITER_PIN) await waiter.getByRole("button", { name: d, exact: true }).click();
  await waiter.waitForURL(/\/waiter\/create-order/);
  await waiter.getByRole("button", { name: "Table", exact: true }).click();
  await waiter.getByRole("dialog", { name: "Pick a table" }).getByRole("button", { name: TABLE, exact: true }).click();
  await waiter.getByRole("button", { name: "Add Shiro" }).click();
  await waiter.getByRole("button", { name: "Add Spris", exact: true }).click();
  await waiter.getByRole("button", { name: /^2 235 ETB/ }).click();
  await waiter.getByRole("button", { name: "Place order" }).click();
  await waiter.getByRole("button", { name: "Yes, send order" }).click();
  await expect(waiter.getByRole("heading", { name: "Check your order" })).toBeHidden();
  await waiterCtx.close();

  const openTill = async (name: string) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const till = await ctx.newPage();
    await enroll(till, "/cashier");
    await till.getByRole("button", { name: new RegExp(name) }).click();
    await till.getByLabel("PIN", { exact: true }).fill("4821");
    await till.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(till.getByRole("heading", { name: /^Hello/, level: 1 })).toBeVisible();
    return { ctx, till };
  };

  // --- Drinks cashier: 55, and no food anywhere ---
  const d = await openTill(drinks);
  const mine = d.till.getByRole("listitem").filter({ hasText: `Table ${TABLE}` }).filter({ hasText: "Spris" }).first();
  await expect(mine).toContainText("55 ETB");
  await expect(d.till.getByText("Shiro")).toHaveCount(0);
  await expect(mine.getByRole("button", { name: "Cancel order" })).toHaveCount(0);
  await shot(d.till, "sections-3-drinks-cashier");
  await mine.getByRole("button", { name: /^Take payment/ }).click();
  await d.till.getByRole("button", { name: "Confirm payment", exact: true }).last().click();
  await expect(d.till.getByText(/paid — 55 ETB/)).toBeVisible();
  await shot(d.till, "sections-4-drinks-paid");
  await d.till.goto("/cashier/employees");
  await shot(d.till, "sections-5-waiters");
  await d.ctx.close();

  // --- Main cashier: only the 180 that is left ---
  const m = await openTill(main);
  const rest = m.till.getByRole("listitem").filter({ hasText: `Table ${TABLE}` }).filter({ hasText: "Shiro" }).first();
  await expect(rest).toContainText("180 ETB");
  await expect(rest).toContainText("55 ETB already paid");
  await shot(m.till, "sections-6-main-cashier");
  await rest.getByRole("button", { name: "Take payment", exact: true }).click();
  await m.till.getByRole("button", { name: "Confirm payment", exact: true }).last().click();
  await expect(m.till.getByText(/paid — 180 ETB/)).toBeVisible();
  await m.ctx.close();
});
