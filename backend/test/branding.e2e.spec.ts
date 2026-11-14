// Each business's logo and brand colour: only platform admins set them,
// everyone signed in to that business (or on one of its devices) sees them,
// platform admins always see the platform's own look, and the guest page
// uses them when the café has nothing of its own.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { branches, businesses, users } from "../src/db/tables";
import { eq } from "drizzle-orm";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
let adminToken: string;
let ownerToken: string;
let ownerUsername: string;
const http = () => request(app.getHttpServer());

// A tiny valid PNG (1×1).
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const asAdmin = (r: request.Test) => r.set("Authorization", `Bearer ${adminToken}`);
const landing = async (f: BranchFixture) => (await http().get(`/api/public/c/${f.cafeToken}/info`).expect(200)).body.data.cafe;

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch({ name: "Brand Café A" });
  B = await seedBranch({ name: "Brand Café B" });
  const tag = randomUUID().slice(0, 8);
  await db.insert(users).values([
    { name: "Admin", username: `brand-admin-${tag}`, password_hash: await hash("admin-pass", 4), role: "super_admin", is_active: true },
    { business_id: A.businessId, name: "Owner A", username: `brand-owner-${tag}`, password_hash: await hash("owner-pass", 4), role: "owner", is_active: true },
  ]);
  adminToken = (await http().post("/api/auth/login").send({ username: `brand-admin-${tag}`, password: "admin-pass" }).expect(201)).body.token.access_token;
  ownerUsername = `brand-owner-${tag}`;
  ownerToken = (await http().post("/api/auth/login").send({ username: `brand-owner-${tag}`, password: "owner-pass" }).expect(201)).body.token.access_token;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("business branding", () => {
  it("starts with the platform look", async () => {
    const res = await http().get("/api/branding").set("Authorization", `Bearer ${ownerToken}`).expect(200);
    expect(res.body.data.business.id).toBe(A.businessId);
    expect(res.body.data.brand).toEqual({ color: null, logo_version: null });
    expect((await landing(A)).brand_color).toBeNull();
  });

  it("platform admins set the colour; bad colours are refused", async () => {
    await asAdmin(http().put(`/api/platform/businesses/${A.businessId}/brand`)).send({ color: "maroon" }).expect(400);
    const res = await asAdmin(http().put(`/api/platform/businesses/${A.businessId}/brand`)).send({ color: "#630C0D" }).expect(200);
    expect(res.body.data.brand.color).toBe("#630c0d");
    await asAdmin(http().put(`/api/platform/businesses/${randomUUID()}/brand`)).send({ color: "#000000" }).expect(404);
  });

  it("owners and devices see their own business's look", async () => {
    const owner = await http().get("/api/branding").set("Authorization", `Bearer ${ownerToken}`).expect(200);
    expect(owner.body.data.brand.color).toBe("#630c0d");
    // A waiter/cashier tablet set up for branch B sees B (no colour), never A.
    const device = await http().get("/api/branding").set("x-device-token", B.deviceToken).expect(200);
    expect(device.body.data.business.id).toBe(B.businessId);
    expect(device.body.data.brand.color).toBeNull();
  });

  it("platform admins always see the platform look", async () => {
    const res = await asAdmin(http().get("/api/branding")).expect(200);
    expect(res.body.data).toBeNull();
  });

  it("only platform admins can change a brand", async () => {
    await http()
      .put(`/api/platform/businesses/${A.businessId}/brand`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ color: "#000000" })
      .expect(403);
    await http().get("/api/branding").expect(401);
  });

  it("logo: upload, serve, and the guest page falls back to it", async () => {
    await asAdmin(http().put(`/api/platform/businesses/${A.businessId}/brand/logo`))
      .set("Content-Type", "image/png")
      .send(Buffer.from("not a picture"))
      .expect(400);
    const up = await asAdmin(http().put(`/api/platform/businesses/${A.businessId}/brand/logo`))
      .set("Content-Type", "image/png")
      .send(PNG)
      .expect(200);
    const version = up.body.data.brand.logo_version;
    expect(version).toBeTruthy();

    const img = await http().get(`/api/public/brand/${A.businessId}/logo?v=${version}`).buffer(true).expect(200);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(img.headers["cache-control"]).toContain("immutable");
    await http().get(`/api/public/brand/${B.businessId}/logo`).expect(404);

    // Café A has no logo of its own: guests get the business's, and its colour.
    const cafe = await landing(A);
    expect(cafe.brand_color).toBe("#630c0d");
    expect(cafe.logo_version).toBe(`b${version}`);
    await http().get(`/api/public/c/${A.cafeToken}/logo?v=${cafe.logo_version}`).expect(200);
    // Café B's business has no logo: still none.
    expect((await landing(B)).logo_version).toBeNull();
  });

  it("removing the logo and the colour goes back to the platform look", async () => {
    await asAdmin(http().delete(`/api/platform/businesses/${A.businessId}/brand/logo`)).expect(200);
    const res = await asAdmin(http().put(`/api/platform/businesses/${A.businessId}/brand`)).send({ color: null }).expect(200);
    expect(res.body.data.brand).toEqual({ color: null, logo_version: null });
    await http().get(`/api/public/brand/${A.businessId}/logo`).expect(404);
  });

  it("a new business can be created with its colour", async () => {
    const tag = randomUUID().slice(0, 8);
    const res = await asAdmin(http().post("/api/platform/businesses"))
      .send({ name: `Brand New ${tag}`, brand_color: "0F766E", owner: { username: `bn-${tag}`, password: "pass-123456" } })
      .expect(201);
    expect(res.body.brand.color).toBe("#0f766e");
    const bad = await asAdmin(http().post("/api/platform/businesses")).send({
      name: `Bad Colour ${tag}`,
      brand_color: "teal",
      owner: { username: `bc-${tag}`, password: "pass-123456" },
    });
    expect(bad.status).toBe(400);
    const list = await asAdmin(http().get("/api/platform/businesses")).expect(200);
    expect(list.body.find((b: { id: string }) => b.id === res.body.id).brand.color).toBe("#0f766e");
    // Nothing half-made from the refused one.
    expect(list.body.some((b: { name: string }) => b.name === `Bad Colour ${tag}`)).toBe(false);
  });
});

