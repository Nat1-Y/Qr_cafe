import { expect, test, type Page } from "@playwright/test";

// Staff path, end to end: a waiter sends an order from the web waiter app,
// the cashier sees it on the Till, takes the payment, and it moves to
// "Recent payments". Needs the QR demo seed (scripts/seedQrDemo.ts).

const SETUP_CODE = process.env.E2E_SETUP_CODE || "BUNADEMO2026";
const WAITER = process.env.E2E_WAITER || "Dawit";
const WAITER_PIN = process.env.E2E_WAITER_PIN || "1234";
const CASHIER = process.env.E2E_CASHIER || "Selam";
const CASHIER_PASS = process.env.E2E_CASHIER_PASS || "cashier123";

test.skip(!process.env.E2E_GUEST_URL, "Needs the QR demo seed (set E2E_GUEST_URL)");

async function enroll(page: Page, path: "/waiter" | "/cashier") {
  await page.goto(path);
  await page.getByRole("textbox", { name: "Setup code" }).fill(SETUP_CODE);
  await page.getByRole("button", { name: "Set up this device" }).click();
}

test("waiter sends an order, cashier takes the payment", async ({ browser }) => {
  // A table the guest test does not use, so the two never mix.
  const table = String(1 + Math.floor(Math.random() * 2));

  // --- Waiter ---
  const waiterCtx = await browser.newContext({ viewport: { width: 412, height: 900 } });
  const waiter = await waiterCtx.newPage();
  await enroll(waiter, "/waiter");
  await waiter.getByRole("button", { name: WAITER }).click();
  for (const d of WAITER_PIN) await waiter.getByRole("button", { name: d, exact: true }).click();
  await waiter.waitForURL(/\/waiter\/create-order/);

  await waiter.getByRole("button", { name: "Table", exact: true }).click();
  await waiter.getByRole("dialog", { name: "Pick a table" }).getByRole("button", { name: table, exact: true }).click();
  await waiter.getByRole("button", { name: "Add Shiro" }).click();
  await waiter.getByRole("button", { name: "Add Spris", exact: true }).click();
  // 180 + 55
  await waiter.getByRole("button", { name: "2 235 ETB" }).click();
  await waiter.getByRole("button", { name: "Place order" }).click();
  await expect(waiter.getByRole("heading", { name: "Check your order" })).toBeVisible();
  await waiter.getByRole("button", { name: "Yes, send order" }).click();
  await expect(waiter.getByRole("heading", { name: "Check your order" })).toBeHidden();
  await waiterCtx.close();

  // --- Cashier ---
  const cashierCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const till = await cashierCtx.newPage();
  await enroll(till, "/cashier");
  await till.getByRole("button", { name: new RegExp(CASHIER) }).click();
  await till.getByRole("textbox", { name: "Password" }).fill(CASHIER_PASS);
  await till.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(till.getByRole("heading", { name: "Till", level: 1 })).toBeVisible();

  // Show only this table, then take the payment from the docked panel.
  await till.getByRole("combobox", { name: "Show one table" }).selectOption(table);
  const row = till.getByRole("listitem").filter({ hasText: `Table ${table}` }).filter({ hasText: "Shiro" }).first();
  await expect(row).toContainText("235 ETB");
  await row.getByRole("button", { name: "Confirm", exact: true }).click();

  await expect(till.getByRole("heading", { name: new RegExp(`· Table ${table}$`) })).toBeVisible();
  await till.getByRole("radio", { name: "Card" }).click();
  await till.getByRole("button", { name: "Confirm", exact: true }).last().click();

  await expect(till.getByText(/paid — 235 ETB/)).toBeVisible();
  const payments = till.locator("li").filter({ hasText: "Card" }).filter({ hasText: "235 ETB" });
  await expect(payments.first()).toBeVisible();
  await cashierCtx.close();
});
