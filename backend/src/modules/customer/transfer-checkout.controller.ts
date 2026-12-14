import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req, UseFilters } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import type { Request } from "express";
import { PublicExceptionFilter } from "./public-exception.filter";
import { RATE_RULES, RateLimiter } from "./rate-limiter";
import { TransferCheckoutService } from "./transfer-checkout.service";

/**
 * The guest's "pay by transfer" page (web /pay/transfer/<ref>): see the
 * café's account and the amount, attach the receipt photo, check the
 * transaction number. <ref> is the payment's random id, known only to the
 * guest who started it.
 */
@ApiExcludeController()
@UseFilters(PublicExceptionFilter)
@Controller("public/payments/transfer")
export class TransferCheckoutController {
  constructor(
    private readonly limiter: RateLimiter,
    private readonly transfers: TransferCheckoutService,
  ) {}

  @Get(":ref")
  async details(@Param("ref", new ParseUUIDPipe()) ref: string, @Req() req: Request) {
    this.limiter.consume(`landing:ip:${req.ip}`, RATE_RULES.landingPerIp, "Please wait a moment and try again.");
    return { status: "success", data: await this.transfers.details(ref) };
  }

  /** Body: the image bytes (image/jpeg, image/png or image/webp). */
  @Put(":ref/photo")
  @HttpCode(200)
  async photo(@Param("ref", new ParseUUIDPipe()) ref: string, @Body() body: unknown, @Req() req: Request) {
    this.limiter.consume(`transfer:photo:${req.ip}`, RATE_RULES.transferPhotoPerIp, "Please wait a moment and try again.");
    await this.transfers.putPhoto(ref, body);
    return { status: "success", data: { has_photo: true } };
  }

  @Post(":ref/verify")
  @HttpCode(200)
  async verify(
    @Param("ref", new ParseUUIDPipe()) ref: string,
    @Body() body: { method?: unknown; reference?: unknown } | null,
    @Req() req: Request,
  ) {
    // Each check calls the bank: keep it to what a real guest needs.
    const wait = "Too many tries. Please wait a few minutes and try again.";
    this.limiter.consume(`transfer:check:ip:${req.ip}`, RATE_RULES.transferCheckPerIp, wait);
    this.limiter.consume(`transfer:check:${ref}`, RATE_RULES.transferCheckPerPayment, wait);
    return { status: "success", data: await this.transfers.verify(ref, body) };
  }

  /** "My bank isn't here": a waiter comes to the guest's table. */
  @Post(":ref/help")
  @HttpCode(200)
  async help(@Param("ref", new ParseUUIDPipe()) ref: string, @Req() req: Request) {
    const wait = "We've let the staff know. Please give them a minute.";
    this.limiter.consume(`transfer:help:ip:${req.ip}`, RATE_RULES.transferCheckPerIp, wait);
    this.limiter.consume(`transfer:help:${ref}`, RATE_RULES.assistPerSession, wait);
    await this.transfers.help(ref);
    return { status: "success", data: { received: true } };
  }
}