describe("a business's own sign-in page (/<slug>)", () => {
  const tag = randomUUID().slice(0, 6);
  let bizId: string;
  let slug: string;

  beforeAll(async () => {
    const res = await asAdmin(http().post("/api/platform/businesses"))
      .send({ name: `Kaldi ${tag}`, brand_color: "#7e22ce", owner: { username: `kaldi-${tag}`, password: "kaldi-pass-1" } })
      .expect(201);
    bizId = res.body.id;
    slug = res.body.slug;
    expect(slug).toBe(`kaldi-${tag}`);
  });

  it("shows the business's name and look, nothing else", async () => {
    const res = await http().get(`/api/public/brand/by-slug/${slug}`).expect(200);
    expect(res.body.data.business).toEqual({ id: bizId, name: `Kaldi ${tag}`, slug });
    expect(res.body.data.brand.color).toBe("#7e22ce");
    await http().get(`/api/public/brand/by-slug/no-such-${tag}`).expect(404);
    await http().get(`/api/public/brand/by-slug/${encodeURIComponent("bad slug!")}`).expect(404);
  });

  it("only that business's people can sign in there", async () => {
    const ok = await http().post("/api/auth/login").send({ username: `kaldi-${tag}`, password: "kaldi-pass-1", business_slug: slug }).expect(201);
    expect(ok.body.user.role).toBe("owner");
    // Business A's owner, right password, wrong page.
    const other = await http().post("/api/auth/login").send({ username: ownerUsername, password: "owner-pass", business_slug: slug });
    expect(other.status).toBe(401);
    // Unknown page.
    const gone = await http().post("/api/auth/login").send({ username: `kaldi-${tag}`, password: "kaldi-pass-1", business_slug: `gone-${tag}` });
    expect(gone.status).toBe(401);
    // The main sign-in still works for everyone.
    await http().post("/api/auth/login").send({ username: ownerUsername, password: "owner-pass" }).expect(201);
  });

  it("short names: reserved words refused, duplicates made unique, changes checked", async () => {
    const reserved = await asAdmin(http().post("/api/platform/businesses")).send({
      name: `R ${tag}`,
      slug: "dashboard",
      owner: { username: `r-${tag}`, password: "pass-123456" },
    });
    expect(reserved.status).toBe(400);
    // Same name again: gets "-2", no error.
    const twin = await asAdmin(http().post("/api/platform/businesses"))
      .send({ name: `Kaldi ${tag}`, owner: { username: `kaldi2-${tag}`, password: "pass-123456" } })
      .expect(201);
    expect(twin.body.slug).toBe(`kaldi-${tag}-2`);
    // A name with no Latin letters still gets a working address.
    const amharic = await asAdmin(http().post("/api/platform/businesses"))
      .send({ name: "ቡና ቤት", owner: { username: `am-${tag}`, password: "pass-123456" } })
      .expect(201);
    expect(amharic.body.slug).toMatch(/^cafe(-\d+)?$/);
    // Typed by hand but taken: refused.
    const taken = await asAdmin(http().post("/api/platform/businesses")).send({
      name: `Other ${tag}`,
      slug,
      owner: { username: `o-${tag}`, password: "pass-123456" },
    });
    expect(taken.status).toBe(400);
    // Change it.
    await asAdmin(http().patch(`/api/platform/businesses/${bizId}`)).send({ slug: "login" }).expect(400);
    await asAdmin(http().patch(`/api/platform/businesses/${bizId}`)).send({ slug: twin.body.slug }).expect(400);
    const moved = await asAdmin(http().patch(`/api/platform/businesses/${bizId}`)).send({ slug: `Kaldi Bole ${tag}` }).expect(200);
    expect(moved.body.slug).toBe(`kaldi-bole-${tag}`);
    await http().get(`/api/public/brand/by-slug/${slug}`).expect(404);
    await http().get(`/api/public/brand/by-slug/kaldi-bole-${tag}`).expect(200);
  });
});

