import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Post, Put } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { systemSettings } from "../../db/tables/system-settings.table";
import { mainCategories } from "../../db/tables/main-categories.table";
import { menuItems } from "../../db/tables/menu-items.table";
import { branches } from "../../db/tables/branches.table";
import { diningTables } from "../../db/tables/dining-tables.table";
import { generateQrToken } from "../../common/qr/qr-token";
import { RequirePermission } from "../../common/permissions/require-permission.decorator";
import { isFloorRole } from "../../common/permissions/roles";
import { getTenant, requireBranchId, tenantInsert } from "../../common/tenant/tenant-context";
import {
  QR_DISPLAY_NAME_MAX,
  QR_MAX_ITEMS_LIMIT,
  QR_SETTING_KEYS,
  QR_WELCOME_MESSAGE_MAX,
  parseOrderingHours,
} from "../../common/qr/qr-settings";
import { BranchImagesService } from "./branch-images.service";
import { CustomerAccessService } from "./customer-access.service";
import { PaymentProviderRegistry } from "../payment/providers/payment-provider.registry";
import { OrdersGateway } from "../order/orders.gateway";
import { cleanText } from "./customer.validation";
import { publicAllowedOrigins } from "../../common/tenant/public-path";
import { readTransferAccounts, transferAccountListWrites, transferAccountWrites } from "../payment/transfer/transfer-accounts";

/** One printer section ("where it prints") and whether it has a printer. */
export interface SectionRouting {
  key: string;
  name: string;
  printer: string | null;
  routed: boolean;
}

/** printer_department_routing values: a bare printer name, or {printer, stations[]}. */
function printerOf(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  const v = (value ?? {}) as { printer?: unknown; stations?: unknown };
  const main = typeof v.printer === "string" ? v.printer.trim() : "";
  if (main) return main;
  const stations = Array.isArray(v.stations) ? (v.stations as Array<{ printer?: unknown }>) : [];
  const first = stations.map((s) => (typeof s?.printer === "string" ? s.printer.trim() : "")).find(Boolean);
  return first || null;
}

/** Owner settings for QR self-ordering (per branch). */
@ApiTags("settings")
@RequirePermission("settings")
@Controller("settings/qr")
export class QrSettingsController {
  constructor(
    private readonly access: CustomerAccessService,
    private readonly providers: PaymentProviderRegistry,
    private readonly gateway: OrdersGateway,
    private readonly images: BranchImagesService,
  ) {}

  @Get()
  async get() {
    const branchId = requireBranchId();
    const [branch] = await db
      .select({ name: branches.name, phone: branches.phone, qr_token: branches.qr_token, qr_rotated_at: branches.qr_rotated_at })
      .from(branches)
      .where(eq(branches.id, branchId))
      .limit(1);
    return {
      status: "success",
      data: {
        branch: { name: branch?.name ?? "", phone: branch?.phone ?? null },
        // The café's one guest QR code: <guest web app>/c/<token>.
        cafe_qr: { token: branch?.qr_token ?? null, rotated_at: branch?.qr_rotated_at ?? null },
        // The guest page's logo, served at /public/c/<token>/logo?v=<version>.
        logo: await this.logoInfo(branchId),
        // Where the QR code points (the guest web app). GUEST_BASE_URL wins;
        // otherwise the first allowed web origin.
        guest_base_url:
          (process.env.GUEST_BASE_URL || publicAllowedOrigins()[0] || "").replace(/\/+$/, "") || null,
        settings: await this.access.settings(branchId),
        // Guests always pay online before ordering. These are the ways they
        // can pay here (set up by the platform admin); none = no QR orders.
        payments: await this.payments(branchId),
        // The café's own telebirr number / CBE account for "pay by transfer".
        transfer_accounts: await readTransferAccounts(branchId),
        sections: await this.sections(branchId),
      },
    };
  }

