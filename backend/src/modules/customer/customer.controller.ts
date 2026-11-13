import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseFilters,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { CafeAccess, CustomerAccessService } from "./customer-access.service";
import { CustomerSessionService } from "./customer-session.service";
import { CustomerMenuService } from "./customer-menu.service";
import { CustomerOrderService } from "./customer-order.service";
import { AssistService } from "../order/assist.service";
import { RATE_RULES, RateLimiter } from "./rate-limiter";
import { PublicExceptionFilter } from "./public-exception.filter";
import {
  parseAssist,
  parseGuestAddItems,
  parseGuestOrder,
} from "./customer.validation";
import { PaymentProviderRegistry } from "../payment/providers/payment-provider.registry";
import { PaymentIntentsService } from "../payment/providers/payment-intents.service";
import type { QrSettings } from "../../common/qr/qr-settings";
import { BranchImagesService } from "./branch-images.service";
import { BrandingService } from "../branding/branding.service";
import { GuestCheckoutService } from "./guest-checkout.service";
import { ONLINE_GATEWAY_ID } from "../payment/providers/mock.provider";

const SESSION_HEADER = "x-customer-session";

const SLOW_DOWN = "You're going a bit fast. Please wait a moment and try again.";
const TOO_MANY_ORDERS =
  "That's a lot of orders in a short time. Please wait a few minutes, or ask a member of staff.";
const ASSIST_WAIT = "We've let the staff know. Please give them a minute.";
const PAY_FIRST = "Please pay to send your order.";

const CLOSED_MESSAGES = {
  not_available: "Ordering from your phone isn't available right now. Please order with a member of staff.",
  closed_now: "We're not taking orders from phones right now. Please order with a member of staff.",
} as const;

/**
 * Guest QR self-ordering API. Unauthenticated: the café's QR token in the URL
 * is the only credential and the only source of tenancy (TenantMiddleware
 * gives /api/public/* a "public" context with no branch; each handler resolves
 * the token and runs inside that café's branch). The guest picks their table
 * in the app and sends it with each order. No @RequirePermission — and none is
 * needed: there is no staff identity here at all.
 */
@ApiExcludeController()
@UseFilters(PublicExceptionFilter)
@Controller("public")
export class CustomerController {
  constructor(
    private readonly limiter: RateLimiter,
    private readonly access: CustomerAccessService,
    private readonly sessions: CustomerSessionService,
    private readonly menu: CustomerMenuService,
    private readonly orders: CustomerOrderService,
    private readonly assist: AssistService,
    private readonly payments: PaymentProviderRegistry,
    private readonly intents: PaymentIntentsService,
    private readonly images: BranchImagesService,
    private readonly checkout: GuestCheckoutService,
    private readonly branding: BrandingService,
  ) {}

  @Get("c/:cafeToken")
  async landing(
    @Param("cafeToken") token: string,
    @Req() req: Request,
    @Headers(SESSION_HEADER) presented?: string,
  ) {
    this.limiter.consume(`landing:ip:${req.ip}`, RATE_RULES.landingPerIp, SLOW_DOWN);
    const cafe = await this.access.resolve(token);
    const info = await this.describe(cafe);
    const { session, token: sessionToken } = await this.sessions.startOrResume(
      cafe,
      presented,
      req.headers["user-agent"],
    );
    return {
      status: "success",
      data: { ...info, session: { token: sessionToken, expires_at: session.expiresAt.toISOString() } },
    };
  }

  /**
   * The welcome screen and table list, without starting a session — so the
   * web app can render it on the server (fast first paint) and cache it
   * briefly. Called by the web server, so it isn't limited per IP like the
   * guest routes.
   */
  @Get("c/:cafeToken/info")
  async info(@Param("cafeToken") token: string, @Res({ passthrough: true }) res: Response) {
    const cafe = await this.access.resolve(token);
    const info = await this.describe(cafe);
    res.setHeader("Cache-Control", "public, max-age=30");
    return { status: "success", data: info };
  }

  /** An old per-table card: where it now leads (the café, with that table picked). */
  @Get("t/:tableToken/cafe")
  async fromTableCard(@Param("tableToken") token: string, @Req() req: Request) {
    this.limiter.consume(`landing:ip:${req.ip}`, RATE_RULES.landingPerIp, SLOW_DOWN);
    const { cafeToken, tableId } = await this.access.fromTableCard(token);
    return { status: "success", data: { cafe_token: cafeToken, table_id: tableId } };
  }

