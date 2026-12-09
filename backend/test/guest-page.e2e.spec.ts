import { randomUUID } from "crypto";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { db, pool } from "../src/db/drizzle";
import { branchImages } from "../src/db/tables";
import { startApp, resetRateLimits } from "./helpers/app";
import { BranchFixture, seedBranch } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
const http = () => request(app.getHttpServer());

// A real 1×1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const asOwner = (f: BranchFixture, req: request.Test) => req.set("X-Device-Token", f.deviceToken);
const landing = async (f: BranchFixture) => (await http().get(`/api/public/c/${f.cafeToken}`).expect(200)).body.data;
type GuestItem = { id: string; description: string | null; image_url: string | null; recommended: boolean };
const guestMenu = async (f: BranchFixture) => {
  const res = await http().get(`/api/public/c/${f.cafeToken}/menu`).expect(200);
  const groups = res.body.data.sections.flatMap((s: { groups: Array<{ name: string; items: GuestItem[] }> }) => s.groups);
  return { groups, items: groups.flatMap((g: { items: GuestItem[] }) => g.items) as GuestItem[] };
};
type OwnerItem = { id: string; hidden: boolean; is_available: boolean; recommended: boolean; photo_version: string | null; description: string | null };
const ownerItems = async (f: BranchFixture): Promise<OwnerItem[]> => {
  const res = await asOwner(f, http().get("/api/guest-menu")).expect(200);
  return res.body.data.sections.flatMap((s: { groups: Array<{ items: OwnerItem[] }> }) => s.groups.flatMap((g) => g.items));
};