  @Put()
  async update(@Body() body: Record<string, unknown>) {
    // Café bank accounts stay on the owner's settings. Waiters save their own.
    if (body?.transferAccounts !== undefined && isFloorRole(getTenant()?.role)) {
      throw new ForbiddenException("Only the owner can change the café's accounts.");
    }
    const branchId = requireBranchId();
    const writes: Array<[string, string]> = [];
    const bool = (k: keyof typeof QR_SETTING_KEYS, v: unknown) => {
      if (v === undefined) return;
      if (typeof v !== "boolean") throw new BadRequestException("Choose on or off.");
      writes.push([QR_SETTING_KEYS[k], v ? "true" : "false"]);
    };
    bool("enabled", body.enabled);
    bool("showPrices", body.showPrices);
    bool("allowNotes", body.allowNotes);
    if (body.displayName !== undefined) {
      const name = cleanText(body.displayName);
      if (name.length > QR_DISPLAY_NAME_MAX) {
        throw new BadRequestException(`Keep the name under ${QR_DISPLAY_NAME_MAX} characters.`);
      }
      writes.push([QR_SETTING_KEYS.displayName, name]);
    }
    if (body.welcomeMessage !== undefined) {
      const msg = cleanText(body.welcomeMessage);
      if (msg.length > QR_WELCOME_MESSAGE_MAX) {
        throw new BadRequestException(`Keep the welcome message under ${QR_WELCOME_MESSAGE_MAX} characters.`);
      }
      writes.push([QR_SETTING_KEYS.welcomeMessage, msg]);
    }
    if (body.maxItemsPerOrder !== undefined) {
      const n = Number(body.maxItemsPerOrder);
      if (!Number.isInteger(n) || n < 1 || n > QR_MAX_ITEMS_LIMIT) {
        throw new BadRequestException(`Choose a number from 1 to ${QR_MAX_ITEMS_LIMIT}.`);
      }
      writes.push([QR_SETTING_KEYS.maxItemsPerOrder, String(n)]);
    }
    if (body.orderingHours !== undefined) {
      if (body.orderingHours === null) {
        writes.push([QR_SETTING_KEYS.orderingHours, ""]);
      } else {
        const raw = JSON.stringify(body.orderingHours);
        if (!parseOrderingHours(raw)) throw new BadRequestException("Enter opening and closing times like 08:00.");
        writes.push([QR_SETTING_KEYS.orderingHours, raw]);
      }
    }

    writes.push(...transferAccountWrites(body));
    writes.push(...transferAccountListWrites(body));

    for (const [key, value] of writes) {
      await db
        .insert(systemSettings)
        .values({ ...tenantInsert(), key, value })
        .onConflictDoUpdate({
          target: [systemSettings.branch_id, systemSettings.key],
          set: { value, updated_at: new Date() },
        });
    }
    return {
      status: "success",
      data: {
        settings: await this.access.settings(branchId),
        transfer_accounts: await readTransferAccounts(branchId),
        payments: await this.payments(branchId),
      },
    };
  }

  /** Upload the guest page's logo: the image bytes, already resized by the dashboard. */
  @Put("logo")
  async putLogo(@Body() body: unknown) {
    const branchId = requireBranchId();
    await this.images.put("logo", branchId, body);
    return { status: "success", data: { logo: await this.logoInfo(branchId) } };
  }

  @Delete("logo")
  async deleteLogo() {
    const branchId = requireBranchId();
    await this.images.remove("logo", branchId);
    return { status: "success", data: { logo: null } };
  }

  /**
   * A new café QR code. Every printed copy of the old one stops working at
   * once, and so do any old per-table cards — the UI confirms first.
   */
  @Post("new-code")
  async newCode() {
    const branchId = requireBranchId();
    const now = new Date();
    const [updated] = await db
      .update(branches)
      .set({ qr_token: generateQrToken(), qr_rotated_at: now, updated_at: now })
      .where(eq(branches.id, branchId))
      .returning({ qr_token: branches.qr_token, qr_rotated_at: branches.qr_rotated_at });
    await db
      .update(diningTables)
      .set({ qr_token: sql`replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')`, qr_rotated_at: now })
      .where(eq(diningTables.branch_id, branchId));
    return { status: "success", data: { cafe_qr: { token: updated.qr_token, rotated_at: updated.qr_rotated_at } } };
  }

  /**
   * Ask the branch's POS to print a sample QR ticket on one section's printer,
   * so the owner can check routing without placing a real order.
   */
  @Post("test-ticket")
  async testTicket(@Body() body: { section?: unknown }) {
    const section = cleanText(body?.section).toLowerCase();
    if (!section) throw new BadRequestException("Choose a section.");
    this.gateway.notifyTestTicket(requireBranchId(), { section });
    return { status: "success", data: { sent: true } };
  }

  private async payments(branchId: string) {
    const options = await this.providers.enabledOptions(branchId);
    const online = options.filter((o) => o.id !== "counter");
    return {
      ready: options.length > 0,
      options,
      // Only the test gateway online: no real money is taken.
      test_only: online.length > 0 && online.every((o) => o.id === "mock"),
      // TESTING ONLY: guests may order now and pay at the counter.
      counter: options.some((o) => o.id === "counter"),
    };
  }

  private async logoInfo(branchId: string): Promise<{ version: string } | null> {
    const version = await this.images.logoVersion(branchId);
    return version ? { version } : null;
  }

  private async sections(branchId: string): Promise<SectionRouting[]> {
    const [routingRow] = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(and(eq(systemSettings.branch_id, branchId), eq(systemSettings.key, "printer_department_routing")))
      .limit(1);
    let routing: Record<string, unknown> = {};
    try {
      routing = routingRow?.value ? (JSON.parse(routingRow.value) as Record<string, unknown>) : {};
    } catch {
      routing = {};
    }
    const routed = new Map(Object.entries(routing).map(([k, v]) => [k.trim().toLowerCase(), printerOf(v)]));

    const named = await db
      .select({ slug: mainCategories.slug, name: mainCategories.name })
      .from(mainCategories)
      .where(and(eq(mainCategories.branch_id, branchId), eq(mainCategories.is_active, true)));
    const used = await db
      .selectDistinct({ main: menuItems.main_category })
      .from(menuItems)
      .where(and(eq(menuItems.branch_id, branchId), inArray(menuItems.type, ["cafe"])));

    const out = new Map<string, string>();
    for (const n of named) out.set(n.slug.trim().toLowerCase(), n.name);
    for (const u of used) {
      const key = String(u.main ?? "").trim().toLowerCase();
      if (key && !out.has(key)) out.set(key, key.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()));
    }
    return [...out.entries()]
      .map(([key, name]) => {
        const printer = routed.get(key) ?? null;
        return { key, name, printer, routed: Boolean(printer) };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
