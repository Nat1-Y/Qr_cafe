import { Injectable } from "@nestjs/common";
import { db } from "../../db/drizzle";
import {
  paymentMethods,
  roles,
  users,
  orders,
  payments,
  branches,
  systemSettings,
} from "../../db/schema";
import { and, eq } from "drizzle-orm";
import { hash, compare } from "bcryptjs";
import { getTenant, requireBranchId, requireBusinessId, tenantInsert } from "../../common/tenant/tenant-context";
import { emitCreated, emitDeleted, emitUpdated } from "../sync/sync-emit.util";
import { queueTillWipes } from "../data-cleanup/till-wipe";
import {
  CONFIGURABLE_HISTORY_ROLES,
  DEFAULT_HISTORY_LOOKBACK_DAYS,
  HISTORY_LOOKBACK_SETTING_KEY,
  LookbackMap,
  parseLookbackMap,
  resolveLookbackDays,
} from "../../common/history/lookback";
import {
  ITEM_REQUEST_FINAL_APPROVER_KEY,
  parseFinalApprover,
  type ItemRequestFinalApprover,
} from "../../common/store-requests/final-approver";
import {
  WAITER_VISIBLE_INVENTORY_SETTING_KEY,
  cleanItemIdList,
  parseItemIdList,
} from "../../common/inventory/waiter-visibility";
import {
  ORGANIZATION_ORDER_ALLOWED_USERS_SETTING_KEY,
  cleanOrgOrderUserIdList,
  parseOrgOrderUserIdList,
} from "../../common/organization/organization-settings";


/** Owner switch "Waiters send bank receipts" (per branch, off unless set to "true"). */
export const WAITER_RECEIPTS_SETTING_KEY = "waiter_receipts";
@Injectable()
export class SettingsService {
  // ── Data Management ────────────────────────────────────────────────────────

  async cleanupData(): Promise<{
    ordersDeleted: number;
    paymentsDeleted: number;
  }> {
    const branchId = requireBranchId();
    return await db.transaction(async (tx) => {
      // Scope the wipe to the current branch only — never touch other tenants' data.
      // First delete payments (though cascade should handle it)
      const pResult = await tx
        .delete(payments)
        .where(eq(payments.branch_id, branchId));
      // Then delete orders
      const oResult = await tx
        .delete(orders)
        .where(eq(orders.branch_id, branchId));

      // Tills keep their own copy and never remove an order by themselves, so
      // tell each one to clear it. They do it the next time they are online.
      await queueTillWipes(tx, branchId, getTenant()?.userId);

      console.log(`[SettingsService] Data cleanup: Removed payments and orders for branch ${branchId}.`);

      return {
        ordersDeleted: 0, // Drizzle delete doesn't return count by default in some pg drivers without .returning().count() or similar, but we can just say success
        paymentsDeleted: 0,
      };
    });
  }

  // ── Payment Methods ────────────────────────────────────────────────────────

  async getAllPaymentMethods(): Promise<any[]> {
    return db
      .select()
      .from(paymentMethods)
      .where(
        and(
          eq(paymentMethods.branch_id, requireBranchId()),
          eq(paymentMethods.is_active, true),
        ),
      )
      .orderBy(paymentMethods.display_name);
  }

  async createPaymentMethod(data: any): Promise<any> {
    const [created] = await db
      .insert(paymentMethods)
      .values({
        ...tenantInsert(),
        ...(data.id ? { id: data.id } : {}),
        name: data.name,
        display_name: data.display_name,
        icon: data.icon || null,
        description: data.description || null,
        is_active: data.is_active !== false,
      })
      .returning();
    if (created) {
      await emitCreated(db, "payment_method", "PAYMENT_METHOD_CREATED", created as any);
    }
    return created;
  }

  async updatePaymentMethod(id: string, data: any): Promise<any> {
    const [updated] = await db
      .update(paymentMethods)
      .set({
        name: data.name,
        display_name: data.display_name,
        icon: data.icon,
        description: data.description,
        is_active: data.is_active,
        updated_at: new Date(),
      })
      .where(and(eq(paymentMethods.id, id), eq(paymentMethods.branch_id, requireBranchId())))
      .returning();
    if (!updated) throw new Error("We couldn't find that payment type.");
    await emitUpdated(db, "payment_method", "PAYMENT_METHOD_UPDATED", updated as any);
    return updated;
  }