beforeAll(async () => {
  ({ app } = await startApp());
  A = await seedBranch({ name: "Café A" });
  B = await seedBranch({ businessId: A.businessId, name: "Café B" });
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(() => resetRateLimits(app));

describe("the guest page's name and logo", () => {
  it("shows the owner's name for the café, falling back to the branch name", async () => {
    expect((await landing(A)).cafe.name).toBe("Café A");
    const put = await asOwner(A, http().put("/api/settings/qr").send({ displayName: "  <b>Buna</b>   Corner " })).expect(200);
    expect(put.body.data.settings.displayName).toBe("Buna Corner");
    expect((await landing(A)).cafe.name).toBe("Buna Corner");
    expect((await http().get(`/api/public/c/${A.cafeToken}/info`).expect(200)).body.data.cafe.name).toBe("Buna Corner");

    await asOwner(A, http().put("/api/settings/qr").send({ displayName: "x".repeat(61) })).expect(400);
    await asOwner(A, http().put("/api/settings/qr").send({ displayName: "" })).expect(200);
    expect((await landing(A)).cafe.name).toBe("Café A");
  });

  it("uploads, serves and removes the logo", async () => {
    expect((await asOwner(A, http().get("/api/settings/qr")).expect(200)).body.data.logo).toBeNull();
    expect((await landing(A)).cafe.logo_version).toBeNull();
    await http().get(`/api/public/c/${A.cafeToken}/logo`).expect(404);

    const put = await asOwner(A, http().put("/api/settings/qr/logo").set("Content-Type", "image/png").send(PNG)).expect(200);
    const version = put.body.data.logo.version as string;
    expect(version).toBeTruthy();
    expect((await landing(A)).cafe.logo_version).toBe(version);

    const img = await http().get(`/api/public/c/${A.cafeToken}/logo?v=${version}`).buffer(true).expect(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(img.headers["cache-control"]).toMatch(/immutable/);
    expect(Buffer.compare(img.body as Buffer, PNG)).toBe(0);

    // Another café's code never shows this logo.
    await http().get(`/api/public/c/${B.cafeToken}/logo`).expect(404);

    await asOwner(A, http().delete("/api/settings/qr/logo")).expect(200);
    expect((await landing(A)).cafe.logo_version).toBeNull();
    await http().get(`/api/public/c/${A.cafeToken}/logo`).expect(404);
  });

  it("only accepts real JPG, PNG or WebP pictures", async () => {
    const fake = await asOwner(A, http().put("/api/settings/qr/logo").set("Content-Type", "image/png").send(Buffer.from("<svg onload=alert(1)>")));
    expect(fake.status).toBe(400);
    expect(fake.body.message).toMatch(/JPG, PNG or WebP/);
    await asOwner(A, http().put("/api/settings/qr/logo").send({ image: "data:image/png;base64,AAAA" })).expect(400);
    // Staff only: no device token, no upload.
    await http().put("/api/settings/qr/logo").set("Content-Type", "image/png").send(PNG).expect(401);
  });
});

describe("the owner's control of the guest menu", () => {
  it("lists every café item, including the ones guests can't see", async () => {
    const items = await ownerItems(A);
    const hidden = items.find((i) => i.id === A.items.hidden)!;
    expect(hidden).toMatchObject({ is_available: false, hidden: false });
    expect(items.map((i) => i.id)).toEqual(expect.arrayContaining(Object.values(A.items)));
    // Never another branch's items.
    for (const id of Object.values(B.items)) expect(items.map((i) => i.id)).not.toContain(id);
  });

  it("hides an item from guests only, and guests can't order it while hidden", async () => {
    await asOwner(A, http().patch(`/api/guest-menu/items/${A.items.macchiato}`).send({ hidden: true })).expect(200);
    expect((await guestMenu(A)).items.map((i) => i.id)).not.toContain(A.items.macchiato);

    const s = (await landing(A)).session.token;
    const res = await http()
      .post(`/api/public/c/${A.cafeToken}/checkout`)
      .set("X-Customer-Session", s)
      .send({
        client_order_id: randomUUID(),
        table_id: A.tableId,
        items: [{ menu_item_id: A.items.macchiato, quantity: 1 }],
        return_url: `http://localhost:3000/c/${A.cafeToken}`,
      });
    expect(res.status).toBe(409);
    expect(res.body.changes).toEqual([expect.objectContaining({ menu_item_id: A.items.macchiato, reason: "unavailable" })]);

    // Staff still sell it.
    const staff = await asOwner(A, http().get(`/api/menu/${A.items.macchiato}`)).expect(200);
    expect(staff.body.data.menuItem.is_available).toBe(true);

    await asOwner(A, http().patch(`/api/guest-menu/items/${A.items.macchiato}`).send({ hidden: false })).expect(200);
    expect((await guestMenu(A)).items.map((i) => i.id)).toContain(A.items.macchiato);
  });

  it("recommends an item (it comes first) and writes its description", async () => {
    const res = await asOwner(
      A,
      http().patch(`/api/guest-menu/items/${A.items.tea}`).send({ recommended: true, description: "<i>Half tea,</i>  half coffee" }),
    ).expect(200);
    expect(res.body.data.item).toMatchObject({ id: A.items.tea, recommended: true, description: "Half tea, half coffee" });

    const { groups } = await guestMenu(A);
    const hot = groups.find((g: { name: string }) => g.name === "Hot drinks");
    expect(hot.items[0]).toMatchObject({ id: A.items.tea, recommended: true, description: "Half tea, half coffee" });

    await asOwner(A, http().patch(`/api/guest-menu/items/${A.items.tea}`).send({ description: "x".repeat(301) })).expect(400);
    await asOwner(A, http().patch(`/api/guest-menu/items/${A.items.tea}`).send({ recommended: "yes" })).expect(400);
    await asOwner(A, http().patch(`/api/guest-menu/items/${A.items.tea}`).send({})).expect(400);
  });

  it("takes an item off sale everywhere", async () => {
    await asOwner(A, http().patch(`/api/guest-menu/items/${A.items.firfir}`).send({ is_available: false })).expect(200);
    expect((await guestMenu(A)).items.map((i) => i.id)).not.toContain(A.items.firfir);
    expect((await ownerItems(A)).find((i) => i.id === A.items.firfir)).toMatchObject({ is_available: false });
    await asOwner(A, http().patch(`/api/guest-menu/items/${A.items.firfir}`).send({ is_available: true })).expect(200);
  });

  it("uploads a photo guests see, and removes it", async () => {
    const put = await asOwner(A, http().put(`/api/guest-menu/items/${A.items.firfir}/photo`).set("Content-Type", "image/png").send(PNG)).expect(200);
    const version = put.body.data.item.photo_version as string;
    expect(version).toBeTruthy();

    const item = (await guestMenu(A)).items.find((i) => i.id === A.items.firfir)!;
    expect(item.image_url).toBe(`/api/public/c/${A.cafeToken}/menu/items/${A.items.firfir}/image?v=${version}`);
    const img = await http().get(item.image_url!).buffer(true).expect(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(Buffer.compare(img.body as Buffer, PNG)).toBe(0);
    // The photo is the café's own: another café's code doesn't serve it.
    await http().get(`/api/public/c/${B.cafeToken}/menu/items/${A.items.firfir}/image`).expect(404);

    await asOwner(A, http().delete(`/api/guest-menu/items/${A.items.firfir}/photo`)).expect(200);
    expect((await guestMenu(A)).items.find((i) => i.id === A.items.firfir)!.image_url).toBeNull();
    await http().get(item.image_url!).expect(404);
  });

  it("refuses other branches' items, unknown items and requests without staff access", async () => {
    await asOwner(A, http().patch(`/api/guest-menu/items/${B.items.tea}`).send({ hidden: true })).expect(404);
    await asOwner(A, http().put(`/api/guest-menu/items/${randomUUID()}/photo`).set("Content-Type", "image/png").send(PNG)).expect(404);
    await http().get("/api/guest-menu").expect(401);
    await http().patch(`/api/guest-menu/items/${A.items.tea}`).send({ hidden: true }).expect(401);
  });

  it("a deleted menu item takes its photo with it", async () => {
    const f = await seedBranch({ businessId: A.businessId });
    await asOwner(f, http().put(`/api/guest-menu/items/${f.items.tea}/photo`).set("Content-Type", "image/png").send(PNG)).expect(200);
    await asOwner(f, http().delete(`/api/menu/${f.items.tea}`)).expect(200);
    const rows = await db.select().from(branchImages).where(and(eq(branchImages.branch_id, f.branchId), eq(branchImages.ref_id, f.items.tea)));
    expect(rows).toHaveLength(0);
  });
});
