// Debts (እዳ): people who take now and pay later. What they owe comes from
// their history (took − paid); payments can't be more than they owe; lines
// written by mistake can be removed; people who owe can't be removed.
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
let tokenA: string;
let tokenB: string;
const http = () => request(app.getHttpServer());
const asA = (r: request.Test) => r.set("Authorization", `Bearer ${tokenA}`).set("X-Branch-Id", A.branchId);
const asB = (r: request.Test) => r.set("Authorization", `Bearer ${tokenB}`).set("X-Branch-Id", B.branchId);

async function owner(f: BranchFixture) {
  const username = `debt-owner-${randomUUID().slice(0, 8)}`;
  await db.insert(users).values({
    business_id: f.businessId,
    name: "Owner",
    username,
    password_hash: await hash("debt-pass", 4),
    role: "owner",
    is_active: true,
  });
  return (await http().post("/api/auth/login").send({ username, password: "debt-pass" }).expect(201)).body.token
    .access_token as string;
}

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  B = await seedBranch();
  tokenA = await owner(A);
  tokenB = await owner(B);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Debts", () => {
  let abebe: string;
  let firstDebt: string;

  it("adds a person; the same name twice is refused", async () => {
    const res = await asA(http().post("/api/debts/people")).send({ name: "  Abebe  Kebede ", phone: "0911 223344" }).expect(201);
    abebe = res.body.data.person.id;
    expect(res.body.data.person).toMatchObject({ name: "Abebe Kebede", phone: "0911 223344" });
    await asA(http().post("/api/debts/people")).send({ name: "abebe kebede" }).expect(400);
    await asA(http().post("/api/debts/people")).send({ name: "   " }).expect(400);
  });

  it("writes down debts and works out what they owe", async () => {
    const d1 = await asA(http().post(`/api/debts/people/${abebe}/entries`))
      .send({ kind: "debt", amount: 150, note: "2 macchiato, 1 cake" })
      .expect(201);
    firstDebt = d1.body.data.entry.id;
    expect(d1.body.data.owes).toBe(150);
    const d2 = await asA(http().post(`/api/debts/people/${abebe}/entries`)).send({ kind: "debt", amount: 250.5 }).expect(201);
    expect(d2.body.data.owes).toBe(400.5);
  });

  it("refuses bad amounts, kinds and future dates", async () => {
    const post = () => asA(http().post(`/api/debts/people/${abebe}/entries`));
    await post().send({ kind: "debt", amount: 0 }).expect(400);
    await post().send({ kind: "debt", amount: -10 }).expect(400);
    await post().send({ kind: "debt", amount: "abc" }).expect(400);
    await post().send({ kind: "gift", amount: 10 }).expect(400);
    await post().send({ kind: "debt", amount: 10, date: "2999-01-01" }).expect(400);
  });

  it("takes payments, never more than they owe", async () => {
    await asA(http().post(`/api/debts/people/${abebe}/entries`)).send({ kind: "payment", amount: 500 }).expect(400);
    const p = await asA(http().post(`/api/debts/people/${abebe}/entries`))
      .send({ kind: "payment", amount: 100, note: "cash" })
      .expect(201);
    expect(p.body.data.owes).toBe(300.5);
  });

  it("lists people with totals; an old dated debt counts too", async () => {
    await asA(http().post("/api/debts/people")).send({ name: "Sara" }).expect(201);
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const res = await asA(http().get(`/api/debts?since=${encodeURIComponent(since)}`)).expect(200);
    const { people, totals } = res.body.data;
    expect(people[0]).toMatchObject({ id: abebe, owes: 300.5, paid_since: 100, took_since: 400.5 });
    expect(people[0].owing_since).toBeTruthy();
    expect(people.find((p: any) => p.name === "Sara")).toMatchObject({ owes: 0 });
    expect(totals).toMatchObject({ owed: 300.5, people_owing: 1, paid_since: 100 });

    await asA(http().post(`/api/debts/people/${abebe}/entries`)).send({ kind: "debt", amount: 20, date: new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10) }).expect(201);
    const again = await asA(http().get(`/api/debts?since=${encodeURIComponent(since)}`)).expect(200);
    expect(again.body.data.totals).toMatchObject({ owed: 320.5, took_since: 400.5 });
  });

  it("shows one person's history, newest first, with what they owed after each line", async () => {
    const res = await asA(http().get(`/api/debts/people/${abebe}`)).expect(200);
    const { entries, owes, took_total, paid_total } = res.body.data;
    expect(owes).toBe(320.5);
    expect(took_total).toBe(420.5);
    expect(paid_total).toBe(100);
    expect(entries).toHaveLength(4);
    expect(entries[0]).toMatchObject({ kind: "payment", amount: 100, owes_after: 320.5, by: "Owner" });
    expect(entries[entries.length - 1]).toMatchObject({ amount: 20, owes_after: 20 });
  });

  it("won't remove a person who still owes", async () => {
    await asA(http().delete(`/api/debts/people/${abebe}`)).expect(400);
  });

  it("removes a line written by mistake, unless they'd have paid more than they took", async () => {
    // Pay all, then the first debt can't go: they'd have paid more than they took.
    await asA(http().post(`/api/debts/people/${abebe}/entries`)).send({ kind: "payment", amount: 320.5 }).expect(201);
    await asA(http().delete(`/api/debts/entries/${firstDebt}`)).expect(400);
  });

  it("removes a person who owes nothing; they come back if they take again", async () => {
    await asA(http().delete(`/api/debts/people/${abebe}`)).expect(200);
    let list = (await asA(http().get("/api/debts")).expect(200)).body.data.people;
    expect(list.find((p: any) => p.id === abebe)).toBeUndefined();

    await asA(http().post(`/api/debts/people/${abebe}/entries`)).send({ kind: "debt", amount: 30 }).expect(201);
    list = (await asA(http().get("/api/debts")).expect(200)).body.data.people;
    expect(list.find((p: any) => p.id === abebe)).toMatchObject({ owes: 30, is_active: true });
  });

  it("another business can't see or touch them", async () => {
    const list = (await asB(http().get("/api/debts")).expect(200)).body.data.people;
    expect(list.find((p: any) => p.id === abebe)).toBeUndefined();
    await asB(http().get(`/api/debts/people/${abebe}`)).expect(404);
    await asB(http().post(`/api/debts/people/${abebe}/entries`)).send({ kind: "payment", amount: 30 }).expect(404);
    await asB(http().delete(`/api/debts/entries/${firstDebt}`)).expect(404);
  });

  it("needs sign-in", async () => {
    await http().get("/api/debts").set("X-Branch-Id", A.branchId).expect((r) => {
      expect([401, 403]).toContain(r.status);
    });
  });
});
