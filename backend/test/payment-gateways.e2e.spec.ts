// The real online payment gateways guests pay through — Chapa and EthSwitch —
// set up by the platform admin from the dashboard (not .env), with their
// adapters run end to end against local stand-ins for the gateways' APIs.
import { createHmac, randomUUID } from "crypto";
import request from "supertest";
import { hash } from "bcryptjs";
import type { INestApplication } from "@nestjs/common";
import { desc, eq, like } from "drizzle-orm";
import { db, pool } from "../src/db/drizzle";
import { orders, payments, paymentIntents, platformAuditLogs, platformSettings, users } from "../src/db/tables";
import { GatewayConfigService } from "../src/modules/payment/providers/gateway-config.service";
import { PaymentProviderRegistry } from "../src/modules/payment/providers/payment-provider.registry";
import { ChapaProvider } from "../src/modules/payment/providers/chapa.provider";
import { CheckoutReconciler } from "../src/modules/customer/checkout-reconciler.service";
import { startApp, resetRateLimits } from "./helpers/app";
import { BranchFixture, seedBranch } from "./helpers/fixtures";
import { adminSignIn } from "./helpers/admin";
import { guest, ORIGIN } from "./helpers/guest";
import { FakeChapa, FakeEthSwitch } from "./helpers/fake-gateways";

let app: INestApplication;
let A: BranchFixture;
let g: ReturnType<typeof guest>;
let adminToken: string;
let ownerToken: string;
const chapa = new FakeChapa();
const eth = new FakeEthSwitch();
const http = () => request(app.getHttpServer());
const asAdmin = (r: request.Test) => r.set("Authorization", `Bearer ${adminToken}`);

const gateways = async () => (await asAdmin(http().get("/api/platform/payment-gateways")).expect(200)).body.data;
const setGateway = (id: string, body: Record<string, unknown>) => asAdmin(http().put(`/api/platform/payment-gateways/${id}`)).send(body);
const testGateway = async (id: string) =>
  (await asAdmin(http().post(`/api/platform/payment-gateways/${id}/test`)).expect(201)).body.data as { ok: boolean; message: string };

async function clearPlatformSettings() {
  await db.delete(platformSettings).where(like(platformSettings.key, "payment%"));
  app?.get(GatewayConfigService).invalidate();
}

async function intentRow(id: string) {
  const [row] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, id));
  return row;
}

/** Start paying; returns the intent id, the order id it will become, and the guest's session. */
async function startCheckout(body: Record<string, unknown> = {}) {
  const s = await g.startSession(A);
  const res = await g.checkout(A, s, {
    items: [
      { menu_item_id: A.items.macchiato, quantity: 2 },
      { menu_item_id: A.items.firfir, quantity: 1 },
    ],
    ...body,
  });
  if (res.status !== 201) throw new Error(`checkout ${res.status}: ${JSON.stringify(res.body)}`);
  const intentId = res.body.data.intent_id as string;
  const orderId = ((await intentRow(intentId)).checkout as { client_order_id: string }).client_order_id;
  return { s, intentId, orderId, data: res.body.data };
}

const ordersFor = (id: string) => db.select().from(orders).where(eq(orders.id, id));
const paymentsFor = (id: string) => db.select().from(payments).where(eq(payments.order_id, id));

beforeAll(async () => {
  ({ app } = await startApp());
  g = guest(app);
  await clearPlatformSettings();
  await Promise.all([chapa.start(), eth.start()]);
  // The real Chapa adapter, pointed at the stand-in instead of api.chapa.co.
  app.get(PaymentProviderRegistry).register(new ChapaProvider(app.get(GatewayConfigService), chapa.url));

  A = await seedBranch({ name: "Gateway Café" });
  const tag = randomUUID().slice(0, 8);
  await db.insert(users).values([
    { name: "Admin", username: `gw-admin-${tag}`, password_hash: await hash("admin-pass", 4), role: "super_admin", is_active: true },
    { business_id: A.businessId, name: "Owner", username: `gw-owner-${tag}`, password_hash: await hash("owner-pass", 4), role: "owner", is_active: true },
  ]);
  adminToken = await adminSignIn(http, `gw-admin-${tag}`, "admin-pass");
  ownerToken = (await http().post("/api/auth/login").send({ username: `gw-owner-${tag}`, password: "owner-pass" }).expect(201)).body.token.access_token;
});
afterAll(async () => {
  await clearPlatformSettings();
  await Promise.all([chapa.stop(), eth.stop()]);
  await app.close();
  await pool.end();
});
beforeEach(() => resetRateLimits(app));

