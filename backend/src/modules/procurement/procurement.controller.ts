import { Body, Controller, Get, Param, Post, Put, Query } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { RequirePermission } from "../../common/permissions/require-permission.decorator";
import { ProcurementService } from "./procurement.service";
import { ProcurementMoneyService } from "./procurement-money.service";

// Buying (procurement). The "procurement" permission opens the area; who may
// do each step (ask, approve, buy, receive, pay) is checked in the services.
// Actions are POST so a role with only "ask" still reaches them; the service
// refuses steps that aren't theirs.
@ApiTags("procurement")
@RequirePermission("procurement")
@Controller("procurement")
export class ProcurementController {
  constructor(
    private readonly flow: ProcurementService,
    private readonly money: ProcurementMoneyService,
  ) {}

  private ok(data: unknown, message?: string) {
    return { status: "success", ...(message ? { message } : {}), data };
  }

  // ── me, rules, pickers ──
  @ApiOperation({ summary: "What I may do, the rules, and what waits for me" })
  @Get("me")
  async me() {
    const me = await this.flow.me();
    const owed = await this.money.owedSummary();
    return this.ok({ ...me, owed });
  }

  @Get("settings")
  async settings() {
    return this.ok(await this.flow.getSettings());
  }

  @ApiOperation({ summary: "Change the approval limit (owner only)" })
  @Post("settings")
  async saveSettings(@Body() body: any) {
    return this.ok(await this.flow.saveSettings(body), "Saved");
  }

  @Get("items")
  async items() {
    return this.ok(await this.flow.items());
  }

  @Get("items/low")
  async lowStock() {
    return this.ok(await this.flow.lowStock());
  }

  @Get("locations")
  async locations() {
    return this.ok(await this.flow.locations());
  }

  @Get("approvals")
  async approvals() {
    return this.ok(await this.flow.approvals());
  }

  // ── requests ──
  @Get("requests")
  async listRequests(@Query("scope") scope?: string, @Query("status") status?: string) {
    return this.ok(await this.flow.listRequests({ scope, status }));
  }

  @Post("requests")
  async createRequest(@Body() body: any) {
    return this.ok(await this.flow.createRequest(body), body?.send === false ? "Saved" : "Sent");
  }

  @Get("requests/:id")
  async getRequest(@Param("id") id: string) {
    return this.ok(await this.flow.getRequest(id));
  }

  @Post("requests/:id/edit")
  async updateRequest(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.flow.updateRequest(id, body), body?.send ? "Sent again" : "Saved");
  }

  @Post("requests/:id/send")
  async sendRequest(@Param("id") id: string) {
    return this.ok(await this.flow.sendRequest(id), "Sent");
  }

  @Post("requests/:id/decide")
  async decideRequest(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.flow.decideRequest(id, body), "Saved");
  }

  @Post("requests/:id/cancel")
  async cancelRequest(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.flow.cancelRequest(id, body), "Cancelled");
  }

  // ── buy orders ──
  @Get("orders")
  async listOrders(@Query("status") status?: string, @Query("supplier_id") supplier_id?: string) {
    return this.ok(await this.flow.listOrders({ status, supplier_id }));
  }

  @Get("orders/to-receive")
  async toReceive() {
    return this.ok(await this.flow.toReceive());
  }

  @Post("orders")
  async createOrder(@Body() body: any) {
    return this.ok(await this.flow.createOrder(body), "Buy order saved");
  }

  @Get("orders/:id")
  async getOrder(@Param("id") id: string) {
    return this.ok(await this.flow.getOrder(id));
  }

  @Post("orders/:id/edit")
  async updateOrder(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.flow.updateOrder(id, body), "Saved");
  }

  @Post("orders/:id/submit")
  async submitOrder(@Param("id") id: string) {
    return this.ok(await this.flow.submitOrder(id), "Sent");
  }

  @Post("orders/:id/decide")
  async decideOrder(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.flow.decideOrder(id, body), "Saved");
  }

  @Post("orders/:id/ordered")
  async markOrdered(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.flow.markOrdered(id, body), "Marked as ordered");
  }

  @Post("orders/:id/cancel")
  async cancelOrder(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.flow.cancelOrder(id, body), "Cancelled");
  }

  @Post("orders/:id/close")
  async closeOrder(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.flow.closeOrder(id, body), "Closed");
  }

  @Post("orders/:id/receive")
  async receive(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.flow.receive(id, body), "Goods saved. The store is updated.");
  }

  @Post("orders/:id/invoice")
  async createInvoice(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.money.createInvoice(id, body), "Bill saved");
  }

  @Post("orders/:id/returns")
  async createReturn(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.money.createReturn(id, body), "Return saved");
  }

  // ── suppliers ──
  @Get("suppliers")
  async listSuppliers() {
    return this.ok(await this.money.listSuppliers());
  }

  @Post("suppliers")
  async createSupplier(@Body() body: any) {
    return this.ok(await this.money.createSupplier(body), "Supplier added");
  }

  @Get("suppliers/:id")
  async getSupplier(@Param("id") id: string) {
    return this.ok(await this.money.getSupplier(id));
  }

  @Put("suppliers/:id")
  async updateSupplier(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.money.updateSupplier(id, body), "Saved");
  }

  // ── bills, payments ──
  @Get("invoices")
  async listInvoices(@Query("supplier_id") supplier_id?: string, @Query("open") open?: string) {
    return this.ok(await this.money.listInvoices({ supplier_id, open }));
  }

  @Post("invoices/:id/cancel")
  async voidInvoice(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.money.voidInvoice(id, body), "Bill cancelled");
  }

  @Get("payments")
  async listPayments(@Query("supplier_id") supplier_id?: string, @Query("from") from?: string, @Query("to") to?: string) {
    return this.ok(await this.money.listPayments({ supplier_id, from, to }));
  }

  @Post("payments")
  async createPayment(@Body() body: any) {
    return this.ok(await this.money.createPayment(body), "Payment saved");
  }

  // ── returns ──
  @Get("returns")
  async listReturns(@Query("status") status?: string) {
    return this.ok(await this.money.listReturns({ status }));
  }

  @Get("returns/:id")
  async getReturn(@Param("id") id: string) {
    return this.ok(await this.money.getReturn(id));
  }

  @Post("returns/:id/edit")
  async updateReturn(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.money.updateReturn(id, body), "Sent again");
  }

  @Post("returns/:id/decide")
  async decideReturn(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.money.decideReturn(id, body), "Saved");
  }

  @Post("returns/:id/cancel")
  async cancelReturn(@Param("id") id: string, @Body() body: any) {
    return this.ok(await this.money.cancelReturn(id, body), "Cancelled");
  }

  // ── history, reports ──
  @Get("history")
  async history(@Query("from") from?: string, @Query("to") to?: string, @Query("type") type?: string) {
    return this.ok(await this.money.history({ from, to, type }));
  }

  @Get("reports")
  async reports(@Query("from") from?: string, @Query("to") to?: string) {
    return this.ok(await this.money.reports({ from, to }));
  }
}
