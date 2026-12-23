import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { signOutPhone } from "./sign-out";

// Staff must never see the owner's pages, not even for a moment while a slow
// phone is still loading. Here the permissions take 2.5 seconds to arrive, and
// everything the person is shown in that time is written down and checked.
// Needs the QR demo seed (scripts/seedQrDemo.ts).

const OWNER_USER = process.env.E2E_OWNER_USER || "owner";
const OWNER_PASS = process.env.E2E_OWNER_PASS || "owner123";
const API = process.env.E2E_API_URL || "http://localhost:5000/api";
const PIN = "4821";

test.skip(!process.env.E2E_GUEST_URL, "Needs the QR demo seed (set E2E_GUEST_URL)");

const OWNER_THINGS = /\/(orders|payments|expenses|reports)(\?|\/|$)/;

/** Notes every heading that appears on screen and every order or money request. */
async function watch(ctx: BrowserContext) {
  const asked: string[] = [];
  await ctx.route("**/api/role-permissions/me", async (route) => {
    await new Promise((r) => setTimeout(r, 2500));
    await route.continue().catch(() => {});
  });
  ctx.on("request", (r) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith("/api/") && r.method() === "GET" && OWNER_THINGS.test(url.pathname)) asked.push(url.pathname);
  });
  const headings: string[] = [];
  await ctx.exposeFunction("noteHeading", (text: string) => headings.push(text));
  await ctx.addInitScript(() => {
    const seen = new Set<string>();
    const look = () => {
      document.querySelectorAll("h1").forEach((h) => {
        const text = `${location.pathname} ${h.textContent?.trim()}`;
        if (location.pathname.startsWith("/dashboard") && !seen.has(text)) {
          seen.add(text);
          (window as unknown as { noteHeading: (t: string) => void }).noteHeading(text);
        }
      });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  return { asked, headings };
}

async function newPerson(request: APIRequestContext, api: string, role: string) {
  const signIn = await request.post(`${api}/auth/login`, {
    data: { username: OWNER_USER, password: OWNER_PASS, portal: "owner" },
  });
  const token = (await signIn.json()).token.access_token as string;
  const branches = await (await request.get(`${api}/branches`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const headers = { Authorization: `Bearer ${token}`, "X-Branch-Id": branches[0].id as string };
  const name = `First ${role.replace("_", "")} ${Date.now()}`;
  const made = await request.post(`${api}/users`, {
    headers,
    data: { username: `first${role}${Date.now()}`, first_name: name, full_name: name, name, role, pin: PIN },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const id = (await made.json()).data.user.id as string;
  const code = await request.post(`${api}/users/${id}/sign-in-code`, { headers, data: {} });
  return (await code.json()).data.code as string;
}

const type = async (page: Page, pin: string) => {
  for (const d of pin) await page.getByRole("button", { name: d, exact: true }).click();
};

const PEOPLE = [
  { role: "storekeeper", lands: /\/dashboard\/store\/locations$/, shown: /\/dashboard\/store\/locations/, money: false },
  { role: "purchaser", lands: /\/dashboard\/purchases$/, shown: /\/dashboard\/purchases/, money: false },
  // A manager's own first page is Orders; the owner's Home is not theirs.
  { role: "admin", lands: /\/dashboard\/orders$/, shown: /\/dashboard\/orders/, money: true },
];

for (const { role, lands, shown, money } of PEOPLE) {
  test(`${role}: only their own page is ever shown`, async ({ browser, request }) => {
    test.setTimeout(120_000);
    const code = await newPerson(request, API, role);

    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const { asked, headings } = await watch(ctx);
    const phone = await ctx.newPage();
    await phone.goto(`/branch/pin#${code}`);
    await type(phone, PIN);
    await phone.waitForURL(lands);

    // Every way back in: the app icon, the branch sign-in, the PIN page, and
    // the owner's own addresses.
    for (const path of ["/", "/branch", "/branch/pin", "/dashboard/home", "/dashboard/daily", "/dashboard/payments/mine"]) {
      await phone.goto(path);
      await phone.waitForURL(lands);
      await expect(phone.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await phone.waitForTimeout(300);
    }

    expect(headings.filter((h) => !shown.test(h))).toEqual([]);
    if (!money) expect(asked).toEqual([]);

    // Signed out: the last page is gone, also with the phone's back button.
    await signOutPhone(phone);
    await phone.goBack().catch(() => null);
    await phone.goto("/dashboard/home");
    await expect(phone).toHaveURL(/\/branch\/pin/);
    await ctx.close();
  });
}

test("waiter: Back from Home returns to the order, with its items", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const waiter = await ctx.newPage();
  await waiter.goto("/waiter");
  await waiter.getByRole("textbox", { name: "Setup code" }).fill(process.env.E2E_SETUP_CODE || "BUNADEMO2026");
  await waiter.getByRole("button", { name: "Set up this device" }).click();
  await waiter.getByRole("button", { name: process.env.E2E_WAITER || "Dawit" }).click();
  await type(waiter, process.env.E2E_WAITER_PIN || "1234");
  await waiter.waitForURL(/\/waiter\/create-order/);
  await waiter.getByRole("button", { name: "Add Shiro" }).click();

  const back = waiter.getByRole("button", { name: "Back", exact: true });
  await waiter.getByRole("button", { name: "Home", exact: true }).click();
  await waiter.waitForURL(/\/waiter$/);
  await expect(waiter.getByRole("heading", { name: /^Hello/ })).toBeVisible();
  if (process.env.E2E_SHOTS) await waiter.screenshot({ path: `${process.env.E2E_SHOTS}/waiter-home.png` });
  await back.click();
  await waiter.waitForURL(/\/waiter\/create-order/);
  await expect(waiter.getByRole("button", { name: /^1 180 ETB/ })).toBeVisible();

  // The other pages go back to where they were opened.
  await waiter.getByRole("button", { name: "My orders" }).click();
  await waiter.waitForURL(/order-history/);
  if (process.env.E2E_SHOTS) {
    await waiter.waitForTimeout(800);
    await waiter.screenshot({ path: `${process.env.E2E_SHOTS}/waiter-orders.png` });
  }
  await back.click();
  await waiter.waitForURL(/\/waiter\/create-order/);
  await waiter.getByRole("button", { name: "My profile" }).click();
  await waiter.waitForURL(/\/waiter\/profile/);
  await back.click();
  await waiter.waitForURL(/\/waiter\/create-order/);
  await waiter.getByRole("button", { name: "Home", exact: true }).click();
  await waiter.getByRole("link", { name: /My wallet/ }).click();
  await waiter.waitForURL(/\/waiter\/wallet/);
  await back.click();
  await waiter.waitForURL(/\/waiter$/);
  await ctx.close();
});
