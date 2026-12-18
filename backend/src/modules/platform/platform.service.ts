import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, count, desc, eq, isNull, ne, or, sql, sum } from "drizzle-orm";
import { hash } from "bcryptjs";
import db from "../../db/drizzle";
import { businesses } from "../../db/tables/businesses.table";
import { branches } from "../../db/tables/branches.table";
import { branchDevices } from "../../db/tables/branch-devices.table";
import { users } from "../../db/tables/users.table";
import { orders } from "../../db/tables/orders.table";
import { platformAuditLogs } from "../../db/tables/platform-audit-logs.table";
import {
  DEFAULT_BRANCH_ID,
  DEFAULT_BUSINESS_ID,
  getTenant,
} from "../../common/tenant/tenant-context";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  todayInZone,
  zonedDayBoundaryToUtc,
} from "../../common/time/branch-timezone";
import { AuthService } from "../auth/auth.service";
import { BrandingService, parseBrandColor } from "../branding/branding.service";
import { RESERVED_SLUGS, parseBusinessSlug, slugify } from "../../common/business-slug";
import { PURCHASE_FB_CHECK } from "../store-requests/purchase-steps";

// How long without a heartbeat before a device counts as offline.
const DEVICE_ONLINE_WINDOW_MS = 5 * 60 * 1000;

interface AuditInput {
  action: string;
  target_type: "business" | "branch" | "user" | "payment_gateway";
  target_id?: string | null;
  target_label?: string | null;
  business_id?: string | null;
  metadata?: Record<string, unknown>;
}

const BCRYPT_ROUNDS = parseInt(process.env.BCRYPT_SALT_ROUNDS || "10", 10);

// Roles a super admin may provision under a business. Branch-scoped roles must
// be pinned to a branch; business-wide roles (owner/business_admin) carry no
// branch. Branch admins are pinned to a single branch (see users.table.ts) and
// sign in to the web dashboard scoped to that branch alone.
const BRANCH_SCOPED_ROLES = [
  "admin",
  "cashier",
  "kitchen_staff",
  "cafe_waiter",
] as const;
const BUSINESS_WIDE_ROLES = ["owner", "business_admin"] as const;
const ASSIGNABLE_ROLES = [
  ...BUSINESS_WIDE_ROLES,
  ...BRANCH_SCOPED_ROLES,
] as const;
type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

// Revenue counts every order that wasn't cancelled/voided. total_amount is whole
// birr (see orders.table.ts); we coalesce nulls so the SUM never returns null.
const REVENUE_FILTER = sql`lower(coalesce(${orders.status}, '')) not in ('cancelled', 'canceled', 'voided', 'void')`;


// All platform queries run UNSCOPED (super admin sees every tenant). The
// PlatformGuard restricts these routes to scope === "platform".
@Injectable()
export class PlatformService {
  constructor(
    private readonly authService: AuthService,
    private readonly branding: BrandingService,
  ) {}

