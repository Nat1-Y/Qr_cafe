import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { organizations } from "../../db/tables/organizations.table";
import { orders } from "../../db/tables/orders.table";
import { order_items } from "../../db/tables/order-items.table";
import { org_credit_payments } from "../../db/tables/org-credit-payments.table";
import { org_credit_transactions } from "../../db/tables/org-credit-transactions.table";
import { menuItems } from "../../db/tables/menu-items.table";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import { getTenant, requireBranchId, tenantInsert } from "../../common/tenant/tenant-context";
import { emitCreated, emitUpdated } from "../sync/sync-emit.util";

@Injectable()
export class OrganizationService {
  private payload(row: typeof organizations.$inferSelect) {
    return {
      id: row.id,
      name: row.name,
      contact_name: row.contact_name,
      phone: row.phone,
      email: row.email,
      address: row.address,
      notes: row.notes,
      is_active: row.is_active,
      credit_balance: row.credit_balance,
      meta: row.meta,
      version: row.version,
      created_at: row.created_at,
      updated_at: row.updated_at,
      deleted_at: row.deleted_at,
    };
  }

  async findAll(includeInactive = false) {
    const branchCondition = eq(organizations.branch_id, requireBranchId());
    const base = db.select().from(organizations);
    const rows = includeInactive
      ? await base.where(branchCondition).orderBy(asc(organizations.name))
      : await base
          .where(and(branchCondition, eq(organizations.is_active, true)))
          .orderBy(asc(organizations.name));
    return rows;
  }

  async findById(id: string) {
    const [row] = await db
      .select()
      .from(organizations)
      .where(and(eq(organizations.id, id), eq(organizations.branch_id, requireBranchId())))
      .limit(1);
    if (!row) throw new NotFoundException("Company account not found.");
    return row;
  }

  async create(input: any) {
    const name = String(input?.name || "").trim();
    if (!name) throw new BadRequestException("Enter the company name.");

    return db.transaction(async (tx) => {
      const [created] = await tx
        .insert(organizations)
        .values({
          ...tenantInsert(),
          name,
          contact_name: input?.contact_name?.trim() || null,
          phone: input?.phone?.trim() || null,
          email: input?.email?.trim() || null,
          address: input?.address?.trim() || null,
          notes: input?.notes?.trim() || null,
          is_active: input?.is_active !== false,
          meta: {},
        })
        .returning();

      await emitCreated(
        tx as any,
        "organization",
        "ORGANIZATION_CREATED",
        this.payload(created),
      );

      return created;
    });
  }