describe("platform admin: online payment settings", () => {
  it("lists Chapa and EthSwitch, both off, with nothing saved", async () => {
    const data = await gateways();
    expect(data.public_api_url).toBeNull();
    expect(data.gateways.map((x: { id: string }) => x.id)).toEqual(["chapa", "ethswitch"]);
    for (const gw of data.gateways) {
      expect(gw).toMatchObject({ enabled: false, ready: false, complete: false, unreadable: false });
      for (const f of gw.fields) expect(f).toMatchObject({ saved: false });
    }
    const keys = data.gateways.find((x: { id: string }) => x.id === "ethswitch").fields.map((f: { key: string }) => f.key);
    expect(keys).toEqual(["api_url", "username", "password", "callback_secret"]);
  });

  it("is for platform admins only", async () => {
    await http().get("/api/platform/payment-gateways").set("Authorization", `Bearer ${ownerToken}`).expect(403);
    await http().put("/api/platform/payment-gateways/chapa").set("Authorization", `Bearer ${ownerToken}`).send({ enabled: true }).expect(403);
    await http().post("/api/platform/payment-gateways/chapa/test").set("Authorization", `Bearer ${ownerToken}`).expect(403);
    await http().put("/api/platform/payment-gateways-settings").set("Authorization", `Bearer ${ownerToken}`).send({ public_api_url: "https://x.example" }).expect(403);
    await http().get("/api/platform/payment-gateways").set("X-Device-Token", A.deviceToken).expect(403);
    const anon = await http().get("/api/platform/payment-gateways");
    expect([401, 403]).toContain(anon.status);
  });

  it("won't switch a gateway on until it's set up, and checks what's entered", async () => {
    const chapaOn = await setGateway("chapa", { enabled: true }).expect(400);
    expect(chapaOn.body.message).toMatch(/Fill in Secret key before switching Chapa on/);
    const ethOn = await setGateway("ethswitch", { enabled: true, fields: { username: "someone" } }).expect(400);
    expect(ethOn.body.message).toMatch(/Gateway API address/);
    expect(ethOn.body.message).toMatch(/Merchant API password/);
    await setGateway("paypal", { enabled: true }).expect(400);
    await setGateway("chapa", { fields: { not_a_field: "x" } }).expect(400);
    await setGateway("chapa", { fields: { secret_key: "has spaces in it" } }).expect(400);
    await setGateway("chapa", { enabled: "yes" }).expect(400);
    await setGateway("ethswitch", { fields: { api_url: "not a url" } }).expect(400);
    await setGateway("ethswitch", { fields: { api_url: "ftp://gateway.example/rest" } }).expect(400);
    // Nothing was saved by the refused calls.
    expect((await gateways()).gateways.every((x: { enabled: boolean }) => !x.enabled)).toBe(true);
  });

  it("stores keys encrypted and never shows them again — only that one is saved, and its last 4", async () => {
    const hookSecret = `whsec-${randomUUID()}`;
    const res = await setGateway("chapa", { fields: { secret_key: chapa.key, webhook_secret: hookSecret } }).expect(200);
    const body = JSON.stringify(res.body);
    expect(body).not.toContain(chapa.key);
    expect(body).not.toContain(hookSecret);
    const gw = res.body.data.gateways.find((x: { id: string }) => x.id === "chapa");
    expect(gw).toMatchObject({ enabled: false, complete: true, ready: false, mode: "test" });
    const key = gw.fields.find((f: { key: string }) => f.key === "secret_key");
    expect(key).toMatchObject({ saved: true, value: null, hint: chapa.key.slice(-4), secret: true });

    // At rest: sealed, not readable.
    const [row] = await db.select().from(platformSettings).where(eq(platformSettings.key, "payment_gateway:chapa"));
    const raw = JSON.stringify(row.value);
    expect(raw).not.toContain(chapa.key);
    expect(raw).not.toContain(hookSecret);
    expect((row.value as { secrets: string }).secrets).toMatch(/^v1:/);
    expect(row.updated_by).toBeTruthy();

    // Leaving a secret blank keeps it; null removes it.
    await setGateway("chapa", { fields: { secret_key: "" } }).expect(200);
    let now = (await gateways()).gateways.find((x: { id: string }) => x.id === "chapa");
    expect(now.fields.find((f: { key: string }) => f.key === "secret_key").saved).toBe(true);
    await setGateway("chapa", { fields: { webhook_secret: null } }).expect(200);
    now = (await gateways()).gateways.find((x: { id: string }) => x.id === "chapa");
    expect(now.fields.find((f: { key: string }) => f.key === "webhook_secret").saved).toBe(false);

    // The audit trail says what changed, never the values.
    const audit = await db.select().from(platformAuditLogs).where(eq(platformAuditLogs.action, "payments.gateway")).orderBy(desc(platformAuditLogs.created_at));
    expect(audit.length).toBeGreaterThanOrEqual(3);
    const trail = JSON.stringify(audit);
    expect(trail).not.toContain(chapa.key);
    expect(trail).not.toContain(hookSecret);
    expect(audit.some((a) => (a.metadata as { changed_fields?: string[] }).changed_fields?.includes("secret_key"))).toBe(true);
  });

  it("tests the saved keys against the gateway", async () => {
    expect(await testGateway("chapa")).toMatchObject({ ok: true, message: expect.stringMatching(/test key/) });
    await setGateway("chapa", { fields: { secret_key: "CHASECK_TEST-wrong-key" } }).expect(200);
    expect(await testGateway("chapa")).toMatchObject({ ok: false, message: expect.stringMatching(/didn't accept/) });
    await setGateway("chapa", { fields: { secret_key: chapa.key } }).expect(200);

    expect(await testGateway("ethswitch")).toMatchObject({ ok: false, message: expect.stringMatching(/Save the API address/) });
    await setGateway("ethswitch", { fields: { api_url: eth.apiUrl, username: eth.username, password: "wrong" } }).expect(200);
    expect(await testGateway("ethswitch")).toMatchObject({ ok: false, message: expect.stringMatching(/didn't accept the username or password/) });
    await setGateway("ethswitch", { fields: { password: eth.password } }).expect(200);
    expect(await testGateway("ethswitch")).toEqual({ ok: true, message: "Connected to EthSwitch." });
    expect(await testGateway("paypal")).toMatchObject({ ok: false });
  });

  it("keeps the API's public address for gateway notices", async () => {
    const res = await asAdmin(http().put("/api/platform/payment-gateways-settings")).send({ public_api_url: "https://api.cafe.example/api/" }).expect(200);
    expect(res.body.data.public_api_url).toBe("https://api.cafe.example/api");
    const gw = res.body.data.gateways.find((x: { id: string }) => x.id === "chapa");
    expect(gw.notice_urls).toEqual({
      webhook: "https://api.cafe.example/api/public/payments/chapa/webhook",
      callback: "https://api.cafe.example/api/public/payments/chapa/callback",
    });
    await asAdmin(http().put("/api/platform/payment-gateways-settings")).send({ public_api_url: "javascript:alert(1)" }).expect(400);
    await asAdmin(http().put("/api/platform/payment-gateways-settings")).send({ public_api_url: null }).expect(200);
    expect((await gateways()).public_api_url).toBeNull();
  });
});

describe("Chapa", () => {
  beforeAll(async () => {
    await setGateway("ethswitch", { enabled: false }).expect(200);
    await setGateway("chapa", { enabled: true, fields: { secret_key: chapa.key } }).expect(200);
  });

  it("replaces the test gateway for guests", async () => {
    const landing = (await http().get(`/api/public/c/${A.cafeToken}`).expect(200)).body.data;
    expect(landing.options.payment_options).toEqual([{ id: "chapa", name: "Chapa" }]);
    expect(landing.ordering.open).toBe(true);
    const settings = (await http().get("/api/settings/qr").set("X-Device-Token", A.deviceToken).expect(200)).body.data;
    expect(settings.payments).toEqual({ ready: true, options: [{ id: "chapa", name: "Chapa" }], test_only: false, counter: false });
    // The test gateway is no longer accepted.
    const s = await g.startSession(A);
    expect((await g.checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }], provider: "mock" })).status).toBe(400);
  });

  it("sends the guest to Chapa; nothing is ordered until Chapa confirms; then exactly one paid order", async () => {
    const { s, intentId, orderId, data } = await startCheckout({ customer_phone: "+251 911 234 567" });
    expect(data).toMatchObject({ provider: "chapa", status: "pending", total: 270, checkout_url: `https://checkout.chapa.test/checkout/payment/${intentId}` });
    const sent = chapa.initialized[chapa.initialized.length - 1];
    expect(sent).toMatchObject({ amount: "270.00", currency: "ETB", tx_ref: intentId, phone_number: "0911234567" });
    expect(sent.return_url).toBe(`${ORIGIN}/c/${A.cafeToken}?checkout=${intentId}`);
    // No public address saved: no callback_url sent.
    expect(sent.callback_url).toBeUndefined();
    expect(await intentRow(intentId)).toMatchObject({ provider: "chapa", provider_ref: intentId, status: "pending", amount_cents: 27000 });

    // Chapa doesn't know the payment yet: still waiting, nothing ordered.
    expect((await g.checkoutStatus(A, s, intentId).expect(200)).body.data).toEqual({ status: "pending", order: null, needs_help: false, checkout_url: data.checkout_url });
    expect(await ordersFor(orderId)).toHaveLength(0);

    chapa.pay(intentId, "270.00");
    const back = (await g.checkoutStatus(A, s, intentId).expect(200)).body.data;
    expect(back).toMatchObject({ status: "succeeded", needs_help: false, order: { id: orderId, paid: true, stage: "sent", total: 270 } });
    const [order] = await ordersFor(orderId);
    expect(order).toMatchObject({ source: "qr", status: "pending", payment_status: "paid" });
    expect(order.meta).toMatchObject({ paid_online: true, payment_provider: "chapa", payment_intent_id: intentId });
    const pays = await paymentsFor(orderId);
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ payment_method: "chapa", amount: 270, status: "paid", processed_by: null });

    // Asking again changes nothing.
    await g.checkoutStatus(A, s, intentId).expect(200);
    expect(await paymentsFor(orderId)).toHaveLength(1);
  });

  it("sends Chapa the callback address once the public address is saved", async () => {
    await asAdmin(http().put("/api/platform/payment-gateways-settings")).send({ public_api_url: "https://api.cafe.example/api" }).expect(200);
    try {
      const { intentId } = await startCheckout();
      const sent = chapa.initialized.find((x) => x.tx_ref === intentId)!;
      expect(sent.callback_url).toBe("https://api.cafe.example/api/public/payments/chapa/callback");
    } finally {
      await asAdmin(http().put("/api/platform/payment-gateways-settings")).send({ public_api_url: null }).expect(200);
    }
  });

  it("never counts a payment for less than the order, or one Chapa says failed", async () => {
    const short = await startCheckout();
    chapa.pay(short.intentId, "10.00");
    expect((await g.checkoutStatus(A, short.s, short.intentId).expect(200)).body.data).toEqual({ status: "failed", order: null, needs_help: false, checkout_url: null });
    expect(await ordersFor(short.orderId)).toHaveLength(0);

    const wrongCurrency = await startCheckout();
    chapa.pay(wrongCurrency.intentId, "270.00", "success", "USD");
    expect((await g.checkoutStatus(A, wrongCurrency.s, wrongCurrency.intentId).expect(200)).body.data.status).toBe("failed");
    expect(await ordersFor(wrongCurrency.orderId)).toHaveLength(0);

    for (const outcome of ["failed", "cancelled"] as const) {
      const c = await startCheckout();
      chapa.pay(c.intentId, "270.00", outcome);
      expect((await g.checkoutStatus(A, c.s, c.intentId).expect(200)).body.data).toEqual({ status: outcome, order: null, needs_help: false, checkout_url: null });
      expect(await ordersFor(c.orderId)).toHaveLength(0);
    }
  });

  it("Chapa's callback (GET ?trx_ref=) makes us check, and places the order", async () => {
    const { intentId, orderId } = await startCheckout();
    // Before paying, a callback changes nothing (we ask Chapa ourselves).
    const early = await http().get(`/api/public/payments/chapa/callback?trx_ref=${intentId}&status=success`).expect(200);
    expect(early.body).toEqual({ received: true });
    expect(await ordersFor(orderId)).toHaveLength(0);
    expect((await intentRow(intentId)).status).toBe("pending");

    chapa.pay(intentId, "270.00");
    await http().get(`/api/public/payments/chapa/callback?trx_ref=${intentId}&status=success`).expect(200);
    expect(await ordersFor(orderId)).toHaveLength(1);
    expect(await paymentsFor(orderId)).toHaveLength(1);

    for (const ref of [randomUUID(), "not-a-ref", ""]) {
      const res = await http().get(`/api/public/payments/chapa/callback?trx_ref=${encodeURIComponent(ref)}`).expect(200);
      expect(res.body).toEqual({ received: false });
    }
  });

  it("with a webhook secret hash saved, only correctly signed webhooks are acted on", async () => {
    const secret = `hook-${randomUUID()}`;
    await setGateway("chapa", { fields: { webhook_secret: secret } }).expect(200);
    try {
      const send = (payload: Record<string, unknown>, headers: Record<string, string>) => {
        const raw = JSON.stringify(payload);
        let r = http().post("/api/public/payments/chapa/webhook").set("Content-Type", "application/json");
        for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
        return r.send(raw);
      };
      const { intentId, orderId } = await startCheckout();
      chapa.pay(intentId, "270.00");
      const payload = { event: "charge.success", tx_ref: intentId, status: "success", amount: "270.00" };
      const raw = JSON.stringify(payload);

      for (const headers of [{}, { "x-chapa-signature": "0".repeat(64) }, { "x-chapa-signature": createHmac("sha256", "other").update(raw).digest("hex") }]) {
        expect((await send(payload, headers).expect(200)).body).toEqual({ received: false });
      }
      expect(await ordersFor(orderId)).toHaveLength(0);

      const good = await send(payload, { "x-chapa-signature": createHmac("sha256", secret).update(raw).digest("hex") }).expect(200);
      expect(good.body).toEqual({ received: true });
      expect(await ordersFor(orderId)).toHaveLength(1);

      // Chapa's other header: HMAC of the secret hash itself.
      const second = await startCheckout();
      chapa.pay(second.intentId, "270.00");
      const ok = await send(
        { event: "charge.success", tx_ref: second.intentId, status: "success" },
        { "chapa-signature": createHmac("sha256", secret).update(secret).digest("hex") },
      ).expect(200);
      expect(ok.body).toEqual({ received: true });
      expect(await ordersFor(second.orderId)).toHaveLength(1);

      // A properly signed notice still can't mark an unpaid payment paid.
      const unpaid = await startCheckout();
      const forgedBody = { event: "charge.success", tx_ref: unpaid.intentId, status: "success" };
      const forgedRaw = JSON.stringify(forgedBody);
      await send(forgedBody, { "x-chapa-signature": createHmac("sha256", secret).update(forgedRaw).digest("hex") }).expect(200);
      expect(await ordersFor(unpaid.orderId)).toHaveLength(0);
      expect((await intentRow(unpaid.intentId)).status).toBe("pending");
    } finally {
      await setGateway("chapa", { fields: { webhook_secret: null } }).expect(200);
    }
  });

  it("polls, webhooks, callbacks and the background check racing each other make one order and one payment", async () => {
    const { s, intentId, orderId } = await startCheckout();
    chapa.pay(intentId, "270.00");
    const raw = JSON.stringify({ event: "charge.success", tx_ref: intentId, status: "success" });
    const reconciler = app.get(CheckoutReconciler);
    await Promise.all([
      g.checkoutStatus(A, s, intentId),
      g.checkoutStatus(A, s, intentId),
      g.checkoutStatus(A, s, intentId),
      http().post("/api/public/payments/chapa/webhook").set("Content-Type", "application/json").send(raw),
      http().post("/api/public/payments/chapa/webhook").set("Content-Type", "application/json").send(raw),
      http().get(`/api/public/payments/chapa/callback?trx_ref=${intentId}`),
      reconciler.runOnce(),
      app.get(CheckoutReconciler).runOnce(),
    ]);
    expect(await ordersFor(orderId)).toHaveLength(1);
    expect(await paymentsFor(orderId)).toHaveLength(1);
    expect(await intentRow(intentId)).toMatchObject({ status: "succeeded", order_id: orderId });
  });

  it("when Chapa refuses to start a payment, the guest is told and nothing is left open", async () => {
    await setGateway("chapa", { fields: { secret_key: "CHASECK_TEST-revoked" } }).expect(200);
    try {
      const s = await g.startSession(A);
      const res = await g.checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
      expect(res.status).toBe(503);
      expect(res.body.message).toMatch(/couldn't open the payment page/);
      const rows = await db.select().from(paymentIntents).where(eq(paymentIntents.provider, "chapa"));
      const failed = rows.filter((r) => (r.raw as { start_failed?: boolean } | null)?.start_failed);
      expect(failed.length).toBeGreaterThanOrEqual(1);
      for (const f of failed) expect(f).toMatchObject({ status: "failed", order_id: null });
    } finally {
      await setGateway("chapa", { fields: { secret_key: chapa.key } }).expect(200);
    }
  });
});

describe("EthSwitch", () => {
  const lastRegistered = () => eth.registered[eth.registered.length - 1];

  beforeAll(async () => {
    await setGateway("chapa", { enabled: false }).expect(200);
    await setGateway("ethswitch", { enabled: true, fields: { api_url: eth.apiUrl, username: eth.username, password: eth.password } }).expect(200);
  });

  it("registers the order with the gateway and sends the guest to its page", async () => {
    const landing = (await http().get(`/api/public/c/${A.cafeToken}`).expect(200)).body.data;
    expect(landing.options.payment_options).toEqual([{ id: "ethswitch", name: "EthSwitch" }]);

    const { s, intentId, orderId, data } = await startCheckout();
    const reg = lastRegistered();
    expect(reg).toMatchObject({
      userName: eth.username,
      password: eth.password,
      orderNumber: intentId.replace(/-/g, ""),
      amount: "27000",
      currency: "230",
      returnUrl: `${ORIGIN}/c/${A.cafeToken}?checkout=${intentId}`,
      failUrl: `${ORIGIN}/c/${A.cafeToken}?checkout=${intentId}`,
    });
    expect(reg.orderNumber).toHaveLength(32);
    const intent = await intentRow(intentId);
    expect(eth.orders.has(intent.provider_ref!)).toBe(true);
    expect(data).toMatchObject({ provider: "ethswitch", status: "pending", checkout_url: `https://ecom.ethswitch.test/payment/merchants/test/payment_en.html?mdOrder=${intent.provider_ref}` });

    expect((await g.checkoutStatus(A, s, intentId).expect(200)).body.data).toEqual({ status: "pending", order: null, needs_help: false, checkout_url: data.checkout_url });
    expect(await ordersFor(orderId)).toHaveLength(0);

    eth.pay(intent.provider_ref!);
    const back = (await g.checkoutStatus(A, s, intentId).expect(200)).body.data;
    expect(back).toMatchObject({ status: "succeeded", order: { id: orderId, paid: true } });
    const [order] = await ordersFor(orderId);
    expect(order.meta).toMatchObject({ paid_online: true, payment_provider: "ethswitch" });
    const pays = await paymentsFor(orderId);
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ payment_method: "ethswitch", amount: 270 });
  });

  it("never counts an underpaid or declined order", async () => {
    const short = await startCheckout();
    eth.pay((await intentRow(short.intentId)).provider_ref!, 1000);
    expect((await g.checkoutStatus(A, short.s, short.intentId).expect(200)).body.data.status).toBe("failed");
    expect(await ordersFor(short.orderId)).toHaveLength(0);

    const declined = await startCheckout();
    eth.orders.get((await intentRow(declined.intentId)).provider_ref!)!.orderStatus = 6;
    expect((await g.checkoutStatus(A, declined.s, declined.intentId).expect(200)).body.data.status).toBe("failed");
    expect(await ordersFor(declined.orderId)).toHaveLength(0);
  });

  it("the gateway's callback makes us check; with a checksum key, only signed callbacks count", async () => {
    const { intentId, orderId } = await startCheckout();
    const mdOrder = (await intentRow(intentId)).provider_ref!;
    eth.pay(mdOrder);
    const params = { mdOrder, orderNumber: intentId.replace(/-/g, ""), operation: "deposited", status: "1" };
    await http().get("/api/public/payments/ethswitch/callback").query(params).expect(200);
    expect(await ordersFor(orderId)).toHaveLength(1);

    const key = `chk-${randomUUID()}`;
    await setGateway("ethswitch", { fields: { callback_secret: key } }).expect(200);
    try {
      const second = await startCheckout();
      const md2 = (await intentRow(second.intentId)).provider_ref!;
      eth.pay(md2);
      const p2: Record<string, string> = { mdOrder: md2, orderNumber: second.intentId.replace(/-/g, ""), operation: "deposited", status: "1" };
      const signed = Object.keys(p2).sort().map((k) => `${k};${p2[k]};`).join("");
      const checksum = createHmac("sha256", key).update(signed).digest("hex").toUpperCase();

      const unsigned = await http().get("/api/public/payments/ethswitch/callback").query(p2).expect(200);
      expect(unsigned.body).toEqual({ received: false });
      const bad = await http().get("/api/public/payments/ethswitch/callback").query({ ...p2, checksum: "AB".repeat(32) }).expect(200);
      expect(bad.body).toEqual({ received: false });
      expect(await ordersFor(second.orderId)).toHaveLength(0);

      const good = await http().get("/api/public/payments/ethswitch/callback").query({ ...p2, checksum }).expect(200);
      expect(good.body).toEqual({ received: true });
      expect(await ordersFor(second.orderId)).toHaveLength(1);
    } finally {
      await setGateway("ethswitch", { fields: { callback_secret: null } }).expect(200);
    }
  });
});

