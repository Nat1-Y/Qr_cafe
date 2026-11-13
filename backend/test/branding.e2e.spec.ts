// Each business's logo and brand colour: only platform admins set them,
// everyone signed in to that business (or on one of its devices) sees them,
// platform admins always see the platform's own look, and the guest page
// uses them when the café has nothing of its own.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
let adminToken: string;
let ownerToken: string;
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