  /**
   * Owners, business admins and super admins sign in with just a username (no
   * branch or business picked first), as do F&B managers. The users table only
   * keeps these unique within one business, so refuse a new business-wide
   * account whose username another such account already uses anywhere on the
   * platform — otherwise sign-in can't tell the two apart.
   */
  private async assertSignInUsernameFree(username: string) {
    const [clash] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.username, username),
          or(isNull(users.branch_id), eq(users.role, "fb_manager")),
        ),
      )
      .limit(1);
    if (clash) {
      throw new BadRequestException(
        `Username "${username}" is already used by another account. Pick a different one.`,
      );
    }
  }

  /** Audit a logo / brand colour change made from the business page. */
  async recordBrandChange(businessId: string, metadata: Record<string, unknown>) {
    const [b] = await db
      .select({ name: businesses.name })
      .from(businesses)
      .where(eq(businesses.id, businessId))
      .limit(1);
    await this.recordAudit({
      action: "business.brand",
      target_type: "business",
      target_id: businessId,
      target_label: b?.name ?? null,
      business_id: businessId,
      metadata,
    });
  }

  /** Audit a change to an online payment gateway (never the secret values). */
  async recordPaymentGatewayChange(gateway: string, metadata: Record<string, unknown>) {
    await this.recordAudit({
      action: "payments.gateway",
      target_type: "payment_gateway",
      target_label: gateway,
      metadata,
    });
  }

  /** Append an entry to the super-admin audit trail. Never throws into the caller. */
  private async recordAudit(entry: AuditInput) {
    try {
      const actor = getTenant();
      await db.insert(platformAuditLogs).values({
        actor_user_id: actor?.userId ?? null,
        actor_username: actor?.username ?? null,
        action: entry.action,
        target_type: entry.target_type,
        target_id: entry.target_id ?? null,
        target_label: entry.target_label ?? null,
        business_id: entry.business_id ?? null,
        metadata: (entry.metadata ?? {}) as any,
      });
    } catch {
      // Auditing must not break the operation it records.
    }
  }

  async overview() {
    // Midnight today in the platform timezone (not the server process's
    // ambient one — see branch-timezone.ts) for the "today" slice of
    // orders/revenue.
    const startOfToday = zonedDayBoundaryToUtc(
      todayInZone(DEFAULT_BUSINESS_TIMEZONE),
      DEFAULT_BUSINESS_TIMEZONE,
      false,
    );

    const [
      [biz],
      [activeBiz],
      [branchRows],
      [deviceRows],
      [userRows],
      [orderRows],
      [todayRows],
    ] = await Promise.all([
      db.select({ c: count() }).from(businesses),
      db
        .select({ c: count() })
        .from(businesses)
        .where(eq(businesses.is_active, true)),
      db.select({ c: count() }).from(branches),
      db.select({ c: count() }).from(branchDevices).where(ne(branchDevices.status, "pending")),
      db.select({ c: count() }).from(users),
      db
        .select({ c: count(), revenue: sum(orders.total_amount) })
        .from(orders)
        .where(REVENUE_FILTER),
      db
        .select({ c: count(), revenue: sum(orders.total_amount) })
        .from(orders)
        .where(
          and(REVENUE_FILTER, sql`${orders.created_at} >= ${startOfToday}`),
        ),
    ]);
    return {
      businesses: Number(biz.c),
      active_businesses: Number(activeBiz.c),
      branches: Number(branchRows.c),
      devices: Number(deviceRows.c),
      users: Number(userRows.c),
      orders: Number(orderRows.c),
      revenue: Number(orderRows.revenue ?? 0),
      orders_today: Number(todayRows.c),
      revenue_today: Number(todayRows.revenue ?? 0),
    };
  }

  /**
   * Cross-tenant monitoring analytics for the super admin. Filters every
   * operational metric by an optional business, optional branch, and a date
   * range, then returns the pieces a dashboard needs: headline totals, a daily
   * time series (revenue + orders, gap-filled), a per-branch breakdown, and an
   * order-status breakdown. Revenue uses the same non-cancelled filter as the
   * rest of the platform surface (orders.total_amount is whole birr).
   */
  async analytics(params: {
    business_id?: string | null;
    branch_id?: string | null;
    from?: string | null;
    to?: string | null;
  }) {
    // Resolve the [from, toExclusive) window. Inputs are YYYY-MM-DD; default to
    // the trailing 30 days when unspecified. `to` is inclusive of its whole day,
    // so the exclusive upper bound is the following midnight. Every boundary
    // resolves against Africa/Addis_Ababa — every branch's own timezone today —
    // rather than the server process's ambient one (see branch-timezone.ts:
    // that mismatch silently dropped the first 3 local hours of each day from
    // every date-filtered report). This view can span multiple
    // businesses/branches at once, so there's no single "the" branch to look
    // one up for; Addis Ababa is the whole platform's timezone as of today.
    const timeZone = DEFAULT_BUSINESS_TIMEZONE;
    const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
    const shiftDateStr = (dateStr: string, days: number): string => {
      const [y, m, d] = dateStr.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      dt.setUTCDate(dt.getUTCDate() + days);
      return dt.toISOString().slice(0, 10);
    };

    const toDateStr =
      params.to && DAY_RE.test(params.to) ? params.to : todayInZone(timeZone);
    const fromDateStr =
      params.from && DAY_RE.test(params.from)
        ? params.from
        : shiftDateStr(toDateStr, -29);

    const fromDay = zonedDayBoundaryToUtc(fromDateStr, timeZone, false);
    const toExclusive = zonedDayBoundaryToUtc(
      shiftDateStr(toDateStr, 1),
      timeZone,
      false,
    );

    const businessId = params.business_id?.trim() || null;
    const branchId = params.branch_id?.trim() || null;

    // Shared scope: date window + optional business/branch. `scopeConds` covers
    // every order in range; `revenueConds` additionally drops cancelled orders.
    const scopeConds: any[] = [
      sql`${orders.created_at} >= ${fromDay}`,
      sql`${orders.created_at} < ${toExclusive}`,
    ];
    if (businessId) scopeConds.push(eq(orders.business_id, businessId));
    if (branchId) scopeConds.push(eq(orders.branch_id, branchId));
    const revenueConds = [...scopeConds, REVENUE_FILTER];

    // Bucket by calendar day as seen in the platform timezone, not the DB
    // session's (UTC) — otherwise every day's bucket starts 3 hours early and
    // the chart mislabels the last 3 hours of each Addis-local day into the
    // next one. `orders.created_at` is a `timestamp` with no zone attached,
    // written under a UTC session — its stored value is already a UTC wall
    // clock reading with the zone stripped off. A single `AT TIME ZONE
    // 'Africa/Addis_Ababa'` would instead RE-interpret that UTC reading as if
    // it were already an Addis wall clock, shifting it 3 hours the wrong way.
    // The first `AT TIME ZONE 'UTC'` promotes it to a true timestamptz
    // (instant) — a no-op on the value, since it already reads as UTC — and
    // only the second conversion actually maps that instant onto Addis local
    // time.
    // Aliased (not just typed) with `.as("day")`: the SELECT list must name
    // this column "day" in the actual SQL text so GROUP BY/ORDER BY can refer
    // to that alias instead of re-embedding the expression below. Repeating
    // `${timeZone}` verbatim in groupBy/orderBy binds a *new* query parameter
    // each time ($1, $5, $6, ...), and Postgres compares GROUP BY/ORDER BY
    // expressions to the SELECT list syntactically, before parameter values
    // are bound — different parameter numbers make otherwise-identical
    // expressions look unrelated, so Postgres rejects the query with "column
    // must appear in the GROUP BY clause" even though every placeholder
    // carries the same value at execution time. Grouping/ordering by the
    // alias (which Postgres allows) sidesteps the duplicate-parameter
    // mismatch entirely.
    const dayExpr =
      sql<string>`to_char((${orders.created_at} AT TIME ZONE 'UTC' AT TIME ZONE ${timeZone}), 'YYYY-MM-DD')`.as(
        "day",
      );
    const statusExpr = sql<string>`lower(coalesce(${orders.status}, 'unknown'))`;

    const [
      [summaryRow],
      seriesRows,
      branchRows,
      statusRows,
      branchOptions,
    ] = await Promise.all([
      db
        .select({
          orders: count(),
          revenue: sum(orders.total_amount),
          branches: sql<number>`count(distinct ${orders.branch_id})`,
          businesses: sql<number>`count(distinct ${orders.business_id})`,
        })
        .from(orders)
        .where(and(...revenueConds)),
      db
        .select({
          day: dayExpr,
          orders: count(),
          revenue: sum(orders.total_amount),
        })
        .from(orders)
        .where(and(...revenueConds))
        .groupBy((aliases) => [aliases.day])
        .orderBy((aliases) => [asc(aliases.day)]),
      db
        .select({
          branch_id: orders.branch_id,
          branch_name: branches.name,
          business_name: businesses.name,
          orders: count(),
          revenue: sum(orders.total_amount),
        })
        .from(orders)
        .leftJoin(branches, eq(orders.branch_id, branches.id))
        .leftJoin(businesses, eq(orders.business_id, businesses.id))
        .where(and(...revenueConds))
        .groupBy(orders.branch_id, branches.name, businesses.name),
      db
        .select({ status: statusExpr, orders: count() })
        .from(orders)
        .where(and(...scopeConds))
        .groupBy(statusExpr),
      businessId
        ? db
            .select({ id: branches.id, name: branches.name })
            .from(branches)
            .where(eq(branches.business_id, businessId))
            .orderBy(asc(branches.created_at))
        : Promise.resolve([] as { id: string; name: string }[]),
    ]);

    // Gap-fill the daily series so charts render a continuous axis even on days
    // with no orders.
    const seriesMap = new Map(
      seriesRows.map((r) => [
        r.day,
        { orders: Number(r.orders), revenue: Number(r.revenue ?? 0) },
      ]),
    );
    // "YYYY-MM-DD" strings compare lexicographically in calendar order, so a
    // plain string walk is safe here — no Date-object arithmetic (and no
    // timezone ambiguity) needed.
    const series: { date: string; orders: number; revenue: number }[] = [];
    for (
      let dateStr = fromDateStr;
      dateStr <= toDateStr;
      dateStr = shiftDateStr(dateStr, 1)
    ) {
      const hit = seriesMap.get(dateStr);
      series.push({
        date: dateStr,
        orders: hit?.orders ?? 0,
        revenue: hit?.revenue ?? 0,
      });
    }

    const by_branch = branchRows
      .map((r) => ({
        branch_id: r.branch_id,
        branch_name: r.branch_name ?? "—",
        business_name: r.business_name ?? "—",
        orders: Number(r.orders),
        revenue: Number(r.revenue ?? 0),
      }))
      .sort((a, b) => b.revenue - a.revenue);

    const by_status = statusRows
      .map((r) => ({ status: r.status, orders: Number(r.orders) }))
      .sort((a, b) => b.orders - a.orders);

    const totalOrders = Number(summaryRow.orders);
    const totalRevenue = Number(summaryRow.revenue ?? 0);

    return {
      range: { from: fromDateStr, to: toDateStr },
      scope: { business_id: businessId, branch_id: branchId },
      summary: {
        orders: totalOrders,
        revenue: totalRevenue,
        avg_order_value: totalOrders > 0 ? totalRevenue / totalOrders : 0,
        branches_active: Number(summaryRow.branches ?? 0),
        businesses_active: Number(summaryRow.businesses ?? 0),
      },
      series,
      by_branch,
      by_status,
      branches: branchOptions,
    };
  }

  async listBusinesses() {
    const [rows, branchCounts, userCounts, orderStats] = await Promise.all([
      db.select().from(businesses).orderBy(asc(businesses.created_at)),
      db
        .select({ business_id: branches.business_id, c: count() })
        .from(branches)
        .groupBy(branches.business_id),
      db
        .select({ business_id: users.business_id, c: count() })
        .from(users)
        .groupBy(users.business_id),
      db
        .select({
          business_id: orders.business_id,
          c: count(),
          revenue: sum(orders.total_amount),
        })
        .from(orders)
        .where(REVENUE_FILTER)
        .groupBy(orders.business_id),
    ]);

    const branchMap = new Map(
      branchCounts.map((r) => [r.business_id, Number(r.c)]),
    );
    const userMap = new Map(
      userCounts.map((r) => [r.business_id, Number(r.c)]),
    );
    const orderMap = new Map(
      orderStats.map((r) => [
        r.business_id,
        { orders: Number(r.c), revenue: Number(r.revenue ?? 0) },
      ]),
    );
    const brandMap = await this.branding.infoMany(rows.map((b) => b.id));

    return rows.map((b) => ({
      ...b,
      branch_count: branchMap.get(b.id) ?? 0,
      user_count: userMap.get(b.id) ?? 0,
      order_count: orderMap.get(b.id)?.orders ?? 0,
      revenue: orderMap.get(b.id)?.revenue ?? 0,
      brand: brandMap.get(b.id) ?? { color: null, logo_version: null },
    }));
  }

  async getBusiness(id: string) {
    const [business] = await db
      .select()
      .from(businesses)
      .where(eq(businesses.id, id))
      .limit(1);
    if (!business) throw new NotFoundException("We couldn't find that business.");

    const businessBranches = await db
      .select()
      .from(branches)
      .where(eq(branches.business_id, id))
      .orderBy(asc(branches.created_at));

    const [staff, [orderStats], [todayStats]] = await Promise.all([
      db
        .select({
          id: users.id,
          name: users.name,
          username: users.username,
          role: users.role,
          is_active: users.is_active,
          branch_id: users.branch_id,
          phone: users.phone,
          created_at: users.created_at,
        })
        .from(users)
        .where(eq(users.business_id, id))
        .orderBy(asc(users.created_at)),
      db
        .select({ c: count(), revenue: sum(orders.total_amount) })
        .from(orders)
        .where(and(eq(orders.business_id, id), REVENUE_FILTER)),
      (() => {
        // Same platform-timezone "today" boundary as overview() above.
        const startOfToday = zonedDayBoundaryToUtc(
          todayInZone(DEFAULT_BUSINESS_TIMEZONE),
          DEFAULT_BUSINESS_TIMEZONE,
          false,
        );
        return db
          .select({ c: count(), revenue: sum(orders.total_amount) })
          .from(orders)
          .where(
            and(
              eq(orders.business_id, id),
              REVENUE_FILTER,
              sql`${orders.created_at} >= ${startOfToday}`,
            ),
          );
      })(),
    ]);

    const branchNameById = new Map(businessBranches.map((b) => [b.id, b.name]));
    const owner = business.owner_user_id
      ? staff.find((u) => u.id === business.owner_user_id) ?? null
      : null;

    return {
      ...business,
      brand: await this.branding.info(id),
      branches: businessBranches,
      owner,
      users: staff.map((u) => ({
        ...u,
        branch_name: u.branch_id ? branchNameById.get(u.branch_id) ?? null : null,
      })),
      stats: {
        orders: Number(orderStats.c),
        revenue: Number(orderStats.revenue ?? 0),
        orders_today: Number(todayStats.c),
        revenue_today: Number(todayStats.revenue ?? 0),
        users: staff.length,
        branches: businessBranches.length,
      },
    };
  }

  /** Create a business and provision its initial owner account in one transaction. */
  async createBusiness(input: {
    name: string;
    slug?: string;
    plan?: string;
    max_branches?: number | null;
    /** "#rrggbb"; the logo is uploaded separately once the business exists. */
    brand_color?: string | null;
    owner: {
      name: string;
      username: string;
      password: string;
      first_name?: string;
      last_name?: string;
      phone?: string;
    };
  }) {
    const name = String(input?.name || "").trim();
    if (!name) throw new BadRequestException("Enter a business name.");
    if (!input?.owner?.username || !input?.owner?.password) {
      throw new BadRequestException("Enter the owner's username and password.");
    }

    // The short name is also the business's own sign-in address (/<slug>).
    // Typed by the admin: must be free. Made from the name: made free.
    const typedSlug = input.slug ? parseBusinessSlug(input.slug) : null;
    const slug = typedSlug ?? (await this.freeSlugFrom(name));
    // Check the colour before creating anything, so a typo can't leave a half-made business.
    const brandColor = parseBrandColor(input.brand_color);

    if (typedSlug && (await this.slugTaken(typedSlug))) {
      throw new BadRequestException(`Another business already uses the short name "${typedSlug}".`);
    }

    const ownerUsername = String(input.owner.username).trim();
    await this.assertSignInUsernameFree(ownerUsername);

    const passwordHash = await hash(input.owner.password, BCRYPT_ROUNDS);

    const result = await db.transaction(async (tx) => {
      const [business] = await tx
        .insert(businesses)
        .values({
          name,
          slug,
          plan: input.plan || "standard",
          max_branches: input.max_branches ?? null,
        })
        .returning();

      const [owner] = await tx
        .insert(users)
        .values({
          business_id: business.id,
          name: input.owner.name || ownerUsername,
          username: ownerUsername,
          password_hash: passwordHash,
          role: "owner",
          first_name: input.owner.first_name ?? null,
          last_name: input.owner.last_name ?? null,
          phone: input.owner.phone ?? null,
          is_active: true,
        })
        .returning();

      const [updated] = await tx
        .update(businesses)
        .set({ owner_user_id: owner.id, updated_at: new Date() })
        .where(eq(businesses.id, business.id))
        .returning();

      return {
        ...updated,
        owner: { id: owner.id, username: owner.username, name: owner.name },
      };
    });

    const brand = brandColor
      ? await this.branding.setColor(result.id, brandColor)
      : { color: null, logo_version: null };

    await this.recordAudit({
      action: "business.create",
      target_type: "business",
      target_id: result.id,
      target_label: result.name,
      business_id: result.id,
      metadata: { plan: result.plan, owner_username: result.owner.username, brand_color: brandColor },
    });
    return { ...result, brand };
  }

  private async slugTaken(slug: string, exceptId?: string): Promise<boolean> {
    const [row] = await db
      .select({ id: businesses.id })
      .from(businesses)
      .where(eq(businesses.slug, slug))
      .limit(1);
    return !!row && row.id !== exceptId;
  }

  /** A free short name made from the business name: "tomoca", then "tomoca-2"… */
  private async freeSlugFrom(name: string): Promise<string> {
    let base = slugify(name);
    if (!base || RESERVED_SLUGS.has(base)) base = base ? `${base}-cafe` : "cafe";
    base = base.slice(0, 55).replace(/-$/, "");
    for (let n = 1; n < 1000; n++) {
      const candidate = n === 1 ? base : `${base}-${n}`;
      if (!(await this.slugTaken(candidate))) return candidate;
    }
    return `${base}-${Date.now().toString(36)}`;
  }

  async updateBusiness(
    id: string,
    patch: {
      slug?: string;
      name?: string;
      plan?: string;
      max_branches?: number | null;
      is_active?: boolean;
      /** "F&B manager checks purchases" (see store-requests/purchase-steps.ts). */
      purchase_fb_check?: boolean;
    },
  ) {
    const updates: Record<string, any> = { updated_at: new Date() };
    if (patch.name !== undefined) updates.name = String(patch.name).trim();
    if (patch.slug !== undefined) {
      const slug = parseBusinessSlug(patch.slug);
      if (await this.slugTaken(slug, id)) {
        throw new BadRequestException(`Another business already uses the short name "${slug}".`);
      }
      updates.slug = slug;
    }
    if (patch.plan !== undefined) updates.plan = patch.plan;
    if (patch.max_branches !== undefined)
      updates.max_branches = patch.max_branches;
    if (patch.is_active !== undefined) updates.is_active = patch.is_active;
    if (patch.purchase_fb_check !== undefined) {
      if (typeof patch.purchase_fb_check !== "boolean") {
        throw new BadRequestException("Turn the purchase steps on or off.");
      }
      // Only this key changes; the rest of meta stays.
      updates.meta = sql`coalesce(${businesses.meta}, '{}'::jsonb) || ${JSON.stringify({
        [PURCHASE_FB_CHECK]: patch.purchase_fb_check,
      })}::jsonb`;
    }

    const [updated] = await db
      .update(businesses)
      .set(updates)
      .where(eq(businesses.id, id))
      .returning();
    if (!updated) throw new NotFoundException("We couldn't find that business.");

    const action =
      patch.is_active === true
        ? "business.activate"
        : patch.is_active === false
          ? "business.suspend"
          : "business.update";
    await this.recordAudit({
      action,
      target_type: "business",
      target_id: updated.id,
      target_label: updated.name,
      business_id: updated.id,
      metadata: { changes: patch },
    });
    return updated;
  }

  /** Create a branch under a business (respects the plan's max_branches limit). */
  async createBranch(
    businessId: string,
    input: { name: string; slug?: string; parent_branch_id?: string | null },
  ) {
    const [business] = await db
      .select()
      .from(businesses)
      .where(eq(businesses.id, businessId))
      .limit(1);
    if (!business) throw new NotFoundException("We couldn't find that business.");

    const name = String(input?.name || "").trim();
    if (!name) throw new BadRequestException("Enter a branch name.");

    if (business.max_branches != null) {
      const [{ c }] = await db
        .select({ c: count() })
        .from(branches)
        .where(eq(branches.business_id, businessId));
      if (Number(c) >= business.max_branches) {
        throw new BadRequestException(
          `This package can't have more branches (most is ${business.max_branches})`,
        );
      }
    }

    const slug = slugify(input.slug || name) || `branch-${Date.now()}`;
    const [branch] = await db
      .insert(branches)
      .values({
        business_id: businessId,
        name,
        slug,
        parent_branch_id: input.parent_branch_id ?? null,
      })
      .returning();

    await this.recordAudit({
      action: "branch.create",
      target_type: "branch",
      target_id: branch.id,
      target_label: branch.name,
      business_id: businessId,
    });
    return branch;
  }

  /**
   * Hard-delete a business and everything constrained to it. FK cascades remove
   * its branches and devices; users are deleted explicitly (their FK is SET NULL,
   * which would otherwise leave orphaned, tenant-less accounts).
   */
  async deleteBusiness(id: string) {
    if (id === DEFAULT_BUSINESS_ID) {
      throw new BadRequestException(
        "You can't delete the main business. The till app needs it.",
      );
    }

    const [business] = await db
      .select({ id: businesses.id, name: businesses.name })
      .from(businesses)
      .where(eq(businesses.id, id))
      .limit(1);
    if (!business) throw new NotFoundException("We couldn't find that business.");

    await db.transaction(async (tx) => {
      await tx.delete(users).where(eq(users.business_id, id));
      // branches + branch_devices cascade from the businesses FK.
      await tx.delete(businesses).where(eq(businesses.id, id));
    });

    await this.recordAudit({
      action: "business.delete",
      target_type: "business",
      target_id: id,
      target_label: business.name,
      business_id: id,
    });
    return { id, deleted: true };
  }

  /** Hard-delete a single branch (its devices cascade away; child branches detach). */
  async deleteBranch(businessId: string, branchId: string) {
    if (branchId === DEFAULT_BRANCH_ID) {
      throw new BadRequestException(
        "You can't delete the main branch. The till app needs it.",
      );
    }

    const [branch] = await db
      .select({
        id: branches.id,
        name: branches.name,
        business_id: branches.business_id,
      })
      .from(branches)
      .where(eq(branches.id, branchId))
      .limit(1);
    if (!branch || branch.business_id !== businessId) {
      throw new NotFoundException("We couldn't find that branch in this business.");
    }

    await db.delete(branches).where(eq(branches.id, branchId));

    await this.recordAudit({
      action: "branch.delete",
      target_type: "branch",
      target_id: branchId,
      target_label: branch.name,
      business_id: businessId,
    });
    return { id: branchId, deleted: true };
  }

  /**
   * Every user across the platform, divided by business and listing each
   * business's branches. Users carry no branch link, so they are grouped at the
   * business level; tenant-less accounts (platform admins) land in their own group.
   */
  async listAllUsers() {
    const [businessRows, branchRows, userRows] = await Promise.all([
      db.select().from(businesses).orderBy(asc(businesses.created_at)),
      db.select().from(branches).orderBy(asc(branches.created_at)),
      db
        .select({
          id: users.id,
          business_id: users.business_id,
          branch_id: users.branch_id,
          name: users.name,
          username: users.username,
          role: users.role,
          is_active: users.is_active,
          created_at: users.created_at,
        })
        .from(users)
        .orderBy(asc(users.created_at)),
    ]);

    const branchNameById = new Map(branchRows.map((br) => [br.id, br.name]));
    const withBranchName = userRows.map((u) => ({
      ...u,
      branch_name: u.branch_id ? branchNameById.get(u.branch_id) ?? null : null,
    }));

    const branchesByBusiness = new Map<string, typeof branchRows>();
    for (const br of branchRows) {
      const list = branchesByBusiness.get(br.business_id) ?? [];
      list.push(br);
      branchesByBusiness.set(br.business_id, list);
    }

    const usersByBusiness = new Map<string | null, typeof withBranchName>();
    for (const u of withBranchName) {
      const key = u.business_id ?? null;
      const list = usersByBusiness.get(key) ?? [];
      list.push(u);
      usersByBusiness.set(key, list);
    }

    const groups = businessRows.map((b) => ({
      business: {
        id: b.id,
        name: b.name,
        slug: b.slug,
        plan: b.plan,
        is_active: b.is_active,
      },
      branches: (branchesByBusiness.get(b.id) ?? []).map((br) => ({
        id: br.id,
        name: br.name,
        slug: br.slug,
        is_active: br.is_active,
      })),
      users: usersByBusiness.get(b.id) ?? [],
    }));

    const orphans = usersByBusiness.get(null) ?? [];
    if (orphans.length > 0) {
      groups.push({ business: null as any, branches: [], users: orphans });
    }

    return { groups, total_users: userRows.length };
  }

  /**
   * Reset any user's password to a new value. Super-admin only — no knowledge of
   * the current password is required. The new hash overwrites password_hash and
   * the action is recorded in the audit trail (never the password itself).
   */
  async resetUserPassword(userId: string, newPassword: string) {
    const password = String(newPassword || "");
    if (password.length < 8) {
      throw new BadRequestException(
        "Password needs at least 8 characters.",
      );
    }

    const [user] = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        business_id: users.business_id,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) throw new NotFoundException("We couldn't find that person.");

    const passwordHash = await hash(password, BCRYPT_ROUNDS);
    await db
      .update(users)
      .set({ password_hash: passwordHash, updated_at: new Date() })
      .where(eq(users.id, userId));

    await this.recordAudit({
      action: "user.reset_password",
      target_type: "user",
      target_id: user.id,
      target_label: user.username ?? user.name,
      business_id: user.business_id,
    });

    return { id: user.id, reset: true };
  }

  /**
   * Mint a real owner session for a business's owner account, without touching
   * their password. Lets a super admin see exactly what the owner sees when
   * investigating an issue. The resulting JWT is a normal "owner"-scope token
   * (see AuthService.login) stamped with who impersonated whom, and the action
   * is recorded in the audit trail.
   */
  async impersonateOwner(businessId: string) {
    const [business] = await db
      .select()
      .from(businesses)
      .where(eq(businesses.id, businessId))
      .limit(1);
    if (!business) throw new NotFoundException("We couldn't find that business.");
    if (!business.owner_user_id) {
      throw new BadRequestException("This business has no owner account yet");
    }

    const [owner] = await db
      .select()
      .from(users)
      .where(eq(users.id, business.owner_user_id))
      .limit(1);
    if (!owner) throw new NotFoundException("We couldn't find the owner account.");
    if (!owner.is_active) {
      throw new BadRequestException("The owner account is turned off.");
    }

    const actor = getTenant();
    const token = await this.authService.login(owner, {
      id: actor?.userId ?? "",
      username: actor?.username ?? "unknown",
    });

    await this.recordAudit({
      action: "user.impersonate",
      target_type: "user",
      target_id: owner.id,
      target_label: owner.username ?? owner.name,
      business_id: business.id,
    });

    return {
      status: "success",
      message: `Signed in as ${owner.username ?? owner.name}`,
      user: {
        id: owner.id,
        username: owner.username,
        role: owner.role,
        full_name: `${owner.first_name || ""} ${owner.last_name || ""}`.trim() || owner.name,
        // owner/business_admin are UNLIMITED_HISTORY_ROLES regardless of
        // branch, so this always resolves to null — no need to look it up.
        history_lookback_days: null,
      },
      token,
    };
  }

  /**
   * Provision a staff/owner account under a specific business (and branch, for
   * branch-scoped roles). Super-admin only. Mirrors the uniqueness rules the
   * users table enforces: branch-scoped staff are unique within their branch,
   * business-wide accounts within their business.
   */
  async createUser(input: {
    business_id: string;
    branch_id?: string | null;
    name?: string;
    username: string;
    password: string;
    role: string;
    phone?: string;
  }) {
    const username = String(input?.username || "").trim();
    const password = String(input?.password || "");
    const role = String(input?.role || "").trim() as AssignableRole;

    if (!username) throw new BadRequestException("Enter a username.");
    if (password.length < 8) {
      throw new BadRequestException(
        "Password needs at least 8 characters.",
      );
    }
    if (!ASSIGNABLE_ROLES.includes(role)) {
      throw new BadRequestException(
        `Pick one of these roles: ${ASSIGNABLE_ROLES.join(", ")}`,
      );
    }

    const [business] = await db
      .select({ id: businesses.id, name: businesses.name })
      .from(businesses)
      .where(eq(businesses.id, input.business_id))
      .limit(1);
    if (!business) throw new NotFoundException("We couldn't find that business.");

    const branchScoped = (BRANCH_SCOPED_ROLES as readonly string[]).includes(
      role,
    );
    let branchId: string | null = null;
    let branchName: string | null = null;

    if (branchScoped) {
      if (!input.branch_id) {
        throw new BadRequestException(
          `Pick a branch for the "${role}" role`,
        );
      }
      const [branch] = await db
        .select({ id: branches.id, name: branches.name, business_id: branches.business_id })
        .from(branches)
        .where(eq(branches.id, input.branch_id))
        .limit(1);
      if (!branch || branch.business_id !== business.id) {
        throw new NotFoundException("We couldn't find that branch in this business.");
      }
      branchId = branch.id;
      branchName = branch.name;
    }

    // Reject duplicate usernames within the same scope before hitting the DB
    // constraint, so the caller gets a clean message instead of a 500.
    const dupConditions = branchId
      ? and(eq(users.branch_id, branchId), eq(users.username, username))
      : and(eq(users.business_id, business.id), eq(users.username, username));
    const [dup] = await db
      .select({ id: users.id })
      .from(users)
      .where(dupConditions)
      .limit(1);
    if (dup) {
      throw new BadRequestException(
        `Username "${username}" is already taken in this ${branchId ? "branch" : "business"}`,
      );
    }
    // Business-wide accounts sign in with no branch or business context, so
    // their username must not clash with one in any other business either.
    if (!branchId) await this.assertSignInUsernameFree(username);

    const passwordHash = await hash(password, BCRYPT_ROUNDS);
    const [created] = await db
      .insert(users)
      .values({
        business_id: business.id,
        branch_id: branchId,
        name: String(input.name || username).trim(),
        username,
        password_hash: passwordHash,
        role,
        phone: input.phone ?? null,
        is_active: true,
      })
      .returning({
        id: users.id,
        name: users.name,
        username: users.username,
        role: users.role,
        is_active: users.is_active,
        branch_id: users.branch_id,
        business_id: users.business_id,
      });

    await this.recordAudit({
      action: "user.create",
      target_type: "user",
      target_id: created.id,
      target_label: created.username ?? created.name,
      business_id: business.id,
      metadata: { role, branch_id: branchId, branch_name: branchName },
    });

    return { ...created, branch_name: branchName };
  }

  /** Enable or disable a user account (suspend without deleting). */
  async setUserActive(userId: string, isActive: boolean) {
    const [user] = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        business_id: users.business_id,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) throw new NotFoundException("We couldn't find that person.");

    await db
      .update(users)
      .set({ is_active: isActive, updated_at: new Date() })
      .where(eq(users.id, userId));

    await this.recordAudit({
      action: isActive ? "user.activate" : "user.deactivate",
      target_type: "user",
      target_id: user.id,
      target_label: user.username ?? user.name,
      business_id: user.business_id,
    });
    return { id: user.id, is_active: isActive };
  }

  /** Hard-delete a user account. */
  async deleteUser(userId: string) {
    const [user] = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        role: users.role,
        business_id: users.business_id,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) throw new NotFoundException("We couldn't find that person.");
    if (user.role === "super_admin") {
      throw new BadRequestException("You can't delete the platform admin here.");
    }

    await db.delete(users).where(eq(users.id, userId));

    await this.recordAudit({
      action: "user.delete",
      target_type: "user",
      target_id: user.id,
      target_label: user.username ?? user.name,
      business_id: user.business_id,
    });
    return { id: user.id, deleted: true };
  }

  /** Recent super-admin audit entries, newest first. */
  async listAudit(limit = 200) {
    const rows = await db
      .select()
      .from(platformAuditLogs)
      .orderBy(desc(platformAuditLogs.created_at))
      .limit(Math.min(Math.max(limit, 1), 500));
    return { logs: rows };
  }

  /**
   * Every enrolled device across the platform with its business/branch and a
   * computed online flag (heartbeat within the last few minutes).
   */
  async listDevices() {
    const rows = await db
      .select({
        id: branchDevices.id,
        name: branchDevices.name,
        status: branchDevices.status,
        last_seen_at: branchDevices.last_seen_at,
        app_version: branchDevices.app_version,
        created_at: branchDevices.created_at,
        business_id: branchDevices.business_id,
        business_name: businesses.name,
        branch_id: branchDevices.branch_id,
        branch_name: branches.name,
      })
      .from(branchDevices)
      .leftJoin(businesses, eq(branchDevices.business_id, businesses.id))
      .leftJoin(branches, eq(branchDevices.branch_id, branches.id))
      // "pending" = a sign-in QR code nobody scanned yet, not a device.
      .where(ne(branchDevices.status, "pending"))
      .orderBy(desc(branchDevices.last_seen_at));

    const now = Date.now();
    const devices = rows.map((d) => ({
      ...d,
      online:
        d.last_seen_at != null &&
        now - new Date(d.last_seen_at).getTime() < DEVICE_ONLINE_WINDOW_MS,
    }));

    return {
      devices,
      online_count: devices.filter((d) => d.online).length,
      total: devices.length,
    };
  }
}