describe("choosing between gateways", () => {
  beforeAll(async () => {
    await setGateway("chapa", { enabled: true, fields: { secret_key: chapa.key } }).expect(200);
    await setGateway("ethswitch", { enabled: true }).expect(200);
  });

  it("with both on, the guest picks; a choice is required", async () => {
    const landing = (await http().get(`/api/public/c/${A.cafeToken}`).expect(200)).body.data;
    expect(landing.options.payment_options).toEqual([
      { id: "chapa", name: "Chapa" },
      { id: "ethswitch", name: "EthSwitch" },
    ]);
    const s = await g.startSession(A);
    const none = await g.checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
    expect(none.status).toBe(400);
    expect(none.body.message).toMatch(/Choose how you'd like to pay/);
    for (const provider of ["mock", "counter", 42]) {
      expect((await g.checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }], provider })).status).toBe(400);
    }
    // (Each attempt counts toward the guest's per-session limit.)
    resetRateLimits(app);
    const viaEth = await g.checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }], provider: "ethswitch" }).expect(201);
    expect(viaEth.body.data.provider).toBe("ethswitch");
    const viaChapa = await g.checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }], provider: "chapa" }).expect(201);
    expect(viaChapa.body.data.provider).toBe("chapa");
  });

  it("a payment started before a gateway was switched off still completes", async () => {
    const { s, intentId, orderId } = await startCheckout({ provider: "chapa" });
    await setGateway("chapa", { enabled: false }).expect(200);
    try {
      const landing = (await http().get(`/api/public/c/${A.cafeToken}`).expect(200)).body.data;
      expect(landing.options.payment_options).toEqual([{ id: "ethswitch", name: "EthSwitch" }]);
      chapa.pay(intentId, "270.00");
      expect((await g.checkoutStatus(A, s, intentId).expect(200)).body.data).toMatchObject({ status: "succeeded", order: { id: orderId } });
    } finally {
      await setGateway("chapa", { enabled: true }).expect(200);
    }
  });

  it("with every real gateway off, the test gateway is offered again (never on a live server)", async () => {
    await setGateway("chapa", { enabled: false }).expect(200);
    await setGateway("ethswitch", { enabled: false }).expect(200);
    const landing = (await http().get(`/api/public/c/${A.cafeToken}`).expect(200)).body.data;
    expect(landing.options.payment_options).toEqual([{ id: "mock", name: "Online payment (test)" }]);
  });
});

