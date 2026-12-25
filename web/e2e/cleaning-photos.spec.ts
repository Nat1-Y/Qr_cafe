import { deflateSync } from "node:zlib";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

// Housekeeping → Photos: the owner sends a photo of a place that is not clean
// to a supervisor, who gives it to a housekeeper, who sends it back clean.
// Needs the QR demo seed (scripts/seedQrDemo.ts).

const OWNER_USER = process.env.E2E_OWNER_USER || "owner";
const OWNER_PASS = process.env.E2E_OWNER_PASS || "owner123";
const API = process.env.E2E_API_URL || "http://localhost:5000/api";
const PIN = "4821";
const LANG = process.env.E2E_LANG === "am" ? "am" : "en";

test.skip(!process.env.E2E_GUEST_URL, "Needs the QR demo seed (set E2E_GUEST_URL)");

/** A plain picture, 800 × 600, in one colour. */
function picture(r: number, g: number, b: number): Buffer {
  const w = 800;
  const h = 600;
  const crc = (buf: Buffer) => {
    let c = ~0;
    for (const x of buf) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, Buffer.from([r, g, b]))]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(Buffer.concat(Array<Buffer>(h).fill(row)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

async function newPerson(request: APIRequestContext, role: string, name: string) {
  const signIn = await request.post(`${API}/auth/login`, { data: { username: OWNER_USER, password: OWNER_PASS, portal: "owner" } });
  const token = (await signIn.json()).token.access_token as string;
  const branches = await (await request.get(`${API}/branches`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const headers = { Authorization: `Bearer ${token}`, "X-Branch-Id": branches[0].id as string };
  const made = await request.post(`${API}/users`, {
    headers,
    data: { username: `${role}${Date.now()}`, full_name: name, name, role, pin: PIN },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const id = (await made.json()).data.user.id as string;
  const code = await request.post(`${API}/users/${id}/sign-in-code`, { headers, data: {} });
  return (await code.json()).data.code as string;
}

async function phoneOf(browser: Browser, baseURL: string, code?: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addCookies([{ name: "qr_lang", value: LANG, url: baseURL }]);
  const page = await ctx.newPage();
  if (code) {
    await page.goto(`/branch/pin#${code}`);
    for (const d of PIN) await page.getByRole("button", { name: d, exact: true }).click();
    await page.waitForURL(/\/dashboard\/housekeeping$/);
  }
  return page;
}

const shot = async (page: Page, name: string) => {
  if (!process.env.E2E_SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${process.env.E2E_SHOTS}/${LANG}-${name}.png` });
};
const pick = (page: Page, file: Buffer) =>
  page.locator('input[type="file"][capture]').setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: file });

test("owner → supervisor → housekeeper → clean, with photos", async ({ browser, request, baseURL }) => {
  test.setTimeout(120_000);
  const am = LANG === "am";
  const say = (en: string, amharic: string) => (am ? amharic : en);
  const stamp = String(Date.now()).slice(-5);
  const place = `Toilet ${stamp}`;
  const [superName, cleanerName] = [`Hana ${stamp}`, `Almaz ${stamp}`];
  const superCode = await newPerson(request, "supervisor", superName);
  const cleanerCode = await newPerson(request, "housekeeping", cleanerName);

  const owner = await phoneOf(browser, baseURL!);
  await owner.goto("/login");
  await owner.locator('input[autocomplete="username"]').fill(OWNER_USER);
  await owner.locator('input[type="password"]').fill(OWNER_PASS);
  await owner.locator('button[type="submit"]').click();
  await owner.waitForURL(/\/dashboard\/home$/);
  await owner.goto("/dashboard/housekeeping");
  await owner.getByRole("button", { name: say("Something is not clean", "ያልጸዳ ቦታ አለ") }).click();
  await pick(owner, picture(150, 90, 40));
  await owner.locator("#hk-problem-place").fill(place);
  await owner.getByRole("radio", { name: superName }).click();
  await owner.locator("#hk-problem-note").fill("Floor is wet");
  await shot(owner, "1-owner-form");
  await owner.getByRole("dialog").getByRole("button", { name: say("Send", "ላክ"), exact: true }).click();
  await expect(owner.getByRole("heading", { name: place })).toBeVisible();
  await expect(owner.getByRole("article").filter({ hasText: place }).locator("img")).toBeVisible();
  await shot(owner, "2-owner-list");

  const boss = await phoneOf(browser, baseURL!, superCode);
  const bossCard = boss.getByRole("article").filter({ hasText: place });
  await expect(bossCard.getByText(say("For you", "ለእርስዎ"))).toBeVisible();
  await shot(boss, "3-supervisor");
  await bossCard.getByRole("button", { name: say("Give to someone else", "ለሌላ ሰው ስጥ") }).click();
  await boss.getByRole("radio", { name: cleanerName }).click();
  await boss.getByRole("dialog").getByRole("button", { name: say("Send", "ላክ"), exact: true }).click();
  await expect(boss.getByRole("dialog")).toBeHidden();

  const cleaner = await phoneOf(browser, baseURL!, cleanerCode);
  const card = cleaner.getByRole("article").filter({ hasText: place });
  await expect(card.locator("img")).toBeVisible();
  await expect(cleaner.getByRole("article")).toHaveCount(1);
  await shot(cleaner, "4-housekeeper");
  await card.getByRole("button", { name: say("It is clean now", "ተጸድቷል") }).click();
  await pick(cleaner, picture(90, 190, 170));
  await shot(cleaner, "5-clean-form");
  await cleaner.getByRole("dialog").getByRole("button", { name: say("Send: it is clean", "ተጸድቷል፣ ላክ") }).click();
  await expect(card).toBeHidden();

  // The owner taps the alert in the bell: it opens on this place, both photos there.
  await owner.reload();
  await owner.getByRole("button", { name: /^(Alerts|ማሳወቂያዎች)/ }).first().click();
  await owner.getByRole("button", { name: new RegExp(`${place}.*${cleanerName}`) }).first().click();
  const done = owner.getByRole("article").filter({ hasText: place });
  await expect(done.locator("img")).toHaveCount(2);
  await done.getByRole("button", { name: say("See all steps", "ሁሉንም ደረጃዎች እይ") }).click();
  await expect(done.getByRole("listitem")).toHaveCount(3);
  await shot(owner, "6-owner-clean");
});
