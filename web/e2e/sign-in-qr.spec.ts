import { expect, test } from "@playwright/test";
import { signOutPhone } from "./sign-out";

// The owner adds a storekeeper, a manager, a food & drinks manager and a
// purchaser; each one's phone opens their sign-in QR code and they get in with
// only the PIN. Needs the QR demo seed.

const OWNER_USER = process.env.E2E_OWNER_USER || "owner";
const OWNER_PASS = process.env.E2E_OWNER_PASS || "owner123";
const SHOTS = process.env.E2E_SHOTS; // folder for screenshots (optional)

test.skip(!process.env.E2E_GUEST_URL, "Needs the QR demo seed (set E2E_GUEST_URL)");

const JOBS = [
  { job: "Storekeeper", lands: /\/dashboard\/store\/locations/ },
  { job: "Manager", lands: /\/dashboard\// },
  { job: "Food & drinks manager", lands: /\/dashboard\/fb/ },
  { job: "Purchaser", lands: /\/dashboard\/purchases/ },
];

test("staff scan their own QR code once, then use only their PIN", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Username" }).fill(OWNER_USER);
  await page.getByRole("textbox", { name: "Password" }).fill(OWNER_PASS);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // The owner's home has settled before moving on.
  await expect(page.getByRole("navigation", { name: "Places" })).toBeVisible();

  for (const [i, { job, lands }] of JOBS.entries()) {
    const name = `Qr${i}x${Date.now()} Tester`;
    await page.goto("/dashboard/staff");
    await page.getByRole("button", { name: "Add staff" }).first().click();
    const form = page.getByRole("dialog", { name: "Add staff" });
    await form.getByPlaceholder("For example Abebe Kebede").fill(name);
    await form.getByRole("button", { name: job, exact: true }).click();
    if (job === "Storekeeper") {
      // Stores are only asked for when the branch has some. Unpicked stores
      // are the only buttons not pressed: the page buttons below them (My
      // stores, Items sold, ...) all start on and must stay on.
      const store = form.locator('button[aria-pressed="false"]').first();
      if (await store.waitFor({ timeout: 4000 }).then(() => true, () => false)) await store.click();
    }
    await form.getByPlaceholder("0000").fill("4821");
    await form.getByRole("button", { name: "Add", exact: true }).click();

    // Their QR code opens by itself right after adding them.
    const qr = page.getByTestId("sign-in-qr");
    await expect(qr).toBeVisible();
    if (SHOTS && i === 0) {
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${SHOTS}/qr-1-owner.png` });
    }
    const url = (await qr.getAttribute("data-url"))!;

    const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await phone.newPage();
    await p.goto(url);
    await expect(p.getByRole("heading", { name })).toBeVisible();
    // The used code (after the #) is gone from the address; the page is now this
    // person's own app address, /branch/pin?p=<id>&n=<name> (lib/person.ts).
    await expect(p).toHaveURL(/\/branch\/pin\?p=[0-9a-f-]{36}&n=[^#]*$/);
    if (SHOTS && i === 0) {
      await p.waitForTimeout(600);
      await p.screenshot({ path: `${SHOTS}/qr-2-phone.png` });
    }
    const type = async (pin: string) => {
      for (const d of pin) await p.getByRole("button", { name: d, exact: true }).click();
    };
    if (i === 0) {
      await type("1111");
      await expect(p.getByText("Wrong PIN. Try again.")).toBeVisible();
    }
    await type("4821");
    await p.waitForURL(lands);

    if (i === 0) {
      // Signed out (or the sign-in ran out): back to the PIN, no new scan.
      await signOutPhone(p);
      await p.goto("/dashboard/store");
      await expect(p).toHaveURL(/\/branch\/pin/);
      await type("4821");
      await p.waitForURL(lands);

      // Another phone can't use the same code.
      const second = await browser.newContext();
      const s = await second.newPage();
      await s.goto(url);
      await expect(s.getByText(/already used/)).toBeVisible();
      if (SHOTS) await s.screenshot({ path: `${SHOTS}/qr-3-used.png` });
      await second.close();
    }
    await phone.close();
  }
});