describe("a business's own staff page (/<slug>/branch)", () => {
  const tag = randomUUID().slice(0, 6);
  let slugA: string;
  let slugB: string;
  const codeA = `CODEA${tag.toUpperCase()}`;
  const codeB = `CODEB${tag.toUpperCase()}`;

  beforeAll(async () => {
    slugA = `staff-a-${tag}`;
    slugB = `staff-b-${tag}`;
    await db.update(businesses).set({ slug: slugA }).where(eq(businesses.id, A.businessId));
    await db.update(businesses).set({ slug: slugB }).where(eq(businesses.id, B.businessId));
    await db.update(branches).set({ enrollment_code: codeA }).where(eq(branches.id, A.branchId));
    await db.update(branches).set({ enrollment_code: codeB }).where(eq(branches.id, B.branchId));
    await db.insert(users).values({
      business_id: A.businessId,
      branch_id: A.branchId,
      name: "Manager A",
      username: `mgr-${tag}`,
      password_hash: await hash("mgr-pass", 4),
      role: "admin",
      is_active: true,
    });
  });

  it("only that business's setup codes set a device up there", async () => {
    const wrong = await http().post("/api/devices/enroll").send({ code: codeB, business_slug: slugA });
    expect(wrong.status).toBe(400);
    expect(wrong.body.message).toContain("isn't for");
    const ok = await http().post("/api/devices/enroll").send({ code: codeA, business_slug: slugA }).expect(201);
    expect(ok.body.business_id).toBe(A.businessId);
    // The plain /branch set-up still takes any code.
    await http().post("/api/devices/enroll").send({ code: codeB }).expect(201);
  });

  it("only that business's staff sign in there", async () => {
    const device = (await http().post("/api/devices/enroll").send({ code: codeA, business_slug: slugA }).expect(201)).body.token;
    const login = (slug?: string) =>
      http()
        .post("/api/auth/login")
        .set("x-device-token", device)
        .send({ username: `mgr-${tag}`, password: "mgr-pass", ...(slug ? { business_slug: slug } : {}) });
    expect((await login(slugA)).status).toBe(201);
    expect((await login(slugB)).status).toBe(401);
    expect((await login()).status).toBe(201);
  });
});
