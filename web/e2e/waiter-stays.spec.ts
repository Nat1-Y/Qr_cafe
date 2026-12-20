import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// A waiter's phone keeps its set-up and its sign-in. Needs the QR demo seed.
const OWNER_USER = process.env.E2E_OWNER_USER || "owner";
const OWNER_PASS = process.env.E2E_OWNER_PASS || "owner123";
const API = process.env.E2E_API_URL || "http://localhost:5000/api";
const PIN = "4821";

test.skip(!process.env.E2E_GUEST_URL, "Needs the QR demo seed (set E2E_GUEST_URL)");

async function prepare(request: APIRequestContext) {
  const signIn = await request.post(`${API}/auth/login`, {
    data: { username: OWNER_USER, password: OWNER_PASS, portal: "owner" },
  });
  const auth = { Authorization: `Bearer ${(await signIn.json()).token.access_token}` };
  const branch = (await (await request.get(`${API}/branches`, { headers: auth })).json())[0].id as string;
  const headers = { ...auth, "X-Branch-Id": branch };
  const name = `Stay ${Date.now()}`;
  const made = await request.post(`${API}/users`, {
    headers,
    data: { username: `stay${Date.now()}`, first_name: name, full_name: name, name, role: "cafe_waiter", pin: PIN },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  // Reuse the branch's code: making a new one would break the other tests' code.
  const q = `branch_id=${branch}`;
  let code = (await (await request.get(`${API}/devices/enrollment-codes?${q}`, { headers })).json()).code as string | null;
  code ??= (await (await request.post(`${API}/devices/enrollment-codes`, { headers, data: { branch_id: branch } })).json()).code;
  return { name, code: code! };
}

async function signIn(page: Page, name: string) {
  await page.getByRole("button", { name }).click();
  for (const d of PIN) await page.getByRole("button", { name: d, exact: true }).click();
  await page.waitForURL(/\/waiter\/create-order/);
}

test("the waiter app never forgets its set-up or its waiter", async ({ page, context, request }) => {
  test.setTimeout(150_000);
  const { name, code } = await prepare(request);

  await page.goto("/waiter");
  await page.waitForURL(/\/waiter\/enroll/);
  await page.locator("#enrollment-code").fill(code);
  await page.getByRole("button", { name: "Set up this device" }).click();
  await page.waitForURL(/\/waiter\/login/);
  await signIn(page, name);

  // Half the phone's copies gone, either half: still signed in.
  await context.clearCookies({ name: /^wp_/ });
  await page.goto("/waiter/create-order");
  await expect.poll(async () => (await context.cookies()).filter((c) => c.name.startsWith("wp_")).length).toBe(2);
  await expect(page).toHaveURL(/\/waiter\/create-order/);
  await page.evaluate(() => localStorage.removeItem("wp_device"));
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!localStorage.getItem("wp_device"))).toBe(true);
  await expect(page).toHaveURL(/\/waiter\/create-order/);

  // What the installed icon opens, as the browser itself reads it.
  const cdp = await context.newCDPSession(page);
  const manifest = JSON.parse((await cdp.send("Page.getAppManifest")).data ?? "{}");
  expect(manifest.id).toBe("/waiter");
  expect(manifest.start_url).toMatch(/^\/waiter#phone=/);

  // All browser data cleared: the icon still knows the branch, only the PIN is needed.
  await context.clearCookies({ name: /^wp_/ });
  await page.evaluate(() => localStorage.clear());
  await page.goto("about:blank");
  await page.goto(manifest.start_url);
  await page.waitForURL(/\/waiter\/login/);
  expect(page.url()).not.toContain("phone=");
  await signIn(page, name);
});

test("a server that is restarting is not 'no waiters yet'", async ({ page, request }) => {
  const { name, code } = await prepare(request);
  let down = true;
  await page.route("**/api/users/public**", (r) => (down ? r.fulfill({ status: 502, body: "" }) : r.continue()));
  await page.goto("/waiter/enroll");
  await page.locator("#enrollment-code").fill(code);
  await page.getByRole("button", { name: "Set up this device" }).click();
  await expect(page.getByText("Can't connect right now")).toBeVisible();
  await expect(page.getByText("No waiters yet")).toHaveCount(0);
  down = false;
  await expect(page.getByRole("button", { name })).toBeVisible();
});
