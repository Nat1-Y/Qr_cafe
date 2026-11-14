import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Req, UseFilters } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import type { Request } from "express";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { paymentIntents } from "../../db/tables/payment-intents.table";
import { branches } from "../../db/tables/branches.table";
import { PaymentIntentsService } from "../payment/providers/payment-intents.service";
import { MockOutcome, mockGateway, mockPaymentsAllowed, signMockWebhook } from "../payment/providers/mock.provider";
import { CustomerAccessService } from "./customer-access.service";
import { GuestCheckoutService } from "./guest-checkout.service";
import { PublicExceptionFilter } from "./public-exception.filter";
import { RATE_RULES, RateLimiter } from "./rate-limiter";

const OUTCOMES: MockOutcome[] = ["success", "failed", "cancelled"];

/**
 * The mock payment gateway's side (see mock.provider.ts). The web app's
 * /pay/test/<ref> checkout page reads the payment from here and, when the
 * guest decides, "the gateway" calls our webhook with a signed body — exactly
 * the path a real gateway's callback takes — before sending the guest back.
 *
 * Anyone who opens the page can choose "paid", so on a live server these
 * routes answer 404 (see mockPaymentsAllowed).
 */
@ApiExcludeController()
@UseFilters(PublicExceptionFilter)
@Controller("public/payments/mock-gateway")
export class MockGatewayController {
  constructor(
    private readonly limiter: RateLimiter,
    private readonly intents: PaymentIntentsService,
    private readonly checkout: GuestCheckoutService,
    private readonly access: CustomerAccessService,
  ) {}

  @Get(":ref")
  async details(@Param("ref", new ParseUUIDPipe()) ref: string, @Req() req: Request) {
    this.assertAllowed();
    this.limiter.consume(`landing:ip:${req.ip}`, RATE_RULES.landingPerIp, "Please wait a moment and try again.");
    const intent = await this.find(ref);
    const [branch] = await db.select({ name: branches.name }).from(branches).where(eq(branches.id, intent.branch_id)).limit(1);
    const settings = await this.access.settings(intent.branch_id);
    const checkout = (intent.checkout ?? {}) as { return_url?: string };
    return {
      status: "success",
      data: {
        reference: intent.id,
        merchant: settings.displayName || branch?.name || "Café",
        amount: intent.amount_cents / 100,
        currency: intent.currency,
        status: intent.status,
        return_url: checkout.return_url ?? null,
      },
    };
  }

  @Post(":ref/complete")
  @HttpCode(200)
  async complete(@Param("ref", new ParseUUIDPipe()) ref: string, @Body() body: { outcome?: unknown } | null, @Req() req: Request) {
    this.assertAllowed();
    this.limiter.consume(`landing:ip:${req.ip}`, RATE_RULES.landingPerIp, "Please wait a moment and try again.");
    const outcome = body?.outcome as MockOutcome;
    if (!OUTCOMES.includes(outcome)) throw new BadRequestException("Choose how the test payment ends.");
    const intent = await this.find(ref);

    mockGateway.finish(ref, outcome);
    // The gateway's callback: a signed body; our webhook verifies it, then
    // asks the gateway how the payment really ended before trusting it.
    const payload = {
      event: `payment.${outcome}`,
      reference: ref,
      status: outcome,
      amount: (intent.amount_cents / 100).toFixed(2),
      currency: intent.currency,
    };
    const raw = JSON.stringify(payload);
    const result = await this.intents.handleWebhook("mock", {
      headers: { "x-mock-signature": signMockWebhook(raw), "content-type": "application/json" },
      rawBody: Buffer.from(raw),
      body: payload,
    });
    if (result.intentId) await this.checkout.fulfill(result.intentId);

    const [fresh] = await db.select({ status: paymentIntents.status }).from(paymentIntents).where(eq(paymentIntents.id, ref));
    const checkout = (intent.checkout ?? {}) as { return_url?: string };
    return { status: "success", data: { status: fresh?.status ?? intent.status, return_url: checkout.return_url ?? null } };
  }

  private assertAllowed() {
    if (!mockPaymentsAllowed()) throw new NotFoundException("We couldn't find this payment.");
  }

  private async find(ref: string) {
    const [intent] = await db
      .select()
      .from(paymentIntents)
      .where(and(eq(paymentIntents.id, ref), eq(paymentIntents.provider, "mock")))
      .limit(1);
    if (!intent) throw new NotFoundException("We couldn't find this payment.");
    return intent;
  }
}
