import { randomUUID } from "crypto";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import type { BranchFixture } from "./fixtures";

// The guest's side of QR ordering. Guests always pay before ordering: the
// only way an order is placed is a checkout that the gateway confirms paid.
// In tests (not production, no real gateway switched on) the gateway is the
// mock one, paid through its test checkout page's "complete" call.

export const ORIGIN = "http://localhost:3000";

export function guest(app: INestApplication) {
  const http = () => request(app.getHttpServer());

  const startSession = async (f: BranchFixture): Promise<string> =>
    (await http().get(`/api/public/c/${f.cafeToken}`).expect(200)).body.data.session.token as string;

  /** Start paying for a cart (table 7 unless the body picks another). Nothing is ordered yet. */
  const checkout = (f: BranchFixture, session: string, body: Record<string, unknown> = {}) =>
    http()
      .post(`/api/public/c/${f.cafeToken}/checkout`)
      .set("X-Customer-Session", session)
      .send({ client_order_id: randomUUID(), table_id: f.tableId, return_url: `${ORIGIN}/c/${f.cafeToken}`, ...body });

  /** The mock gateway's checkout page: the guest pays, cancels or fails. */
  const pay = (intentId: string, outcome: "success" | "failed" | "cancelled" = "success") =>
    http().post(`/api/public/payments/mock-gateway/${intentId}/complete`).send({ outcome });

  /** Back from paying: where the checkout stands. */
  const checkoutStatus = (f: BranchFixture, session: string, intentId: string) =>
    http().get(`/api/public/c/${f.cafeToken}/checkout/${intentId}`).set("X-Customer-Session", session);

  /**
   * Checkout → pay → back: the guest's order, placed. Throws with the API's
   * answer when any step fails, so tests read like the old "place an order".
   */
  const placePaidOrder = async (f: BranchFixture, session: string, body: Record<string, unknown> = {}) => {
    const started = await checkout(f, session, body);
    if (started.status !== 201) {
      throw new Error(`checkout failed: ${started.status} ${JSON.stringify(started.body)}`);
    }
    const intentId = started.body.data.intent_id as string;
    const paid = await pay(intentId, "success");
    if (paid.status !== 200) throw new Error(`pay failed: ${paid.status} ${JSON.stringify(paid.body)}`);
    const back = await checkoutStatus(f, session, intentId);
    if (back.status !== 200 || !back.body.data.order) {
      throw new Error(`no order after paying: ${back.status} ${JSON.stringify(back.body)}`);
    }
    return { intentId, order: back.body.data.order as Record<string, any> & { id: string } };
  };

  return { http, startSession, checkout, pay, checkoutStatus, placePaidOrder };
}
