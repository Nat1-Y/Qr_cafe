import { Controller, ForbiddenException, Post, Body, Get, Param, Put, Query } from "@nestjs/common";
import {
  ApiBody,
  ApiOperation,
  ApiOkResponse,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import { PaymentService } from "./payment.service";
import {
  DepartmentSettleRequestDto,
  PaymentQrResponseDto,
  PaymentRequestDto,
  PaymentResponseDto,
  PaymentStatusUpdateDto,
  PaymentsResponseDto,
  QRDataRequestDto,
} from "./dto/payment.dto";
import { AlsoReadWith, RequirePermission } from "../../common/permissions/require-permission.decorator";
import { mySections, refuseSectionCashier, sectionKey } from "../../common/permissions/cashier-sections";
import { normalizePaymentRowStatus } from "../../common/status/order-status.constants";
import { requireBranchId } from "../../common/tenant/tenant-context";
import { OrderService } from "../order/order.service";
import { PaymentProviderRegistry } from "./providers/payment-provider.registry";

@ApiTags("payments")
@RequirePermission("payments")
@Controller("payments")
export class PaymentController {
  constructor(
    private paymentService: PaymentService,
    private registry: PaymentProviderRegistry,
    private orderService: OrderService,
  ) {}

  /** A section cashier sees only payments taken for their sections. */
  private async onlyMine<T extends { meta?: unknown }>(list: T[]): Promise<T[]> {
    const sections = await mySections();
    if (!sections) return list;
    return list.filter((p) => {
      const meta = (p.meta ?? {}) as { scope?: string; department?: string };
      return meta.scope === "department" && sections.includes(sectionKey(meta.department));
    });
  }

  @ApiOperation({ summary: "Create a payment" })
  @ApiBody({ type: PaymentRequestDto })
  @ApiOkResponse({ type: PaymentResponseDto })
  @Post()
  async createPayment(@Body() body: PaymentRequestDto) {
    // Section cashiers pay through settle-department. The one whole-order row
    // they may write is the "cancelled" mark for an order that is all theirs.
    if (normalizePaymentRowStatus((body as { status?: unknown })?.status) === "cancelled") {
      await this.orderService.assertMayCancel(String(body?.order_id ?? ""));
    } else {
      await refuseSectionCashier();
    }
    const payment = await this.paymentService.create(body);
    return {
      status: "success",
      message: "Payment saved",
      data: { payment },
    };
  }

  @ApiOperation({ summary: "List pending payments" })
  @ApiOkResponse({ type: PaymentsResponseDto })
  @Get("pending")
  async getPendingPayments() {
    const payments = await this.onlyMine(await this.paymentService.getPendingPayments());
    return { status: "success", data: { payments, count: payments.length } };
  }

  @ApiOperation({ summary: "Get payment history (paginated, date-windowed)" })
  @ApiQuery({ name: "status", required: false })
  @ApiQuery({ name: "payment_method", required: false })
  @ApiQuery({ name: "processed_by", required: false })
  @ApiQuery({ name: "date_from", required: false })
  @ApiQuery({ name: "date_to", required: false })
  @ApiQuery({ name: "search", required: false })
  @ApiQuery({
    name: "page",
    required: false,
    description: "1-based page number",
  })
  @ApiQuery({
    name: "limit",
    required: false,
    description: "Page size (max 100)",
  })
  @ApiQuery({
    name: "amount_mismatch",
    required: false,
    description:
      "true to only return payments where the client-sent amount disagreed with the order total (meta.amount_mismatch)",
  })
  @ApiOkResponse({ type: PaymentsResponseDto })
  @AlsoReadWith("items_sold")
  @Get("history")
  async getPaymentHistory(@Query() query: any) {
    const filters: any = {};
    [
      "status",
      "payment_method",
      "processed_by",
      "date_from",
      "date_to",
      "search",
      "page",
      "limit",
      "sort_by",
      "sort_dir",
      "amount_mismatch",
      "channel",
    ].forEach((k) => {
      if (query[k]) filters[k] = query[k];
    });
    const result = await this.paymentService.getPaymentHistory(filters);
    return { status: "success", data: result };
  }

  @ApiOperation({
    summary:
      "Customer payments: money guests paid online themselves, grouped by way of paying",
  })
  @ApiQuery({ name: "date_from", required: false })
  @ApiQuery({ name: "date_to", required: false })
  @ApiQuery({ name: "payment_method", required: false })
  @ApiQuery({ name: "page", required: false })
  @ApiQuery({ name: "limit", required: false })
  @Get("customer")
  async getCustomerPayments(@Query() query: any) {
    await refuseSectionCashier();
    // Every online way of paying. The test gateway only shows when it's
    // offered (or has taken money in this window).
    const methods = (await this.registry.describe(requireBranchId()))
      .map((m) => ({
        id: m.id,
        name: m.name,
        enabled: m.enabled,
        hideWhenEmpty: m.id === "mock" && !m.enabled,
      }));
    const pick = (k: string) =>
      typeof query[k] === "string" && query[k] ? (query[k] as string) : undefined;
    const result = await this.paymentService.getCustomerPayments(
      {
        date_from: pick("date_from"),
        date_to: pick("date_to"),
        payment_method: pick("payment_method"),
        page: pick("page"),
        limit: pick("limit"),
      },
      methods,
    );
    return { status: "success", data: result };
  }

  @ApiOperation({ summary: "Get all payments for an order" })
  @ApiParam({ name: "orderId", required: true })
  @ApiOkResponse({ type: PaymentsResponseDto })
  @Get("order/:orderId")
  async getOrderPayments(@Param("orderId") orderId: string) {
    const payments = await this.onlyMine(await this.paymentService.findByOrderId(orderId));
    return { status: "success", data: { payments, count: payments.length } };
  }

  @ApiOperation({ summary: "Get a payment by ID" })
  @ApiParam({ name: "id", required: true })
  @ApiOkResponse({ type: PaymentResponseDto })
  @Get(":id")
  async getPayment(@Param("id") id: string) {
    const found = await this.paymentService.findById(id);
    const [payment] = found ? await this.onlyMine([found]) : [];
    if (!payment) return { status: "error", message: "We couldn't find that payment." };
    return { status: "success", data: { payment } };
  }

  @ApiOperation({ summary: "Update payment status" })
  @ApiParam({ name: "id", required: true })
  @ApiBody({ type: PaymentStatusUpdateDto })
  @ApiOkResponse({ type: PaymentResponseDto })
  @Put(":id/status")
  async updatePaymentStatus(
    @Param("id") id: string,
    @Body() body: PaymentStatusUpdateDto,
  ) {
    await refuseSectionCashier();
    const updated = await this.paymentService.updateStatus(
      id,
      body.status,
      body.processed_by,
    );
    return {
      status: "success",
      message: "Payment saved",
      data: { payment: updated },
    };
  }

  @ApiOperation({ summary: "Confirm a payment" })
  @ApiParam({ name: "id", required: true })
  @ApiBody({ type: PaymentStatusUpdateDto })
  @ApiOkResponse({ type: PaymentResponseDto })
  @Post(":id/confirm")
  async confirmPayment(
    @Param("id") id: string,
    @Body() body: PaymentStatusUpdateDto,
  ) {
    await refuseSectionCashier();
    const confirmed = await this.paymentService.confirmPayment(
      id,
      body.processed_by,
    );
    // Try to build receipt elsewhere; return payment for now
    return {
      status: "success",
      message: "Payment confirmed",
      data: { payment: confirmed },
    };
  }

  @ApiOperation({
    summary: "Settle one department's share of an order (split payment)",
  })
  @ApiBody({ type: DepartmentSettleRequestDto })
  @ApiOkResponse({ type: PaymentResponseDto })
  @Post("settle-department")
  async settleDepartment(@Body() body: DepartmentSettleRequestDto) {
    const sections = await mySections();
    const wanted = sectionKey(body?.department);
    if (sections && !sections.includes(wanted)) {
      throw new ForbiddenException("You take payment for your section only.");
    }
    const result = await this.paymentService.settleDepartment(body);
    return {
      status: "success",
      message: result.fully_paid
        ? "Order fully paid"
        : "Section paid",
      data: result,
    };
  }
}