  @Get("c/:cafeToken/menu")
  async getMenu(
    @Param("cafeToken") token: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.limiter.consume(`menu:ip:${req.ip}`, RATE_RULES.menuPerIp, SLOW_DOWN);
    const cafe = await this.access.resolve(token);
    const settings = await this.access.settings(cafe.branchId);
    const menu = await this.access.run(cafe, () =>
      this.menu.build({
        showPrices: settings.showPrices,
        imageUrlFor: (id, version) => `/api/public/c/${token}/menu/items/${id}/image${version ? `?v=${version}` : ""}`,
      }),
    );
    const body = { status: "success", data: menu };
    const etag = CustomerMenuService.etagOf(body);
    // Revalidate every time (availability changes), but a 304 costs ~nothing.
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "private, no-cache");
    if (req.headers["if-none-match"] === etag) {
      res.status(304);
      return undefined;
    }
    return body;
  }

  @Get("c/:cafeToken/menu/items/:itemId/image")
  async itemImage(
    @Param("cafeToken") token: string,
    @Param("itemId", new ParseUUIDPipe()) itemId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    this.limiter.consume(`image:ip:${req.ip}`, RATE_RULES.imagePerIp, SLOW_DOWN);
    const cafe = await this.access.resolve(token);
    const img = await this.access.run(cafe, () => this.menu.itemImage(itemId));
    if (!img) throw new NotFoundException("No picture for this item.");
    sendImage(req, res, img);
  }

  /** The café's logo (uploaded by the owner on the dashboard), else its business's logo. */
  @Get("c/:cafeToken/logo")
  async logo(@Param("cafeToken") token: string, @Req() req: Request, @Res() res: Response) {
    this.limiter.consume(`image:ip:${req.ip}`, RATE_RULES.imagePerIp, SLOW_DOWN);
    const cafe = await this.access.resolve(token);
    const img =
      (await this.images.get(cafe.branchId, "logo", cafe.branchId)) ?? (await this.branding.logo(cafe.businessId));
    if (!img) throw new NotFoundException("This café has no logo.");
    sendImage(req, res, img);
  }

  @Post("c/:cafeToken/orders")
  async placeOrder(
    @Param("cafeToken") token: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Headers(SESSION_HEADER) headerSession?: string,
  ) {
    const cafe = await this.access.resolve(token);
    const session = await this.sessions.require(cafe, headerSession ?? sessionFromBody(body));
    this.limiter.consume(`order:ip:${req.ip}`, RATE_RULES.orderPerIp, TOO_MANY_ORDERS);
    this.limiter.consume(`order:s:${session.id}`, RATE_RULES.orderPerSession, TOO_MANY_ORDERS);

    const settings = await this.access.settings(cafe.branchId);
    await this.assertOpen(cafe, settings);
    this.assertPayLater(settings);
    const table = await this.access.table(cafe, tableFromBody(body));
    const input = parseGuestOrder(body, {
      allowNotes: settings.allowNotes,
      maxItems: settings.maxItemsPerOrder,
    });
    const { order, replay } = await this.access.run(cafe, () =>
      this.orders.placeOrder(table, session, input, { requireAccept: settings.requireCashierAccept, autoPrint: settings.autoPrint }),
    );
    await this.sessions.rememberTable(session, table.tableId);
    const payment = await this.access.run(cafe, () =>
      this.intents.checkoutOptions(cafe.branchId, order),
    );
    return { status: "success", data: { order, replay, payment } };
  }

  /**
   * Pay-first: price the guest's cart and start paying for it. Nothing is
   * ordered yet — the order is created once the payment succeeds.
   */
  @Post("c/:cafeToken/checkout")
  async startCheckout(
    @Param("cafeToken") token: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Headers(SESSION_HEADER) headerSession?: string,
  ) {
    const cafe = await this.access.resolve(token);
    const session = await this.sessions.require(cafe, headerSession ?? sessionFromBody(body));
    this.limiter.consume(`order:ip:${req.ip}`, RATE_RULES.orderPerIp, TOO_MANY_ORDERS);
    this.limiter.consume(`order:s:${session.id}`, RATE_RULES.orderPerSession, TOO_MANY_ORDERS);

    const settings = await this.access.settings(cafe.branchId);
    await this.assertOpen(cafe, settings);
    if (!settings.payFirst) throw new BadRequestException("Paying online isn't available here. Please send your order instead.");
    const table = await this.access.table(cafe, tableFromBody(body));
    const input = parseGuestOrder(body, { allowNotes: settings.allowNotes, maxItems: settings.maxItemsPerOrder });
    const started = await this.access.run(cafe, () =>
      this.checkout.start(table, session, input, {
        providerId: ONLINE_GATEWAY_ID,
        returnUrl: (body as { return_url?: unknown } | null)?.return_url,
        requireAccept: settings.requireCashierAccept,
        autoPrint: settings.autoPrint,
      }),
    );
    await this.sessions.rememberTable(session, table.tableId);
    return { status: "success", data: started };
  }

  /** Back from paying: has it gone through? (Re-checks with the provider.) */
  @Get("c/:cafeToken/checkout/:intentId")
  async checkoutStatus(
    @Param("cafeToken") token: string,
    @Param("intentId", new ParseUUIDPipe()) intentId: string,
    @Headers(SESSION_HEADER) headerSession?: string,
  ) {
    const cafe = await this.access.resolve(token);
    const session = await this.sessions.require(cafe, headerSession);
    this.limiter.consume(`read:s:${session.id}`, RATE_RULES.readPerSession, SLOW_DOWN);
    return { status: "success", data: await this.checkout.status(cafe, session, intentId) };
  }

  @Get("c/:cafeToken/orders")
  async listOrders(
    @Param("cafeToken") token: string,
    @Headers(SESSION_HEADER) headerSession?: string,
  ) {
    const cafe = await this.access.resolve(token);
    const session = await this.sessions.require(cafe, headerSession);
    this.limiter.consume(`read:s:${session.id}`, RATE_RULES.readPerSession, SLOW_DOWN);
    const orders = await this.access.run(cafe, () => this.orders.listForSession(session));
    return { status: "success", data: { orders } };
  }

  /** More items for an order the guest already sent (same table, same bill). */
  @Post("c/:cafeToken/orders/:orderId/items")
  async addItems(
    @Param("cafeToken") token: string,
    @Param("orderId", new ParseUUIDPipe()) orderId: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Headers(SESSION_HEADER) headerSession?: string,
  ) {
    const cafe = await this.access.resolve(token);
    const session = await this.sessions.require(cafe, headerSession ?? sessionFromBody(body));
    this.limiter.consume(`order:ip:${req.ip}`, RATE_RULES.orderPerIp, TOO_MANY_ORDERS);
    this.limiter.consume(`order:s:${session.id}`, RATE_RULES.orderPerSession, TOO_MANY_ORDERS);

    const settings = await this.access.settings(cafe.branchId);
    await this.assertOpen(cafe, settings);
    this.assertPayLater(settings);
    const input = parseGuestAddItems(body, {
      allowNotes: settings.allowNotes,
      maxItems: settings.maxItemsPerOrder,
    });
    const order = await this.access.run(cafe, () => this.orders.addItems(session, orderId, input));
    return { status: "success", data: { order } };
  }

  @Post("c/:cafeToken/assist")
  @HttpCode(200)
  async requestAssist(
    @Param("cafeToken") token: string,
    @Body() body: unknown,
    @Headers(SESSION_HEADER) headerSession?: string,
  ) {
    const cafe = await this.access.resolve(token);
    const session = await this.sessions.require(cafe, headerSession ?? sessionFromBody(body));
    const type = parseAssist(body);
    const table = await this.access.table(cafe, tableFromBody(body) ?? session.tableId);
    this.limiter.consume(`assist:s:${session.id}`, RATE_RULES.assistPerSession, ASSIST_WAIT);
    const orderNumbers = await this.access.run(cafe, () => this.orders.openOrderNumbers(session));
    const request = this.assist.raise(cafe.branchId, {
      type,
      table_number: table.tableNumber,
      table_label: table.label,
      waiter_id: table.assignedWaiterId,
      waiter_name: table.assignedWaiterName,
      order_numbers: orderNumbers,
    });
    return { status: "success", data: { received: true, at: request.created_at } };
  }

  /** The guest picked a way to pay (only shown when more than one is enabled). */
  @Post("c/:cafeToken/orders/:orderId/pay")
  @HttpCode(200)
  async startPayment(
    @Param("cafeToken") token: string,
    @Param("orderId", new ParseUUIDPipe()) orderId: string,
    @Body() body: unknown,
    @Headers(SESSION_HEADER) headerSession?: string,
  ) {
    const cafe = await this.access.resolve(token);
    const session = await this.sessions.require(cafe, headerSession ?? sessionFromBody(body));
    this.limiter.consume(`order:s:${session.id}`, RATE_RULES.orderPerSession, TOO_MANY_ORDERS);
    const provider = String((body as { provider?: unknown } | null)?.provider ?? "");
    const started = await this.access.run(cafe, async () => {
      const mine = (await this.orders.listForSession(session)).find((o) => o.id === orderId);
      if (!mine) throw new NotFoundException("We couldn't find that order.");
      return this.intents.start(cafe.branchId, provider, mine, String((body as { return_url?: unknown } | null)?.return_url ?? ""));
    });
    return { status: "success", data: started };
  }

  /** "How would you like to pay?" — only enabled providers. */
  @Get("c/:cafeToken/payment-options")
  async paymentOptions(@Param("cafeToken") token: string) {
    const cafe = await this.access.resolve(token);
    const options = await this.access.run(cafe, () => this.payments.enabledOptions(cafe.branchId));
    return { status: "success", data: { options } };
  }

  /**
   * Provider callbacks. Routed straight to the adapter, which must verify the
   * signature over the raw bytes; unverified calls change nothing.
   */
  @Post("payments/:provider/webhook")
  @HttpCode(200)
  async paymentWebhook(@Param("provider") provider: string, @Req() req: Request & { rawBody?: Buffer }) {
    const result = await this.intents.handleWebhook(provider, {
      headers: req.headers,
      rawBody: req.rawBody,
      body: req.body,
    });
    // A paid pay-first checkout becomes its order now.
    if (result.intentId) await this.checkout.fulfill(result.intentId);
    return { received: result.accepted };
  }

  /** Who/where for the guest app: the café, its tables, open or closed, and options. */
  private async describe(cafe: CafeAccess) {
    const [settings, tables, logoVersion, brand] = await Promise.all([
      this.access.settings(cafe.branchId),
      this.access.tables(cafe),
      this.images.logoVersion(cafe.branchId),
      this.branding.info(cafe.businessId),
    ]);
    const ordering = this.access.orderingState(cafe, settings, tables.length);
    return {
      cafe: {
        // The owner's name for the guest page, else the branch's own name.
        name: settings.displayName || cafe.branchName,
        // An uploaded logo is served at /public/c/:token/logo?v=<version>;
        // logo_url is an older externally hosted one, if set.
        // The café's own logo wins; else the business's brand logo ("b…" so
        // the two never share a cached address).
        logo_version: logoVersion ?? (brand.logo_version ? `b${brand.logo_version}` : null),
        logo_url: cafe.logoUrl,
        // The business's brand colour; the guest page themes itself with it.
        brand_color: brand.color,
        phone: cafe.phone,
        currency: cafe.currency,
        welcome_message: settings.welcomeMessage || null,
      },
      tables,
      ordering: {
        open: ordering.open,
        reason: ordering.reason,
        message: ordering.reason ? CLOSED_MESSAGES[ordering.reason] : null,
        hours: settings.orderingHours,
      },
      options: {
        show_prices: settings.showPrices,
        allow_notes: settings.allowNotes,
        max_items: settings.maxItemsPerOrder,
        // Guests pay online before their order goes in.
        pay_first: settings.payFirst,
      },
    };
  }

  /** With pay-first on, orders only come in through a paid checkout. */
  private assertPayLater(settings: QrSettings) {
    if (settings.payFirst) {
      throw new ConflictException({ statusCode: 409, code: "pay_first", message: PAY_FIRST });
    }
  }

  private async assertOpen(cafe: CafeAccess, settings: QrSettings) {
    const tables = await this.access.tables(cafe);
    const state = this.access.orderingState(cafe, settings, tables.length);
    if (!state.open && state.reason) {
      throw new ForbiddenException({ statusCode: 403, code: "ordering_closed", message: CLOSED_MESSAGES[state.reason] });
    }
  }
}

/**
 * Send picture bytes. Versioned URLs (?v=…) never change, so phones keep them
 * for a year; unversioned ones are rechecked hourly.
 */
function sendImage(req: Request, res: Response, img: { mime: string; bytes: Buffer }) {
  res.setHeader("Content-Type", img.mime);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", req.query.v ? "public, max-age=31536000, immutable" : "public, max-age=3600");
  res.send(img.bytes);
}

function sessionFromBody(body: unknown): string | undefined {
  const s = (body as { session?: unknown } | null)?.session;
  return typeof s === "string" ? s : undefined;
}

function tableFromBody(body: unknown): string | undefined {
  const t = (body as { table_id?: unknown } | null)?.table_id;
  return typeof t === "string" ? t : undefined;
}