  async update(id: string, input: any) {
    const current = await this.findById(id);
    const updates: Record<string, any> = {
      updated_at: new Date(),
      version: (current.version ?? 1) + 1,
    };

    if (input?.name !== undefined) {
      const name = String(input.name).trim();
      if (!name) throw new BadRequestException("Enter the company name.");
      updates.name = name;
    }
    if (input?.contact_name !== undefined)
      updates.contact_name = input.contact_name?.trim() || null;
    if (input?.phone !== undefined)
      updates.phone = input.phone?.trim() || null;
    if (input?.email !== undefined)
      updates.email = input.email?.trim() || null;
    if (input?.address !== undefined)
      updates.address = input.address?.trim() || null;
    if (input?.notes !== undefined)
      updates.notes = input.notes?.trim() || null;
    if (input?.is_active !== undefined)
      updates.is_active = input.is_active !== false;

    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(organizations)
        .set(updates)
        .where(and(eq(organizations.id, id), eq(organizations.branch_id, requireBranchId())))
        .returning();
      if (!updated) throw new NotFoundException("Company account not found.");

      await emitUpdated(
        tx as any,
        "organization",
        "ORGANIZATION_UPDATED",
        this.payload(updated),
      );

      return updated;
    });
  }

  /** Soft-delete: keeps historical orders linked to the organization. */
  async deactivate(id: string) {
    const current = await this.findById(id);

    const [updated] = await db
      .update(organizations)
      .set({
        is_active: false,
        deleted_at: new Date(),
        updated_at: new Date(),
        version: (current.version ?? 1) + 1,
      })
      .where(and(eq(organizations.id, id), eq(organizations.branch_id, requireBranchId())))
      .returning();

    if (updated) {
      await emitUpdated(
        db as any,
        "organization",
        "ORGANIZATION_DEACTIVATED",
        this.payload(updated),
      );
    }

    return updated;
  }

  async getOrders(id: string) {
    await this.findById(id);
    const rows = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.organization_id, id),
          eq(orders.branch_id, requireBranchId()),
        ),
      )
      .orderBy(desc(orders.created_at));

    const withItems = await Promise.all(
      rows.map(async (order) => {
        const items = await db
          .select()
          .from(order_items)
          .where(eq(order_items.order_id, order.id));
        return { ...order, items };
      }),
    );

    return withItems;
  }

  // ─── Credit System ─────────────────────────────────────────────────────────

  /** Add a credit payment (top-up) and increment the org's balance. */
  async addPayment(orgId: string, input: any) {
    await this.findById(orgId);

    const amount = Number(input?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException("Enter an amount more than 0.");
    }

    return db.transaction(async (tx) => {
      const [payment] = await tx
        .insert(org_credit_payments)
        .values({
          ...tenantInsert(),
          organization_id: orgId,
          amount: String(amount),
          payment_date: input?.payment_date ? new Date(input.payment_date) : new Date(),
          notes: input?.notes?.trim() || null,
        })
        .returning();

      // Increment the credit balance
      await tx
        .update(organizations)
        .set({
          credit_balance: sql`${organizations.credit_balance} + ${String(amount)}`,
          updated_at: new Date(),
        })
        .where(eq(organizations.id, orgId));

      // Automatically link unlinked transactions to this payment until payment is exhausted
      const unlinkedTxns = await tx
        .select()
        .from(org_credit_transactions)
        .where(
          and(
            eq(org_credit_transactions.organization_id, orgId),
            isNull(org_credit_transactions.payment_id)
          )
        )
        .orderBy(asc(org_credit_transactions.transaction_date));

      let remainingAmount = amount;
      for (const txn of unlinkedTxns) {
        if (remainingAmount <= 0) break;
        
        const txnAmount = Number(txn.total_amount);
        if (txnAmount <= remainingAmount) {
          // Link this transaction to the payment
          await tx
            .update(org_credit_transactions)
            .set({ payment_id: payment.id })
            .where(eq(org_credit_transactions.id, txn.id));
          
          remainingAmount -= txnAmount;
        }
      }

      return payment;
    });
  }

  /** List all credit payments for an organization. */
  async getPayments(orgId: string) {
    await this.findById(orgId);
    return db
      .select()
      .from(org_credit_payments)
      .where(eq(org_credit_payments.organization_id, orgId))
      .orderBy(desc(org_credit_payments.payment_date));
  }

  /**
   * Add a transaction (service deduction) and decrement the org's balance.
   * Does NOT block on insufficient credit — admins can go negative.
   * Automatically attaches to a payment with positive balance if no payment_id is provided.
   */
  async addTransaction(orgId: string, input: any) {
    await this.findById(orgId);

    const services: Array<{ description: string; cost: number }> =
      Array.isArray(input?.services) ? input.services : [];

    if (services.length === 0) {
      throw new BadRequestException("Add at least one thing they used.");
    }

    const total = services.reduce((sum, s) => sum + Number(s.cost || 0), 0);
    if (!Number.isFinite(total) || total < 0) {
      throw new BadRequestException("Check the service prices and try again.");
    }

    return db.transaction(async (tx) => {
      // If no payment_id provided, automatically find a payment with positive balance
      let paymentId = input?.payment_id ? String(input.payment_id) : null;
      
      if (!paymentId) {
        // Find payments with positive remaining balance (oldest first)
        const allPayments = await tx
          .select()
          .from(org_credit_payments)
          .where(eq(org_credit_payments.organization_id, orgId))
          .orderBy(asc(org_credit_payments.payment_date));
        
        // Get all transactions to calculate remaining balance for each payment
        const allTransactions = await tx
          .select()
          .from(org_credit_transactions)
          .where(eq(org_credit_transactions.organization_id, orgId));
        
        // Calculate remaining balance for each payment (oldest first)
        for (const payment of allPayments) {
          const linkedTxns = allTransactions.filter(t => t.payment_id === payment.id);
          const deducted = linkedTxns.reduce((sum: number, t: any) => sum + Number(t.total_amount), 0);
          const remaining = Number(payment.amount) - deducted;
          
          if (remaining > 0) {
            paymentId = payment.id;
            break;
          }
        }
      }

      const [transaction] = await tx
        .insert(org_credit_transactions)
        .values({
          ...tenantInsert(),
          organization_id: orgId,
          payment_id: paymentId,
          transaction_date: input?.transaction_date
            ? new Date(input.transaction_date)
            : new Date(),
          notes: input?.notes?.trim() || null,
          services: services,
          total_amount: String(total),
        })
        .returning();

      // Decrement the credit balance
      await tx
        .update(organizations)
        .set({
          credit_balance: sql`${organizations.credit_balance} - ${String(total)}`,
          updated_at: new Date(),
        })
        .where(eq(organizations.id, orgId));

      return transaction;
    });
  }

  /** List all credit transactions for an organization with pagination. */
  async getTransactions(orgId: string, page: number = 1, limit: number = 20) {
    await this.findById(orgId);
    
    // Get total count
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)` })
      .from(org_credit_transactions)
      .where(eq(org_credit_transactions.organization_id, orgId));
    
    // Get paginated transactions
    const offset = (page - 1) * limit;
    const transactions = await db
      .select()
      .from(org_credit_transactions)
      .where(eq(org_credit_transactions.organization_id, orgId))
      .orderBy(desc(org_credit_transactions.transaction_date))
      .limit(limit)
      .offset(offset);
    
    return {
      transactions,
      count: Number(count),
      page,
      limit,
      totalPages: Math.ceil(Number(count) / limit),
    };
  }

  /** Return org with credit balance + summary data. */
  async getCreditSummary(orgId: string) {
    const org = await this.findById(orgId);
    const payments = await this.getPayments(orgId);
    const transactionsResult = await this.getTransactions(orgId, 1, 1000);
    const transactions = transactionsResult.transactions;

    const totalPaid = payments.reduce((s: number, p: any) => s + Number(p.amount), 0);
    const totalDeducted = transactions.reduce(
      (s: number, t: any) => s + Number(t.total_amount),
      0,
    );

    return {
      organization: org,
      credit_balance: Number(org.credit_balance ?? 0),
      total_paid: totalPaid,
      total_deducted: totalDeducted,
      payments,
      transactions,
    };
  }

  // ─── Debts ─────────────────────────────────────────────────────────────────
  //
  // A company owes money when its open orders (not paid, not cancelled) are
  // more than what is left on its account:
  //   owes = open orders − credit_balance   (never below 0)
  // Open orders are not taken off the balance until they are marked paid, so
  // both sides are needed to get the real number.

  /** Every company with what it owes, plus totals for the Debts page. */
  async getDebts(sinceIso?: string) {
    const branchId = requireBranchId();
    const since = sinceIso && !Number.isNaN(Date.parse(sinceIso))
      ? new Date(sinceIso).toISOString()
      : null;

    const orgRows = await db
      .select()
      .from(organizations)
      .where(eq(organizations.branch_id, branchId))
      .orderBy(asc(organizations.name));

    // Raw timestamps are read as epoch numbers: on a UTC+3 PC the pg driver
    // shifts plain `timestamp` columns read through sql``.
    const openRows = await db
      .select({
        org_id: orders.organization_id,
        open_total: sql<number>`coalesce(sum(coalesce(${orders.total_amount}, 0)), 0)::float8`,
        open_count: sql<number>`count(*)::int`,
        oldest_ms: sql<number | null>`(extract(epoch from min(${orders.created_at})) * 1000)::float8`,
      })
      .from(orders)
      .where(
        and(
          eq(orders.branch_id, branchId),
          isNotNull(orders.organization_id),
          OPEN_ORG_ORDER,
        ),
      )
      .groupBy(orders.organization_id);

    const payRows = await db
      .select({
        org_id: org_credit_payments.organization_id,
        last_ms: sql<number | null>`(extract(epoch from max(${org_credit_payments.payment_date})) * 1000)::float8`,
        since_total: since
          ? sql<number>`coalesce(sum(case when ${org_credit_payments.payment_date} >= ${since}::timestamptz at time zone 'UTC' then ${org_credit_payments.amount} else 0 end), 0)::float8`
          : sql<number>`0::float8`,
      })
      .from(org_credit_payments)
      .where(eq(org_credit_payments.branch_id, branchId))
      .groupBy(org_credit_payments.organization_id);

    const openBy = new Map(openRows.map((r) => [String(r.org_id), r]));
    const payBy = new Map(payRows.map((r) => [String(r.org_id), r]));

    const companies = orgRows
      .map((org) => {
        const open = openBy.get(org.id);
        const pay = payBy.get(org.id);
        const balance = Number(org.credit_balance ?? 0);
        const openTotal = Number(open?.open_total ?? 0);
        const net = round2(balance - openTotal);
        return {
          id: org.id,
          name: org.name,
          contact_name: org.contact_name,
          phone: org.phone,
          is_active: org.is_active,
          credit_balance: balance,
          open_orders: Number(open?.open_count ?? 0),
          open_total: openTotal,
          owes: net < 0 ? -net : 0,
          credit_left: net > 0 ? net : 0,
          oldest_open_at: open?.oldest_ms ? new Date(Number(open.oldest_ms)).toISOString() : null,
          last_payment_at: pay?.last_ms ? new Date(Number(pay.last_ms)).toISOString() : null,
          paid_since: Number(pay?.since_total ?? 0),
        };
      })
      // Turned-off companies only show while they still owe money.
      .filter((c) => c.is_active || c.owes > 0)
      .sort((a, b) => b.owes - a.owes || a.name.localeCompare(b.name));

    const owing = companies.filter((c) => c.owes > 0);
    return {
      companies,
      totals: {
        owed: round2(owing.reduce((s, c) => s + c.owes, 0)),
        companies_owing: owing.length,
        open_orders: owing.reduce((s, c) => s + c.open_orders, 0),
        paid_since: round2(companies.reduce((s, c) => s + c.paid_since, 0)),
      },
    };
  }

  /**
   * Take money from a company for what it owes. The money goes on its
   * account, then its open orders are marked paid, oldest first, while the
   * account covers them. With amount 0 it only uses credit already there.
   * Owner only, like marking one company order paid.
   */
  async takeDebtPayment(orgId: string, input: any) {
    if (!isAllAccessRole(getTenant()?.role)) {
      throw new ForbiddenException("Only the owner can take debt payments.");
    }
    const branchId = requireBranchId();
    const amount = round2(Number(input?.amount ?? 0));
    if (!Number.isFinite(amount) || amount < 0) {
      throw new BadRequestException("Enter an amount of 0 or more.");
    }
    const notes = typeof input?.notes === "string" ? input.notes.trim() || null : null;

    return db.transaction(async (tx) => {
      const [org] = await tx
        .select()
        .from(organizations)
        .where(and(eq(organizations.id, orgId), eq(organizations.branch_id, branchId)))
        .for("update");
      if (!org) throw new NotFoundException("Company account not found.");

      let payment: typeof org_credit_payments.$inferSelect | null = null;
      if (amount > 0) {
        [payment] = await tx
          .insert(org_credit_payments)
          .values({
            ...tenantInsert(),
            organization_id: orgId,
            amount: String(amount),
            payment_date: new Date(),
            notes,
          })
          .returning();
      }

      const openOrders = await tx
        .select({ id: orders.id, total_amount: orders.total_amount })
        .from(orders)
        .where(
          and(
            eq(orders.organization_id, orgId),
            eq(orders.branch_id, branchId),
            OPEN_ORG_ORDER,
          ),
        )
        .orderBy(asc(orders.created_at))
        .for("update");

      const itemRows = openOrders.length
        ? await tx
            .select({
              order_id: order_items.order_id,
              name: menuItems.name,
              quantity: order_items.quantity,
              unit_price: order_items.unit_price,
              subtotal: order_items.subtotal,
            })
            .from(order_items)
            .leftJoin(menuItems, eq(order_items.menu_item_id, menuItems.id))
            .where(inArray(order_items.order_id, openOrders.map((o) => o.id)))
            .orderBy(asc(order_items.id))
        : [];

      let balance = round2(Number(org.credit_balance ?? 0) + amount);
      let charged = 0;
      const paidOrderIds: string[] = [];

      for (const order of openOrders) {
        const total = Number(order.total_amount) || 0;
        // Oldest first: stop at the first order the money can't cover, so a
        // newer order is never paid before an older one.
        if (total > balance + 0.001) break;

        const services = itemRows
          .filter((i) => i.order_id === order.id)
          .map((i) => ({
            description: String(i.name || "Item"),
            cost: Number(i.subtotal) || Number(i.unit_price || 0) * Number(i.quantity || 1),
          }));

        // order_id is unique: if this order was already charged (a confirm at
        // the same moment), skip it instead of charging twice.
        const [txn] = await tx
          .insert(org_credit_transactions)
          .values({
            ...tenantInsert(),
            organization_id: orgId,
            payment_id: payment?.id ?? null,
            order_id: order.id,
            notes: "Paid from the Debts page",
            services: services.length > 0 ? services : [{ description: "Order", cost: total }],
            total_amount: String(total),
          })
          .onConflictDoNothing({ target: org_credit_transactions.order_id })
          .returning({ id: org_credit_transactions.id });
        if (!txn) continue;

        await tx
          .update(orders)
          .set({ payment_status: "paid", updated_at: new Date() })
          .where(eq(orders.id, order.id));

        balance = round2(balance - total);
        charged = round2(charged + total);
        paidOrderIds.push(order.id);
      }

      if (amount === 0 && paidOrderIds.length === 0) {
        throw new BadRequestException(
          "Their credit is not enough for the oldest open order. Enter the money they paid.",
        );
      }

      await tx
        .update(organizations)
        .set({
          credit_balance: sql`${organizations.credit_balance} + ${String(round2(amount - charged))}`,
          updated_at: new Date(),
        })
        .where(eq(organizations.id, orgId));

      const openLeft = openOrders
        .filter((o) => !paidOrderIds.includes(o.id))
        .reduce((s, o) => s + (Number(o.total_amount) || 0), 0);
      const net = round2(balance - openLeft);

      return {
        payment,
        paid_orders: paidOrderIds.length,
        paid_orders_total: charged,
        credit_balance: balance,
        owes: net < 0 ? -net : 0,
        credit_left: net > 0 ? net : 0,
      };
    });
  }
}

/** A company order that still needs paying: not paid and not cancelled. */
const OPEN_ORG_ORDER = sql`(${orders.status} not in ('cancelled', 'paid') and coalesce(${orders.payment_status}, '') <> 'paid')`;

const round2 = (n: number) => Math.round(n * 100) / 100;
