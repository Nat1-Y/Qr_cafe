import { expect, test } from "@playwright/test";

// The money path, end to end: a guest scans the café QR, picks a table,
// orders, pays (test gateway), and the owner sees the paid order on the
// dashboard with the same total. Needs the QR demo seed (scripts/seedQrDemo.ts).

const GUEST_URL = process.env.E2E_GUEST_URL;
const OWNER_USER = process.env.E2E_OWNER_USER || "owner";
const OWNER_PASS = process.env.E2E_OWNER_PASS || "owner123";

test.skip(!GUEST_URL, "Set E2E_GUEST_URL to the guest link printed by db:seed-qr-demo");

test("guest orders and pays, owner sees the paid order", async ({ page, browser }) => {
  // A different table each run, so a re-run on the same database finds its own row.
  // (Demo tables 1, 2 and 9 have a label too, so they are left out.)
  const plainTables = [3, 4, 5, 6, 7, 8, 10, 11, 12];
  const table = plainTables[Math.floor(Math.random() * plainTables.length)];

  // --- Guest ---
  await page.goto(GUEST_URL!);
  await page.getByRole("button", { name: `Table ${table}`, exact: true }).click();

  await page.getByRole("button", { name: "Add Macchiato" }).click();
  await page.getByRole("group", { name: "How many? Macchiato" }).getByRole("button", { name: "One more" }).click();
  await page.getByRole("button", { name: "Add Beef tibs" }).click();

  // 2 × 60 + 320
  await page.getByRole("button", { name: /See my order/ }).click();
  await expect(page.getByRole("heading", { name: "Check your order" })).toBeVisible();
  const pay = page.getByRole("button", { name: "Pay 440 ETB" });
  await expect(pay).toBeVisible();
  await pay.click();

  // Test gateway: no real money moves.
  await expect(page).toHaveURL(/\/pay\/test\//);
  await page.getByRole("button", { name: "Pay 440.00 ETB" }).click();

  await expect(page.getByRole("heading", { name: "Thank you!" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Payment received.")).toBeVisible();
  await expect(page.getByText("2×Macchiato")).toBeVisible();

  // --- Owner ---
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const owner = await ctx.newPage();
  await owner.goto("/login");
  await owner.getByRole("textbox", { name: "Username" }).fill(OWNER_USER);
  await owner.getByRole("textbox", { name: "Password" }).fill(OWNER_PASS);
  await owner.getByRole("button", { name: "Sign in", exact: true }).click();
  // Signing in lands on Home by itself.
  await owner.waitForURL(/\/dashboard\/home/);

  // Home card → Daily work cards → the Orders card opens the orders below.
  await owner.getByRole("link", { name: "Daily work", exact: true }).click();
  await owner.getByRole("button", { name: /^Orders/ }).click();
  await expect(owner.getByRole("heading", { name: "Orders", level: 2 })).toBeVisible();
  // Item order in the row is not fixed, so match each part on its own.
  const row = owner
    .getByRole("row", { name: new RegExp(`^(?=.*Table ${table} )(?=.*2× Macchiato)(?=.*1× Beef tibs)`) })
    .first();
  await expect(row).toBeVisible();
  await expect(row.getByRole("cell", { name: "Paid", exact: true })).toBeVisible();
  await expect(row.getByRole("cell", { name: "440 ETB" })).toBeVisible();
  await ctx.close();
});