describe("when the encryption key changes", () => {
  it("saved keys can't be read: the gateway stops taking payments until they're entered again", async () => {
    await setGateway("chapa", { enabled: true, fields: { secret_key: chapa.key } }).expect(200);
    const before = process.env.SETTINGS_ENCRYPTION_KEY;
    process.env.SETTINGS_ENCRYPTION_KEY = "rotated-key-0123456789-0123456789";
    try {
      app.get(GatewayConfigService).invalidate();
      const gw = (await gateways()).gateways.find((x: { id: string }) => x.id === "chapa");
      expect(gw).toMatchObject({ enabled: true, unreadable: true, ready: false, complete: false });
      const landing = (await http().get(`/api/public/c/${A.cafeToken}`).expect(200)).body.data;
      expect(landing.options.payment_options.map((o: { id: string }) => o.id)).not.toContain("chapa");
      // Entering the key again fixes it.
      await setGateway("chapa", { fields: { secret_key: chapa.key } }).expect(200);
      const fixed = (await gateways()).gateways.find((x: { id: string }) => x.id === "chapa");
      expect(fixed).toMatchObject({ unreadable: false, ready: true });
    } finally {
      if (before === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY;
      else process.env.SETTINGS_ENCRYPTION_KEY = before;
      app.get(GatewayConfigService).invalidate();
    }
  });
});