  async deletePaymentMethod(id: string): Promise<any> {
    const [deleted] = await db
      .update(paymentMethods)
      .set({ is_active: false, updated_at: new Date() })
      .where(and(eq(paymentMethods.id, id), eq(paymentMethods.branch_id, requireBranchId())))
      .returning();
    if (!deleted) throw new Error("We couldn't find that payment type.");
    await emitUpdated(db, "payment_method", "PAYMENT_METHOD_DEACTIVATED", deleted as any);
    return deleted;
  }

  // Per-branch list of waiter/cashier user ids the owner has allowed to attach
  // an order to an organization while placing it. See organization-settings.ts
  // for why it isn't role-scoped.
  async getOrganizationOrderAllowedUserIds(): Promise<{ user_ids: string[] }> {
    const raw = await this.getSystemSetting(ORGANIZATION_ORDER_ALLOWED_USERS_SETTING_KEY);
    return { user_ids: parseOrgOrderUserIdList(raw) };
  }

  async updateOrganizationOrderAllowedUserIds(user_ids: unknown): Promise<{ user_ids: string[] }> {
    const clean = cleanOrgOrderUserIdList(user_ids);
    await this.setSystemSetting(ORGANIZATION_ORDER_ALLOWED_USERS_SETTING_KEY, JSON.stringify(clean));
    return { user_ids: clean };
  }

  // ── Roles ──────────────────────────────────────────────────────────────────

  async getAllRoles(): Promise<any[]> {
    return db.select().from(roles).orderBy(roles.display_name);
  }

  async getRoleById(id: string): Promise<any> {
    const [row] = await db.select().from(roles).where(eq(roles.id, id));
    return row || null;
  }

  async createRole(data: any): Promise<any> {
    const [created] = await db
      .insert(roles)
      .values({
        ...(data.id ? { id: data.id } : {}),
        name: data.name,
        display_name: data.display_name,
        description: data.description || null,
        is_active: data.is_active !== false,
      })
      .returning();
    if (created) {
      await emitCreated(db, "role", "ROLE_CREATED", created as any);
    }
    return created;
  }

  async updateRole(id: string, data: any): Promise<any> {
    const [updated] = await db
      .update(roles)
      .set({
        name: data.name,
        display_name: data.display_name,
        description: data.description,
        is_active: data.is_active,
        updated_at: new Date(),
      })
      .where(eq(roles.id, id))
      .returning();
    if (!updated) throw new Error("We couldn't find that role.");
    await emitUpdated(db, "role", "ROLE_UPDATED", updated as any);
    return updated;
  }

  async deleteRole(id: string): Promise<any> {
    const [deleted] = await db
      .update(roles)
      .set({ is_active: false, updated_at: new Date() })
      .where(eq(roles.id, id))
      .returning();
    if (!deleted) throw new Error("We couldn't find that role.");
    await emitUpdated(db, "role", "ROLE_DEACTIVATED", deleted as any);
    return deleted;
  }

  // ── Seed Defaults ──────────────────────────────────────────────────────────

  async _seedDefaults(): Promise<void> {
    // Seed default roles if roles table is empty
    const existingRoles = await db.select().from(roles);
    if (existingRoles.length === 0) {
      const defaultRoles = [
        {
          name: "admin",
          display_name: "Administrator",
          description: "Can do everything",
          is_active: true,
        },
        {
          name: "cashier",
          display_name: "Cashier",
          description: "Takes payments",
          is_active: true,
        },
        {
          name: "tablet",
          display_name: "Tablet",
          description: "Works on a kitchen or bar order tablet",
          is_active: true,
        },
        {
          name: "cafe_waiter",
          display_name: "Café Waiter",
          description: "Serves customers and takes orders",
          is_active: true,
        },
      ];
      for (const r of defaultRoles) {
        await db.insert(roles).values(r).onConflictDoNothing();
      }
    }

    // Seed default payment methods if table is empty
    const existingPm = await db.select().from(paymentMethods);
    if (existingPm.length === 0) {
      const defaultMethods = [
        {
          name: "cash",
          display_name: "Cash",
          icon: "dollar-sign",
          description: "Cash payment",
          is_active: true,
        },
        {
          name: "qr_code",
          display_name: "QR Code",
          icon: "square",
          description: "QR code payment",
          is_active: true,
        },
        {
          name: "mobile_pay",
          display_name: "Mobile Pay",
          icon: "smartphone",
          description: "Mobile wallet",
          is_active: true,
        },
        {
          name: "card",
          display_name: "Card",
          icon: "credit-card",
          description: "Card payment",
          is_active: true,
        },
      ];
      for (const m of defaultMethods) {
        await db
          .insert(paymentMethods)
          .values({ ...tenantInsert(), ...m })
          .onConflictDoNothing();
      }
    }
  }

  // ── Current-User Settings ───────────────────────────────────────────────────

  async getCurrentUserSettings(userId: string): Promise<any> {
    const cancelPassword = await this.getSystemSetting("cancel_password");

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
      return { cancel_password: cancelPassword, print_copies: "1" };
    }

    const [row] = await db
      .select({
        print_copies: users.print_copies,
      })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.business_id, requireBusinessId())));

    return {
      cancel_password: cancelPassword,
      print_copies: row?.print_copies || "1" 
    };
  }

  async updateCancelPassword(userId: string, password: string): Promise<any> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
      throw new Error("We couldn't find that person.");
    }
    const [user] = await db
      .select({ role: users.role })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.business_id, requireBusinessId())));
    if (!user || user.role !== "admin") {
      throw new Error("Only a manager can change the PIN for cancelling.");
    }

    const hashed = await hash(password, 10);
    await this.setSystemSetting("cancel_password", hashed);
    return { cancel_password: hashed };
  }

  async verifyCancelPassword(
    userId: string,
    password: string,
  ): Promise<boolean> {
    const cancelPassword = await this.getSystemSetting("cancel_password");
    if (!cancelPassword) return false;
    return compare(password, cancelPassword);
  }

  async updatePrintCopies(userId: string, copies: string): Promise<any> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
      return { print_copies: copies };
    }
    const [updated] = await db
      .update(users)
      .set({ print_copies: copies, updated_at: new Date() })
      .where(and(eq(users.id, userId), eq(users.business_id, requireBusinessId())))
      .returning({ print_copies: users.print_copies });
    return updated;
  }

  // ── System Settings ─────────────────────────────────────────────────────────

  async getAllSystemSettings(): Promise<Array<{ key: string; value: string }>> {
    return db
      .select({ key: systemSettings.key, value: systemSettings.value })
      .from(systemSettings)
      .where(eq(systemSettings.branch_id, requireBranchId()));
  }

  async getSystemSetting(key: string): Promise<string | null> {
    const [row] = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(
        and(
          eq(systemSettings.branch_id, requireBranchId()),
          eq(systemSettings.key, key),
        ),
      );
    return row?.value ?? null;
  }

  async setSystemSetting(key: string, value: string): Promise<void> {
    await db
      .insert(systemSettings)
      .values({ ...tenantInsert(), key, value })
      .onConflictDoUpdate({
        target: [systemSettings.branch_id, systemSettings.key],
        set: { value, updated_at: new Date() },
      });
  }

  async getInventorySettings(): Promise<{ allow_low_stock_orders: boolean }> {
    const raw = await this.getSystemSetting("allow_low_stock_orders");
    // Default to true when the branch has never set this explicitly — stock
    // deduction now happens at order placement, so blocking orders on a
    // shortfall by default would be a behavior change most branches don't want.
    return { allow_low_stock_orders: raw == null ? true : raw === "true" };
  }

  async updateInventorySettings(data: { allow_low_stock_orders: boolean }): Promise<{ allow_low_stock_orders: boolean }> {
    await this.setSystemSetting("allow_low_stock_orders", data.allow_low_stock_orders ? "true" : "false");
    return { allow_low_stock_orders: data.allow_low_stock_orders };
  }

  async getMenuAvailabilitySettings(): Promise<{ show_menu_inventory_availability: boolean }> {
    const raw = await this.getSystemSetting("show_menu_inventory_availability");
    return { show_menu_inventory_availability: raw === "true" };
  }

  async updateMenuAvailabilitySettings(data: { show_menu_inventory_availability: boolean }): Promise<{ show_menu_inventory_availability: boolean }> {
    await this.setSystemSetting("show_menu_inventory_availability", data.show_menu_inventory_availability ? "true" : "false");
    return { show_menu_inventory_availability: data.show_menu_inventory_availability };
  }

  // Colours on the waiter's menu. On (the default): every item tile wears its
  // section's colour and the screen takes the picked section's colour. Off:
  // only the section buttons at the top keep their colours; the rest is plain.
  async getWaiterMenuColorsSettings(): Promise<{ waiter_menu_colors: boolean }> {
    const raw = await this.getSystemSetting("waiter_menu_colors");
    return { waiter_menu_colors: raw !== "false" };
  }

  async updateWaiterMenuColorsSettings(data: { waiter_menu_colors: boolean }): Promise<{ waiter_menu_colors: boolean }> {
    await this.setSystemSetting("waiter_menu_colors", data.waiter_menu_colors ? "true" : "false");
    return { waiter_menu_colors: data.waiter_menu_colors };
  }

  // Owner switch: may waiters see their orders and money (orders today, still
  // to pay, wallet, order history)? On unless the owner turned it off.
  async getWaiterSeesOrdersSettings(): Promise<{ waiter_sees_orders: boolean }> {
    const raw = await this.getSystemSetting("waiter_sees_orders");
    return { waiter_sees_orders: raw !== "false" };
  }

  async updateWaiterSeesOrdersSettings(data: { waiter_sees_orders: boolean }): Promise<{ waiter_sees_orders: boolean }> {
    await this.setSystemSetting("waiter_sees_orders", data.waiter_sees_orders ? "true" : "false");
    return { waiter_sees_orders: data.waiter_sees_orders };
  }

  // Owner switch: do waiters send bank transfer receipts (My bank accounts,
  // Verify receipts, Send receipts, Left to send) and does the owner's Waiters
  // page show receipt money? Off unless the owner turned it on: only some
  // businesses work this way. Read by ReceiptChecksService too (same key).
  async getWaiterReceiptsSettings(): Promise<{ waiter_receipts: boolean }> {
    const raw = await this.getSystemSetting(WAITER_RECEIPTS_SETTING_KEY);
    return { waiter_receipts: raw === "true" };
  }

  async updateWaiterReceiptsSettings(data: { waiter_receipts: boolean }): Promise<{ waiter_receipts: boolean }> {
    await this.setSystemSetting(WAITER_RECEIPTS_SETTING_KEY, data.waiter_receipts ? "true" : "false");
    return { waiter_receipts: data.waiter_receipts };
  }

  // Owner switch: may cashiers confirm every payment on their screen at once?
  // Off unless the owner turned it on: normally each order is confirmed alone.
  async getCashierConfirmAllSettings(): Promise<{ cashier_confirm_all: boolean }> {
    const raw = await this.getSystemSetting("cashier_confirm_all");
    return { cashier_confirm_all: raw === "true" };
  }

  async updateCashierConfirmAllSettings(data: { cashier_confirm_all: boolean }): Promise<{ cashier_confirm_all: boolean }> {
    await this.setSystemSetting("cashier_confirm_all", data.cashier_confirm_all ? "true" : "false");
    return { cashier_confirm_all: data.cashier_confirm_all };
  }

  // Per-branch list of inventory item ids the owner has chosen to expose to
  // waiters (e.g. on the sign-in page's Inventory tab). Stored as a single
  // JSON array under one key, mirroring role_history_lookback below.
  async getWaiterVisibleInventoryItemIds(): Promise<{ item_ids: string[] }> {
    const raw = await this.getSystemSetting(WAITER_VISIBLE_INVENTORY_SETTING_KEY);
    return { item_ids: parseItemIdList(raw) };
  }

  async updateWaiterVisibleInventoryItemIds(item_ids: unknown): Promise<{ item_ids: string[] }> {
    const clean = cleanItemIdList(item_ids);
    await this.setSystemSetting(WAITER_VISIBLE_INVENTORY_SETTING_KEY, JSON.stringify(clean));
    return { item_ids: clean };
  }

  async getOrganizationSettings(): Promise<{ allow_cashier_manage_org_orders: boolean }> {
    const raw = await this.getSystemSetting("allow_cashier_manage_org_orders");
    return { allow_cashier_manage_org_orders: raw === "true" };
  }

  async updateOrganizationSettings(data: {
    allow_cashier_manage_org_orders: boolean;
  }): Promise<{ allow_cashier_manage_org_orders: boolean }> {
    await this.setSystemSetting(
      "allow_cashier_manage_org_orders",
      data.allow_cashier_manage_org_orders ? "true" : "false",
    );
    return {
      allow_cashier_manage_org_orders: data.allow_cashier_manage_org_orders,
    };
  }

  async getTableSelectionSettings(): Promise<{ force_table_selection: boolean }> {
    const raw = await this.getSystemSetting("force_table_selection");
    return { force_table_selection: raw === "true" };
  }

  async updateTableSelectionSettings(data: { force_table_selection: boolean }): Promise<{ force_table_selection: boolean }> {
    await this.setSystemSetting("force_table_selection", data.force_table_selection ? "true" : "false");
    return { force_table_selection: data.force_table_selection };
  }

  // Per-branch printer department routing (which printers/stations a department
  // fans its tickets out to). Stored as a JSON blob under a single key so the
  // POS can mirror the whole map into its local config in one shot.
  async getPrinterRoutingSettings(): Promise<{
    printer_department_routing: Record<string, unknown>;
  }> {
    const raw = await this.getSystemSetting("printer_department_routing");
    let parsed: Record<string, unknown> = {};
    if (raw) {
      try {
        const value = JSON.parse(raw);
        if (value && typeof value === "object" && !Array.isArray(value)) {
          parsed = value;
        }
      } catch {
        // Corrupt/legacy value — treat as empty rather than failing the request.
      }
    }
    return { printer_department_routing: parsed };
  }

  async updatePrinterRoutingSettings(data: {
    printer_department_routing: Record<string, unknown>;
  }): Promise<{ printer_department_routing: Record<string, unknown> }> {
    const map =
      data?.printer_department_routing &&
      typeof data.printer_department_routing === "object" &&
      !Array.isArray(data.printer_department_routing)
        ? data.printer_department_routing
        : {};
    await this.setSystemSetting("printer_department_routing", JSON.stringify(map));
    return { printer_department_routing: map };
  }

  async getReceiptSettings(): Promise<{ enable_cashier_receipt: boolean }> {
    const raw = await this.getSystemSetting("enable_cashier_receipt");
    return { enable_cashier_receipt: raw === "true" };
  }

  async updateReceiptSettings(data: { enable_cashier_receipt: boolean }): Promise<{ enable_cashier_receipt: boolean }> {
    await this.setSystemSetting("enable_cashier_receipt", data.enable_cashier_receipt ? "true" : "false");
    return { enable_cashier_receipt: data.enable_cashier_receipt };
  }

  // Whether the POS should print a void/"DO NOT PREPARE" ticket to the kitchen
  // printers when an order that already reached the kitchen is cancelled.
  // Default off when unset — a branch opts in rather than every branch
  // silently starting to print cancellation tickets.
  async getCancellationPrintSettings(): Promise<{ print_cancelled_order_tickets: boolean }> {
    const raw = await this.getSystemSetting("print_cancelled_order_tickets");
    return { print_cancelled_order_tickets: raw === "true" };
  }

  async updateCancellationPrintSettings(data: { print_cancelled_order_tickets: boolean }): Promise<{ print_cancelled_order_tickets: boolean }> {
    await this.setSystemSetting("print_cancelled_order_tickets", data.print_cancelled_order_tickets ? "true" : "false");
    return { print_cancelled_order_tickets: data.print_cancelled_order_tickets };
  }

  // ── Per-role history lookback ───────────────────────────────────────────────
  // How many days of past payment/order history each staff role may view. Stored
  // as a single JSON blob under one key. The owner configures it from the web
  // dashboard; the resolved value for the logging-in user's role rides down on
  // the login response so every client applies the same window.

  async getRoleHistoryLookback(): Promise<{ role_history_lookback: LookbackMap }> {
    const raw = await this.getSystemSetting(HISTORY_LOOKBACK_SETTING_KEY);
    const stored = parseLookbackMap(raw);
    // Always surface a value for each configurable role so the UI has a default
    // to render even before the owner has saved anything.
    const map: LookbackMap = {};
    for (const role of CONFIGURABLE_HISTORY_ROLES) {
      map[role] = stored[role] ?? DEFAULT_HISTORY_LOOKBACK_DAYS;
    }
    for (const [key, value] of Object.entries(stored)) {
      if (!(key in map)) map[key] = value;
    }
    return { role_history_lookback: map };
  }

  async updateRoleHistoryLookback(
    input: LookbackMap,
  ): Promise<{ role_history_lookback: LookbackMap }> {
    const clean: LookbackMap = {};
    for (const [key, value] of Object.entries(input || {})) {
      const n = Number(value);
      if (Number.isFinite(n)) clean[String(key).toLowerCase()] = Math.trunc(n);
    }
    await this.setSystemSetting(
      HISTORY_LOOKBACK_SETTING_KEY,
      JSON.stringify(clean),
    );
    return this.getRoleHistoryLookback();
  }

  // Resolve the lookback (days; null = unlimited) for a role on a specific
  // branch. Used at login, where there is no ambient tenant branch yet.
  async resolveHistoryLookbackForBranch(
    branchId: string | null | undefined,
    role: string | null | undefined,
  ): Promise<number | null> {
    if (!branchId) return resolveLookbackDays(role, {});
    const [row] = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(
        and(
          eq(systemSettings.branch_id, branchId),
          eq(systemSettings.key, HISTORY_LOOKBACK_SETTING_KEY),
        ),
      );
    return resolveLookbackDays(role, parseLookbackMap(row?.value ?? null));
  }

  // Branch-scoped cancellation override password, settable from the owner web
  // dashboard. We never return the stored hash — only whether one is set — so
  // it can't leak to the browser.
  async getCancelPasswordStatus(): Promise<{ is_set: boolean }> {
    const cancelPassword = await this.getSystemSetting("cancel_password");
    return { is_set: !!cancelPassword };
  }

  // Verify a typed cancel-order password against the branch's stored hash. Used
  // by clients (e.g. the web cashier portal) that can't validate locally the way
  // the desktop POS does against its mirrored hash.
  async verifySystemCancelPassword(password: string): Promise<boolean> {
    const cancelPassword = await this.getSystemSetting("cancel_password");
    if (!cancelPassword) return false;
    return compare(password, cancelPassword);
  }

  async updateSystemCancelPassword(password: string): Promise<{ is_set: boolean }> {
    if (!password || password.length < 6) {
      throw new Error("The PIN for cancelling needs at least 6 characters.");
    }
    const hashed = await hash(password, 10);
    await this.setSystemSetting("cancel_password", hashed);
    return { is_set: true };
  }

  // Branch-scoped printer-settings password, settable from the owner web
  // dashboard. Cashiers must enter it before opening the POS printer settings.
  // As with the cancel password we never return the stored hash — only whether
  // one is set — so it can't leak to the browser. The hash still rides down to
  // the desktop POS via system/all sync so it can verify offline.
  async getPrinterPasswordStatus(): Promise<{ is_set: boolean }> {
    const printerPassword = await this.getSystemSetting(
      "printer_settings_password",
    );
    return { is_set: !!printerPassword };
  }

  async verifyPrinterPassword(password: string): Promise<boolean> {
    const printerPassword = await this.getSystemSetting(
      "printer_settings_password",
    );
    if (!printerPassword) return false;
    return compare(password, printerPassword);
  }

  async updatePrinterPassword(password: string): Promise<{ is_set: boolean }> {
    if (!password || password.length < 4) {
      throw new Error("The printer settings password needs at least 4 characters.");
    }
    const hashed = await hash(password, 10);
    await this.setSystemSetting("printer_settings_password", hashed);
    return { is_set: true };
  }

  async getItemRequestFinalApprover(): Promise<{ final_approver: ItemRequestFinalApprover }> {
    const businessId = requireBusinessId();
    const rows = await db
      .select({ branch_id: systemSettings.branch_id, value: systemSettings.value })
      .from(systemSettings)
      .where(and(eq(systemSettings.business_id, businessId), eq(systemSettings.key, ITEM_REQUEST_FINAL_APPROVER_KEY)));
    const here = rows.find((r) => r.branch_id === requireBranchId()) ?? rows[0];
    return { final_approver: parseFinalApprover(here?.value) };
  }

  async updateItemRequestFinalApprover(value: unknown): Promise<{ final_approver: ItemRequestFinalApprover }> {
    if (value !== "owner" && value !== "store") {
      throw new Error("Choose Owner or Receiving Store.");
    }
    const businessId = requireBusinessId();
    const branchRows = await db.select({ id: branches.id }).from(branches).where(eq(branches.business_id, businessId));
    for (const branch of branchRows) {
      await db
        .insert(systemSettings)
        .values({ business_id: businessId, branch_id: branch.id, key: ITEM_REQUEST_FINAL_APPROVER_KEY, value })
        .onConflictDoUpdate({
          target: [systemSettings.branch_id, systemSettings.key],
          set: { value, updated_at: new Date() },
        });
    }
    return { final_approver: value };
  }
}
