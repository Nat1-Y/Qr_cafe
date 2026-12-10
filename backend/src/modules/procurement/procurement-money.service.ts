import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  expenses,
  goodsReceiptItems,
  goodsReceipts,
  purchaseEvents,
  purchaseInvoices,
  purchaseOrderItems,
  purchaseOrders,
  purchaseRequests,
  purchaseReturnItems,
  purchaseReturns,
  supplierPayments,
  suppliers,
} from "../../db/tables";
import { getTenant, requireBranchId, tenantInsert } from "../../common/tenant/tenant-context";
import {
  cleanDay,
  cleanMoney,
  cleanNote,
  cleanText,
  dayRange,
  isUuid,
  logEvent,
  moveStock,
  namesOf,
  need,
  nextNumber,
  pickLocation,
  todayHere,
  whoAmI,
  type Tx,
} from "./procurement-common";
import {
  addDays,
  afterDecision,
  canEditReturn,
  canInvoice,
  cleanDecision,
  daysBetween,
  docCode,
  grossPrice,
  num,
  openBills,
  round2,
  round3,
  splitTotal,
  toBaseUnits,
  type DocType,
} from "./procurement-math";
import { ProcurementService } from "./procurement.service";

// Buying, part 2: suppliers, their bills, paying them, returns, history and
// reports. What we owe a supplier = bills − payments − approved returns.

export const PAY_METHODS = ["cash", "bank", "telebirr", "cheque", "other"] as const;

type Balance = { billed: number; paid: number; returned: number; owes: number };

@Injectable()
export class ProcurementMoneyService {
  constructor(private readonly flow: ProcurementService) {}

  private seeMoney() {
    const me = whoAmI();
    if (!me.abilities.seeAll) throw new ForbiddenException("You can't see suppliers. Ask your manager.");
    return me;
  }

  // ── balances ──────────────────────────────────────────────────────────

  private async balances(supplierIds?: string[]): Promise<Map<string, Balance>> {
    const branchId = requireBranchId();
    const only = (col: any) => (supplierIds?.length ? [inArray(col, supplierIds)] : []);
    const billed = await db
      .select({ id: purchaseInvoices.supplier_id, v: sql<number>`coalesce(sum(${purchaseInvoices.total}),0)::float8` })
      .from(purchaseInvoices)
      .where(and(eq(purchaseInvoices.branch_id, branchId), eq(purchaseInvoices.is_void, false), ...only(purchaseInvoices.supplier_id)))
      .groupBy(purchaseInvoices.supplier_id);
    const paid = await db
      .select({ id: supplierPayments.supplier_id, v: sql<number>`coalesce(sum(${supplierPayments.amount}),0)::float8` })
      .from(supplierPayments)
      .where(and(eq(supplierPayments.branch_id, branchId), ...only(supplierPayments.supplier_id)))
      .groupBy(supplierPayments.supplier_id);
    const returned = await db
      .select({ id: purchaseReturns.supplier_id, v: sql<number>`coalesce(sum(${purchaseReturns.total}),0)::float8` })
      .from(purchaseReturns)
      .where(and(eq(purchaseReturns.branch_id, branchId), eq(purchaseReturns.status, "approved"), ...only(purchaseReturns.supplier_id)))
      .groupBy(purchaseReturns.supplier_id);
    const out = new Map<string, Balance>();
    const get = (id: string) => out.get(id) ?? (out.set(id, { billed: 0, paid: 0, returned: 0, owes: 0 }), out.get(id)!);
    for (const r of billed) get(r.id).billed = round2(Number(r.v));
    for (const r of paid) get(r.id).paid = round2(Number(r.v));
    for (const r of returned) get(r.id).returned = round2(Number(r.v));
    for (const b of out.values()) b.owes = round2(b.billed - b.paid - b.returned);
    return out;
  }

  private async billsOf(supplierId: string) {
    return db
      .select()
      .from(purchaseInvoices)
      .where(and(eq(purchaseInvoices.supplier_id, supplierId), eq(purchaseInvoices.branch_id, requireBranchId()), eq(purchaseInvoices.is_void, false)))
      .orderBy(asc(purchaseInvoices.invoice_date), asc(purchaseInvoices.created_at));
  }

  // ── suppliers ─────────────────────────────────────────────────────────

  private supplierFields(body: any, partial: boolean) {
    const out: Partial<typeof suppliers.$inferInsert> = {};
    const set = <K extends keyof typeof out>(k: K, v: (typeof out)[K]) => {
      if (!partial || body?.[k as string] !== undefined) out[k] = v;
    };
    if (!partial || body?.name !== undefined) {
      const name = cleanText(body?.name, 160);
      if (!name) throw new BadRequestException("Write the supplier's name.");
      out.name = name;
    }
    set("contact_person", cleanText(body?.contact_person, 120));
    set("phone", cleanText(body?.phone, 40));
    set("email", cleanText(body?.email, 160));
    set("address", cleanText(body?.address, 240));
    set("tin", cleanText(body?.tin, 40));
    set("bank_account", cleanText(body?.bank_account, 120));
    set("what_they_sell", cleanText(body?.what_they_sell, 240));
    set("note", cleanNote(body?.note, 1000));
    if (!partial || body?.credit_days !== undefined) {
      const d = Math.round(Number(body?.credit_days ?? 0));
      if (!Number.isFinite(d) || d < 0 || d > 365) throw new BadRequestException("Days to pay must be between 0 and 365.");
      out.credit_days = d;
    }
    return out;
  }

  async listSuppliers() {
    this.seeMoney();
    const today = await todayHere();
    const rows = await db
      .select()
      .from(suppliers)
      .where(eq(suppliers.branch_id, requireBranchId()))
      .orderBy(desc(suppliers.is_active), asc(suppliers.name));
    const bal = await this.balances();
    const orders = await this.flow.supplierOrderCounts();
    const out = [];
    for (const s of rows) {
      const b = bal.get(s.id) ?? { billed: 0, paid: 0, returned: 0, owes: 0 };
      let late = 0;
      let nextDue: string | null = null;
      if (b.billed > 0 && b.owes > 0) {
        const open = openBills(
          (await this.billsOf(s.id)).map((i) => ({ id: i.id, total: num(i.total), invoice_date: i.invoice_date, due_date: i.due_date })),
          b.paid + b.returned,
        ).filter((x) => x.open > 0);
        for (const x of open) {
          const due = x.due_date ?? x.invoice_date;
          if (due < today) late = round2(late + x.open);
          else if (!nextDue || due < nextDue) nextDue = due;
        }
      }
      out.push({ ...this.supplierOut(s), ...b, late, next_due: nextDue, orders: orders.get(s.id) ?? 0 });
    }
    return out;
  }

  private supplierOut(s: typeof suppliers.$inferSelect) {
    return {
      id: s.id,
      name: s.name,
      contact_person: s.contact_person,
      phone: s.phone,
      email: s.email,
      address: s.address,
      tin: s.tin,
      bank_account: s.bank_account,
      credit_days: s.credit_days,
      what_they_sell: s.what_they_sell,
      note: s.note,
      is_active: s.is_active,
      created_at: s.created_at,
    };
  }

  private async findSupplier(id: string) {
    if (!isUuid(id)) throw new NotFoundException("We couldn't find this supplier.");
    const [s] = await db
      .select()
      .from(suppliers)
      .where(and(eq(suppliers.id, id), eq(suppliers.branch_id, requireBranchId())))
      .limit(1);
    if (!s) throw new NotFoundException("We couldn't find this supplier.");
    return s;
  }

  async createSupplier(body: any) {
    const me = need("buy");
    const fields = this.supplierFields(body, false);
    const [dup] = await db
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(and(eq(suppliers.branch_id, requireBranchId()), sql`lower(${suppliers.name}) = lower(${fields.name!})`))
      .limit(1);
    if (dup) throw new ConflictException("A supplier with this name is already on the list.");
    const [s] = await db
      .insert(suppliers)
      .values({ ...tenantInsert(), ...(fields as any), created_by: me.userId })
      .returning();
    await logEvent(db, "supplier", s.id, "created");
    return this.supplierOut(s);
  }

  async updateSupplier(id: string, body: any) {
    need("buy");
    await this.findSupplier(id);
    const fields = this.supplierFields(body, true);
    if (body?.is_active !== undefined) fields.is_active = body.is_active !== false;
    const [s] = await db
      .update(suppliers)
      .set({ ...fields, updated_at: new Date() })
      .where(eq(suppliers.id, id))
      .returning();
    await logEvent(db, "supplier", id, body?.is_active === false ? "turned_off" : body?.is_active === true ? "turned_on" : "edited");
    return this.supplierOut(s);
  }

  /** One supplier: details, what we owe, every bill / payment / return in order. */
  async getSupplier(id: string) {
    this.seeMoney();
    const s = await this.findSupplier(id);
    const today = await todayHere();
    const b = (await this.balances([id])).get(id) ?? { billed: 0, paid: 0, returned: 0, owes: 0 };
    const bills = await this.billsOf(id);
    const open = openBills(
      bills.map((i) => ({ id: i.id, total: num(i.total), invoice_date: i.invoice_date, due_date: i.due_date })),
      b.paid + b.returned,
    );
    const openBy = new Map(open.map((o) => [o.id, o]));
    const payments = await db
      .select()
      .from(supplierPayments)
      .where(and(eq(supplierPayments.supplier_id, id), eq(supplierPayments.branch_id, requireBranchId())))
      .orderBy(asc(supplierPayments.paid_at));
    const returns = await db
      .select()
      .from(purchaseReturns)
      .where(and(eq(purchaseReturns.supplier_id, id), eq(purchaseReturns.status, "approved")))
      .orderBy(asc(purchaseReturns.decided_at));
    const orderIds = [...new Set([...bills.map((i) => i.order_id), ...returns.map((r) => r.order_id)].filter((x): x is string => !!x))];
    const orderNo = new Map(
      (orderIds.length
        ? await db.select({ id: purchaseOrders.id, number: purchaseOrders.number }).from(purchaseOrders).where(inArray(purchaseOrders.id, orderIds))
        : []
      ).map((o) => [o.id, o.number]),
    );
    const names = await namesOf(payments.map((p) => p.created_by));

    type Line = { kind: "bill" | "payment" | "return"; id: string; code: string; day: string; at: number; amount: number; text: string; order_id: string | null };
    const lines: Line[] = [
      ...bills.map((i) => ({
        kind: "bill" as const,
        id: i.id,
        code: docCode("invoice", i.number),
        day: i.invoice_date,
        at: Date.parse(i.invoice_date + "T12:00:00Z"),
        amount: num(i.total),
        text: [i.supplier_invoice_no ? `Their bill no. ${i.supplier_invoice_no}` : null, i.order_id && orderNo.has(i.order_id) ? `for ${docCode("order", orderNo.get(i.order_id)!)}` : null]
          .filter(Boolean)
          .join(" "),
        order_id: i.order_id,
      })),
      ...payments.map((p) => ({
        kind: "payment" as const,
        id: p.id,
        code: docCode("payment", p.number),
        day: p.paid_at.toISOString().slice(0, 10),
        at: p.paid_at.getTime(),
        amount: num(p.amount),
        text: [p.method, p.reference, p.created_by ? `by ${names.get(p.created_by) ?? ""}` : null].filter(Boolean).join(" · "),
        order_id: null,
      })),
      ...returns.map((r) => ({
        kind: "return" as const,
        id: r.id,
        code: docCode("return", r.number),
        day: (r.decided_at ?? r.created_at).toISOString().slice(0, 10),
        at: (r.decided_at ?? r.created_at).getTime(),
        amount: num(r.total),
        text: [r.reason, orderNo.has(r.order_id) ? `from ${docCode("order", orderNo.get(r.order_id)!)}` : null].filter(Boolean).join(" · "),
        order_id: r.order_id,
      })),
    ].sort((a, c) => a.at - c.at);

    let running = 0;
    const statement = lines.map((l) => {
      running = round2(running + (l.kind === "bill" ? l.amount : -l.amount));
      return { ...l, owes_after: running };
    });

    const orders = await this.flow.listOrders({ supplier_id: id });
    return {
      supplier: this.supplierOut(s),
      balance: b,
      bills: bills.map((i) => {
        const o = openBy.get(i.id);
        const due = i.due_date ?? i.invoice_date;
        return {
          id: i.id,
          code: docCode("invoice", i.number),
          supplier_invoice_no: i.supplier_invoice_no,
          invoice_date: i.invoice_date,
          due_date: i.due_date,
          total: num(i.total),
          paid: o?.paid ?? 0,
          open: o?.open ?? 0,
          late_days: o && o.open > 0 && due < today ? daysBetween(due, today) : 0,
          order_id: i.order_id,
        };
      }),
      statement: statement.reverse(),
      orders,
    };
  }

  // ── bills (supplier invoices) ─────────────────────────────────────────

  async listInvoices(q: { supplier_id?: string; open?: string }) {
    this.seeMoney();
    const today = await todayHere();
    const conds = [eq(purchaseInvoices.branch_id, requireBranchId())];
    if (isUuid(q.supplier_id)) conds.push(eq(purchaseInvoices.supplier_id, q.supplier_id));
    const rows = await db
      .select({ i: purchaseInvoices, supplier_name: suppliers.name, order_number: purchaseOrders.number })
      .from(purchaseInvoices)
      .leftJoin(suppliers, eq(purchaseInvoices.supplier_id, suppliers.id))
      .leftJoin(purchaseOrders, eq(purchaseInvoices.order_id, purchaseOrders.id))
      .where(and(...conds))
      .orderBy(desc(purchaseInvoices.invoice_date), desc(purchaseInvoices.created_at))
      .limit(500);
    const bal = await this.balances();
    // Paid / open per bill: oldest bills are paid first, per supplier.
    const bySupplier = new Map<string, typeof rows>();
    for (const r of rows) if (!r.i.is_void) bySupplier.set(r.i.supplier_id, [...(bySupplier.get(r.i.supplier_id) ?? []), r]);
    const state = new Map<string, { paid: number; open: number }>();
    for (const [sid, list] of bySupplier) {
      const b = bal.get(sid);
      const all = await this.billsOf(sid);
      for (const o of openBills(all.map((i) => ({ id: i.id, total: num(i.total), invoice_date: i.invoice_date, due_date: i.due_date })), (b?.paid ?? 0) + (b?.returned ?? 0))) {
        state.set(o.id, { paid: o.paid, open: o.open });
      }
      void list;
    }
    const names = await namesOf(rows.map((r) => r.i.created_by));
    const out = rows.map(({ i, supplier_name, order_number }) => {
      const st = state.get(i.id) ?? { paid: 0, open: 0 };
      const due = i.due_date ?? i.invoice_date;
      return {
        id: i.id,
        code: docCode("invoice", i.number),
        supplier_id: i.supplier_id,
        supplier_name,
        order_id: i.order_id,
        order_code: order_number ? docCode("order", order_number) : null,
        supplier_invoice_no: i.supplier_invoice_no,
        invoice_date: i.invoice_date,
        due_date: i.due_date,
        subtotal: num(i.subtotal),
        vat: num(i.vat),
        total: num(i.total),
        expected_total: i.expected_total == null ? null : num(i.expected_total),
        paid: i.is_void ? 0 : st.paid,
        open: i.is_void ? 0 : st.open,
        late_days: !i.is_void && st.open > 0 && due < today ? daysBetween(due, today) : 0,
        note: i.note,
        is_void: i.is_void,
        created_by_name: i.created_by ? names.get(i.created_by) ?? null : null,
      };
    });
    return q.open === "1" ? out.filter((x) => x.open > 0) : out;
  }

  /** What the goods that came in for an order are worth, and how much of it has a bill already. */
  private async orderValue(client: typeof db | Tx, orderId: string) {
    if (!isUuid(orderId)) throw new NotFoundException("We couldn't find this buy order.");
    const [o] = await client
      .select()
      .from(purchaseOrders)
      .where(and(eq(purchaseOrders.id, orderId), eq(purchaseOrders.branch_id, requireBranchId())))
      .limit(1);
    if (!o) throw new NotFoundException("We couldn't find this buy order.");
    const vat = { prices_include_vat: o.prices_include_vat, vat_percent: num(o.vat_percent) };
    const lines = await client.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.order_id, orderId));
    const received = round2(lines.reduce((s, l) => s + num(l.received_qty) * grossPrice(num(l.unit_price), vat), 0));
    const [b] = await client
      .select({ v: sql<number>`coalesce(sum(${purchaseInvoices.total}),0)::float8` })
      .from(purchaseInvoices)
      .where(and(eq(purchaseInvoices.order_id, orderId), eq(purchaseInvoices.is_void, false)));
    return { order: o, vat, received, billed: round2(Number(b?.v ?? 0)) };
  }

  async createInvoice(orderId: string, body: any) {
    need("buy");
    const today = await todayHere();
    const id = await db.transaction(async (tx) => {
      const v = await this.orderValue(tx, orderId);
      if (!canInvoice(v.order.status)) throw new ConflictException("Write the bill after the goods came in.");
      const total = cleanMoney(body?.total, false);
      const invoiceDate = cleanDay(body?.invoice_date, "bill date") ?? today;
      if (invoiceDate > addDays(today, 1)) throw new BadRequestException("The bill date can't be after today.");
      const [supplier] = await tx.select().from(suppliers).where(eq(suppliers.id, v.order.supplier_id)).limit(1);
      const expected = round2(Math.max(0, v.received - v.billed));
      const split = splitTotal(total, v.vat.vat_percent);
      const number = await nextNumber(tx, purchaseInvoices, "invoice");
      const dueDate = cleanDay(body?.due_date, "day to pay") ?? addDays(invoiceDate, supplier?.credit_days ?? 0);
      const [inv] = await tx
        .insert(purchaseInvoices)
        .values({
          ...tenantInsert(),
          number,
          supplier_id: v.order.supplier_id,
          order_id: orderId,
          supplier_invoice_no: cleanText(body?.supplier_invoice_no, 80),
          invoice_date: invoiceDate,
          due_date: dueDate,
          subtotal: String(split.subtotal),
          vat: String(split.vat),
          total: String(split.total),
          expected_total: String(expected),
          note: cleanNote(body?.note, 1000),
          created_by: getTenant()?.userId ?? null,
        })
        .returning();
      const diff = round2(total - expected);
      const check = Math.abs(diff) < 0.01 ? "Matches the goods that came in." : diff > 0 ? `${diff} ETB more than the goods that came in.` : `${-diff} ETB less than the goods that came in.`;
      await logEvent(tx, "order", orderId, "invoiced", `${docCode("invoice", number)}: ${total} ETB. ${check}`);
      await logEvent(tx, "invoice", inv.id, "created", check);
      return inv.id;
    });
    return { id, ...(await this.flow.getOrder(orderId)) };
  }

  async voidInvoice(id: string, body: any) {
    need("buy");
    const note = cleanNote(body?.note, 500);
    if (!note) throw new BadRequestException("Write why you are cancelling this bill.");
    await db.transaction(async (tx) => {
      const [i] = await tx
        .select()
        .from(purchaseInvoices)
        .where(and(eq(purchaseInvoices.id, id), eq(purchaseInvoices.branch_id, requireBranchId())))
        .for("update")
        .limit(1);
      if (!i) throw new NotFoundException("We couldn't find this bill.");
      if (i.is_void) throw new ConflictException("This bill is already cancelled.");
      await tx.update(purchaseInvoices).set({ is_void: true }).where(eq(purchaseInvoices.id, id));
      await logEvent(tx, "invoice", id, "cancelled", note);
      if (i.order_id) await logEvent(tx, "order", i.order_id, "bill_cancelled", `${docCode("invoice", i.number)}: ${note}`);
    });
    return { ok: true };
  }

  // ── paying suppliers ──────────────────────────────────────────────────

  async listPayments(q: { supplier_id?: string; from?: string; to?: string }) {
    this.seeMoney();
    const conds = [eq(supplierPayments.branch_id, requireBranchId())];
    if (isUuid(q.supplier_id)) conds.push(eq(supplierPayments.supplier_id, q.supplier_id));
    const from = cleanDay(q.from);
    const to = cleanDay(q.to);
    if (from || to) {
      const range = await dayRange(from ?? "2000-01-01", to ?? (await todayHere()));
      conds.push(gte(supplierPayments.paid_at, range.start), lt(supplierPayments.paid_at, range.end));
    }
    const rows = await db
      .select({ p: supplierPayments, supplier_name: suppliers.name })
      .from(supplierPayments)
      .leftJoin(suppliers, eq(supplierPayments.supplier_id, suppliers.id))
      .where(and(...conds))
      .orderBy(desc(supplierPayments.paid_at))
      .limit(500);
    const names = await namesOf(rows.map((r) => r.p.created_by));
    return rows.map(({ p, supplier_name }) => ({
      id: p.id,
      code: docCode("payment", p.number),
      supplier_id: p.supplier_id,
      supplier_name,
      amount: num(p.amount),
      method: p.method,
      reference: p.reference,
      paid_at: p.paid_at,
      note: p.note,
      in_expenses: !!p.expense_id,
      created_by_name: p.created_by ? names.get(p.created_by) ?? null : null,
    }));
  }

  async createPayment(body: any) {
    const me = need("pay");
    const amount = cleanMoney(body?.amount, false);
    const method = PAY_METHODS.includes(body?.method) ? (body.method as string) : "cash";
    const today = await todayHere();
    const day = cleanDay(body?.date, "payment day");
    if (day && day > addDays(today, 1)) throw new BadRequestException("The payment day can't be after today.");
    const paidAt = !day || day >= today ? new Date() : new Date(day + "T09:00:00Z");
    const addToExpenses = body?.add_to_expenses !== false;

    const id = await db.transaction(async (tx) => {
      const [s] = await tx
        .select()
        .from(suppliers)
        .where(and(eq(suppliers.id, isUuid(body?.supplier_id) ? body.supplier_id : "00000000-0000-0000-0000-000000000000"), eq(suppliers.branch_id, requireBranchId())))
        .for("update")
        .limit(1);
      if (!s) throw new BadRequestException("Choose a supplier.");
      const b = (await this.balances([s.id])).get(s.id) ?? { billed: 0, paid: 0, returned: 0, owes: 0 };
      if (b.owes <= 0) throw new BadRequestException("You owe this supplier nothing. Write their bill first.");
      if (amount > b.owes + 0.009) throw new BadRequestException(`That's more than you owe them. You owe ${b.owes} ETB.`);
      const number = await nextNumber(tx, supplierPayments, "payment");
      const code = docCode("payment", number);

      let expenseId: string | null = null;
      if (addToExpenses) {
        const whole = Math.floor(amount);
        const [e] = await tx
          .insert(expenses)
          .values({
            ...tenantInsert(),
            category: "supplies",
            description: `Paid ${s.name} (${code})`,
            amount: whole,
            amount_cents: Math.round((amount - whole) * 100),
            payment_method: method,
            expense_date: paidAt,
            recorded_by: me.userId,
            recorded_by_name: getTenant()?.username ?? null,
          })
          .returning({ id: expenses.id });
        expenseId = e.id;
      }
      const [p] = await tx
        .insert(supplierPayments)
        .values({
          ...tenantInsert(),
          number,
          supplier_id: s.id,
          invoice_id: isUuid(body?.invoice_id) ? body.invoice_id : null,
          amount: String(amount),
          method,
          reference: cleanText(body?.reference, 120),
          paid_at: paidAt,
          note: cleanNote(body?.note, 1000),
          expense_id: expenseId,
          created_by: me.userId,
        })
        .returning();
      await logEvent(tx, "payment", p.id, "paid", `${amount} ETB to ${s.name} by ${method}`);
      await logEvent(tx, "supplier", s.id, "paid", `${code}: ${amount} ETB`);
      return p.id;
    });
    const [p] = await this.listPayments({}).then((list) => list.filter((x) => x.id === id));
    return p;
  }

  // ── returns ───────────────────────────────────────────────────────────

  private async findReturn(client: typeof db | Tx, id: string, lock = false) {
    if (!isUuid(id)) throw new NotFoundException("We couldn't find this return.");
    let q = client
      .select()
      .from(purchaseReturns)
      .where(and(eq(purchaseReturns.id, id), eq(purchaseReturns.branch_id, requireBranchId())))
      .limit(1);
    if (lock) q = (q as any).for("update");
    const [r] = await q;
    if (!r) throw new NotFoundException("We couldn't find this return.");
    return r;
  }

  async listReturns(q: { status?: string }) {
    this.seeMoney();
    const conds = [eq(purchaseReturns.branch_id, requireBranchId())];
    if (q.status && q.status !== "all") conds.push(inArray(purchaseReturns.status, q.status.split(",")));
    const rows = await db
      .select({ r: purchaseReturns, supplier_name: suppliers.name, order_number: purchaseOrders.number })
      .from(purchaseReturns)
      .leftJoin(suppliers, eq(purchaseReturns.supplier_id, suppliers.id))
      .leftJoin(purchaseOrders, eq(purchaseReturns.order_id, purchaseOrders.id))
      .where(and(...conds))
      .orderBy(desc(purchaseReturns.updated_at))
      .limit(300);
    const names = await namesOf(rows.flatMap((r) => [r.r.created_by, r.r.decided_by]));
    return rows.map(({ r, supplier_name, order_number }) => ({
      ...this.returnOut(r, names),
      supplier_name,
      order_code: order_number ? docCode("order", order_number) : null,
    }));
  }

  private returnOut(r: typeof purchaseReturns.$inferSelect, names: Map<string, string>) {
    return {
      id: r.id,
      code: docCode("return", r.number),
      status: r.status,
      supplier_id: r.supplier_id,
      order_id: r.order_id,
      location_id: r.location_id,
      reason: r.reason,
      total: num(r.total),
      rounds: r.rounds,
      created_by: r.created_by,
      created_by_name: r.created_by ? names.get(r.created_by) ?? null : null,
      decided_by_name: r.decided_by ? names.get(r.decided_by) ?? null : null,
      decided_at: r.decided_at,
      decision_note: r.decision_note,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  }

  async getReturn(id: string) {
    this.seeMoney();
    const r = await this.findReturn(db, id);
    const lines = await db
      .select({ x: purchaseReturnItems, name: purchaseOrderItems.name, unit: purchaseOrderItems.unit })
      .from(purchaseReturnItems)
      .leftJoin(purchaseOrderItems, eq(purchaseReturnItems.order_item_id, purchaseOrderItems.id))
      .where(eq(purchaseReturnItems.return_id, id));
    const [s] = await db.select({ name: suppliers.name }).from(suppliers).where(eq(suppliers.id, r.supplier_id)).limit(1);
    const [o] = await db.select({ number: purchaseOrders.number }).from(purchaseOrders).where(eq(purchaseOrders.id, r.order_id)).limit(1);
    const names = await namesOf([r.created_by, r.decided_by]);
    return {
      return: { ...this.returnOut(r, names), supplier_name: s?.name ?? null, order_code: o ? docCode("order", o.number) : null },
      items: lines.map(({ x, name, unit }) => ({
        id: x.id,
        order_item_id: x.order_item_id,
        name: name ?? "",
        unit,
        quantity: num(x.quantity),
        unit_price: num(x.unit_price),
        line_total: round2(num(x.quantity) * num(x.unit_price)),
      })),
      events: await this.flow.eventsOf(id),
    };
  }

  /** Check and price the lines of a return against what came in. */
  private async returnLines(tx: Tx, orderId: string, raw: unknown, exceptReturnId?: string) {
    if (!Array.isArray(raw) || !raw.length) throw new BadRequestException("Choose what you are sending back.");
    const v = await this.orderValue(tx, orderId);
    const lines = await tx.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.order_id, orderId));
    const byId = new Map(lines.map((l) => [l.id, l]));
    // Amounts already on other returns that are still open.
    const pending = await tx
      .select({ order_item_id: purchaseReturnItems.order_item_id, q: sql<number>`sum(${purchaseReturnItems.quantity})::float8` })
      .from(purchaseReturnItems)
      .innerJoin(purchaseReturns, eq(purchaseReturnItems.return_id, purchaseReturns.id))
      .where(
        and(
          eq(purchaseReturns.order_id, orderId),
          inArray(purchaseReturns.status, ["waiting", "sent_back"]),
          ...(exceptReturnId ? [sql`${purchaseReturns.id} <> ${exceptReturnId}`] : []),
        ),
      )
      .groupBy(purchaseReturnItems.order_item_id);
    const pendingBy = new Map(pending.map((p) => [p.order_item_id, Number(p.q)]));
    const out: { line: (typeof lines)[number]; quantity: number; price: number }[] = [];
    for (const r of raw as any[]) {
      const line = byId.get(String(r?.order_item_id ?? ""));
      if (!line) throw new BadRequestException("One of the items is not on this buy order.");
      const qty = round3(Number(r?.quantity ?? 0));
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const can = round3(num(line.received_qty) - num(line.returned_qty) - (pendingBy.get(line.id) ?? 0));
      if (qty > can + 0.0005) throw new BadRequestException(`${line.name}: you can send back up to ${Math.max(0, can)} ${line.unit ?? ""}.`.trim());
      out.push({ line, quantity: qty, price: round2(grossPrice(num(line.unit_price), v.vat)) });
    }
    if (!out.length) throw new BadRequestException("Enter how much you are sending back.");
    return { order: v.order, lines: out, total: round2(out.reduce((s, l) => s + l.quantity * l.price, 0)) };
  }

  private async writeReturnLines(tx: Tx, returnId: string, lines: { line: { id: string }; quantity: number; price: number }[]) {
    await tx.delete(purchaseReturnItems).where(eq(purchaseReturnItems.return_id, returnId));
    await tx.insert(purchaseReturnItems).values(
      lines.map((l) => ({ return_id: returnId, order_item_id: l.line.id, quantity: String(l.quantity), unit_price: String(l.price) })),
    );
  }

  async createReturn(orderId: string, body: any) {
    const me = need("receive");
    const reason = cleanNote(body?.reason, 1000);
    if (!reason) throw new BadRequestException("Write why you are sending it back.");
    const id = await db.transaction(async (tx) => {
      const { order, lines, total } = await this.returnLines(tx, orderId, body?.lines);
      const location = await pickLocation(tx, body?.location_id ? String(body.location_id) : order.location_id);
      const number = await nextNumber(tx, purchaseReturns, "return");
      const [r] = await tx
        .insert(purchaseReturns)
        .values({
          ...tenantInsert(),
          number,
          supplier_id: order.supplier_id,
          order_id: orderId,
          location_id: location.id,
          status: "waiting",
          reason,
          total: String(total),
          created_by: me.userId,
        })
        .returning();
      await this.writeReturnLines(tx, r.id, lines);
      await logEvent(tx, "return", r.id, "sent", reason);
      await logEvent(tx, "order", orderId, "return_started", `${docCode("return", number)}: ${total} ETB. ${reason}`);
      // Someone who can approve doesn't need to ask anyone.
      if (me.abilities.approve) await this.approveReturnTx(tx, r, "Approved when sent.");
      return r.id;
    });
    return this.getReturn(id);
  }

  async updateReturn(id: string, body: any) {
    const me = need("receive");
    await db.transaction(async (tx) => {
      const r = await this.findReturn(tx, id, true);
      if (!canEditReturn(r.status)) throw new ConflictException("This return can't be changed now.");
      if (r.created_by !== me.userId && !me.abilities.approve) throw new ForbiddenException("Only the person who started this return can change it.");
      const reason = body?.reason !== undefined ? cleanNote(body.reason, 1000) : r.reason;
      if (!reason) throw new BadRequestException("Write why you are sending it back.");
      const { lines, total } = await this.returnLines(tx, r.order_id, body?.lines, id);
      await this.writeReturnLines(tx, id, lines);
      await tx
        .update(purchaseReturns)
        .set({ reason, total: String(total), status: "waiting", rounds: r.rounds + 1, updated_at: new Date() })
        .where(eq(purchaseReturns.id, id));
      await logEvent(tx, "return", id, "sent_again", cleanNote(body?.change_note, 500));
    });
    return this.getReturn(id);
  }

  private async approveReturnTx(tx: Tx, r: typeof purchaseReturns.$inferSelect, note: string | null) {
    const lines = await tx
      .select({ x: purchaseReturnItems, line: purchaseOrderItems })
      .from(purchaseReturnItems)
      .innerJoin(purchaseOrderItems, eq(purchaseReturnItems.order_item_id, purchaseOrderItems.id))
      .where(eq(purchaseReturnItems.return_id, r.id));
    const location = await pickLocation(tx, r.location_id);
    const code = docCode("return", r.number);
    for (const { x, line } of lines) {
      const qty = num(x.quantity);
      const can = round3(num(line.received_qty) - num(line.returned_qty));
      if (qty > can + 0.0005) throw new ConflictException(`${line.name}: only ${can} can still be sent back.`);
      await tx
        .update(purchaseOrderItems)
        .set({ returned_qty: String(round3(num(line.returned_qty) + qty)) })
        .where(eq(purchaseOrderItems.id, line.id));
      if (line.inventory_item_id) {
        await moveStock(tx, {
          itemId: line.inventory_item_id,
          locationId: location.id,
          delta: -toBaseUnits(qty, line.pieces_per_unit),
          type: "purchase_return",
          note: `Sent back to the supplier (${code})`,
          meta: { order_id: r.order_id, return_id: r.id },
        });
      }
    }
    const now = new Date();
    await tx
      .update(purchaseReturns)
      .set({ status: "approved", decided_by: getTenant()?.userId ?? null, decided_at: now, decision_note: note, updated_at: now })
      .where(eq(purchaseReturns.id, r.id));
    await logEvent(tx, "return", r.id, "approved", note);
    await logEvent(tx, "order", r.order_id, "returned", `${code}: ${num(r.total)} ETB taken off what you owe.`);
  }

  async decideReturn(id: string, body: any) {
    const me = need("approve");
    const decision = cleanDecision(body?.decision);
    if (!decision) throw new BadRequestException("Choose Approve, Send back or Reject.");
    const note = cleanNote(body?.note, 1000);
    if (decision !== "approve" && !note) {
      throw new BadRequestException(decision === "send_back" ? "Write what they should fix." : "Write why you are rejecting it.");
    }
    await db.transaction(async (tx) => {
      const r = await this.findReturn(tx, id, true);
      if (r.status !== "waiting") throw new ConflictException("This return is not waiting for a decision any more.");
      if (decision === "approve") return this.approveReturnTx(tx, r, note);
      const now = new Date();
      await tx
        .update(purchaseReturns)
        .set({ status: afterDecision(decision), decided_by: me.userId, decided_at: now, decision_note: note, updated_at: now })
        .where(eq(purchaseReturns.id, id));
      await logEvent(tx, "return", id, afterDecision(decision), note);
    });
    return this.getReturn(id);
  }

  async cancelReturn(id: string, body: any) {
    const me = need("receive");
    await db.transaction(async (tx) => {
      const r = await this.findReturn(tx, id, true);
      if (!["waiting", "sent_back"].includes(r.status)) throw new ConflictException("This return can't be cancelled now.");
      if (r.created_by !== me.userId && !me.abilities.approve) throw new ForbiddenException("Only the person who started this return can cancel it.");
      await tx.update(purchaseReturns).set({ status: "cancelled", updated_at: new Date() }).where(eq(purchaseReturns.id, id));
      await logEvent(tx, "return", id, "cancelled", cleanNote(body?.note, 500));
    });
    return this.getReturn(id);
  }

  // ── history ───────────────────────────────────────────────────────────

  async history(q: { from?: string; to?: string; type?: string }) {
    this.seeMoney();
    const branchId = requireBranchId();
    const today = await todayHere();
    const to = cleanDay(q.to) ?? today;
    const from = cleanDay(q.from) ?? addDays(to, -29);
    const range = await dayRange(from, to);
    const conds = [eq(purchaseEvents.branch_id, branchId), gte(purchaseEvents.at, range.start), lt(purchaseEvents.at, range.end)];
    if (q.type && q.type !== "all") conds.push(eq(purchaseEvents.doc_type, q.type));
    const rows = await db.select().from(purchaseEvents).where(and(...conds)).orderBy(desc(purchaseEvents.at)).limit(1000);
    const names = await namesOf(rows.map((r) => r.by_user));

    // Document codes and the right page to open.
    const ids = (t: string) => [...new Set(rows.filter((r) => r.doc_type === t).map((r) => r.doc_id))];
    const pick = async (table: any, t: string) => {
      const list = ids(t);
      if (!list.length) return new Map<string, any>();
      const found = await db.select().from(table).where(inArray(table.id, list));
      return new Map(found.map((x: any) => [x.id, x]));
    };
    const reqs = await pick(purchaseRequests, "request");
    const ords = await pick(purchaseOrders, "order");
    const recs = await pick(goodsReceipts, "receipt");
    const invs = await pick(purchaseInvoices, "invoice");
    const pays = await pick(supplierPayments, "payment");
    const rets = await pick(purchaseReturns, "return");
    const sups = await pick(suppliers, "supplier");
    const codeOf = (t: string, id: string): { code: string; order_id?: string | null; supplier_id?: string | null } => {
      const get = (m: Map<string, any>) => m.get(id);
      switch (t) {
        case "request":
          return get(reqs) ? { code: docCode("request", get(reqs).number) } : { code: "Request" };
        case "order":
          return get(ords) ? { code: docCode("order", get(ords).number), order_id: id } : { code: "Buy order" };
        case "receipt":
          return get(recs) ? { code: docCode("receipt", get(recs).number), order_id: get(recs).order_id } : { code: "Goods in" };
        case "invoice":
          return get(invs) ? { code: docCode("invoice", get(invs).number), order_id: get(invs).order_id } : { code: "Bill" };
        case "payment":
          return get(pays) ? { code: docCode("payment", get(pays).number), supplier_id: get(pays).supplier_id } : { code: "Payment" };
        case "return":
          return get(rets) ? { code: docCode("return", get(rets).number), order_id: get(rets).order_id } : { code: "Return" };
        default:
          return get(sups) ? { code: get(sups).name, supplier_id: id } : { code: "Supplier" };
      }
    };
    return {
      from,
      to,
      events: rows.map((e) => ({
        id: e.id,
        doc_type: e.doc_type as DocType,
        doc_id: e.doc_id,
        ...codeOf(e.doc_type, e.doc_id),
        action: e.action,
        note: e.note,
        at: e.at,
        by: e.by_user ? names.get(e.by_user) ?? null : null,
      })),
    };
  }

  // ── reports ───────────────────────────────────────────────────────────

  /** What came in (by supplier and by item), what was billed and paid, in a date range. */
  async reports(q: { from?: string; to?: string }) {
    this.seeMoney();
    const branchId = requireBranchId();
    const today = await todayHere();
    const to = cleanDay(q.to) ?? today;
    const from = cleanDay(q.from) ?? `${to.slice(0, 8)}01`;
    const { start, end } = await dayRange(from, to);

    const received = await db
      .select({
        qty: goodsReceiptItems.accepted_qty,
        received_at: goodsReceipts.received_at,
        item_id: purchaseOrderItems.inventory_item_id,
        name: purchaseOrderItems.name,
        unit: purchaseOrderItems.unit,
        price: purchaseOrderItems.unit_price,
        include: purchaseOrders.prices_include_vat,
        vat_percent: purchaseOrders.vat_percent,
        supplier_id: purchaseOrders.supplier_id,
        supplier_name: suppliers.name,
      })
      .from(goodsReceiptItems)
      .innerJoin(goodsReceipts, eq(goodsReceiptItems.receipt_id, goodsReceipts.id))
      .innerJoin(purchaseOrderItems, eq(goodsReceiptItems.order_item_id, purchaseOrderItems.id))
      .innerJoin(purchaseOrders, eq(purchaseOrderItems.order_id, purchaseOrders.id))
      .innerJoin(suppliers, eq(purchaseOrders.supplier_id, suppliers.id))
      .where(and(eq(goodsReceipts.branch_id, branchId), gte(goodsReceipts.received_at, start), lt(goodsReceipts.received_at, end)))
      .orderBy(asc(goodsReceipts.received_at));

    const bySupplier = new Map<string, { id: string; name: string; received: number; billed: number; paid: number }>();
    const supplierRow = (id: string, name: string) =>
      bySupplier.get(id) ?? (bySupplier.set(id, { id, name, received: 0, billed: 0, paid: 0 }), bySupplier.get(id)!);
    type ItemRow = { key: string; name: string; unit: string | null; qty: number; spent: number; min: number; max: number; last: number; first: number; suppliers: Set<string> };
    const byItem = new Map<string, ItemRow>();

    for (const r of received) {
      const qty = num(r.qty);
      if (qty <= 0) continue;
      const gross = round2(grossPrice(num(r.price), { prices_include_vat: r.include, vat_percent: num(r.vat_percent) }));
      const value = round2(qty * gross);
      supplierRow(r.supplier_id, r.supplier_name).received += value;
      const key = `${r.item_id ?? r.name.toLowerCase()}|${r.unit ?? ""}`;
      const row =
        byItem.get(key) ??
        (byItem.set(key, { key, name: r.name, unit: r.unit, qty: 0, spent: 0, min: gross, max: gross, last: gross, first: gross, suppliers: new Set() }), byItem.get(key)!);
      row.qty = round3(row.qty + qty);
      row.spent = round2(row.spent + value);
      row.min = Math.min(row.min, gross);
      row.max = Math.max(row.max, gross);
      row.last = gross;
      row.suppliers.add(r.supplier_name);
    }

    const billed = await db
      .select({ id: purchaseInvoices.supplier_id, name: suppliers.name, v: sql<number>`sum(${purchaseInvoices.total})::float8` })
      .from(purchaseInvoices)
      .innerJoin(suppliers, eq(purchaseInvoices.supplier_id, suppliers.id))
      .where(and(eq(purchaseInvoices.branch_id, branchId), eq(purchaseInvoices.is_void, false), gte(purchaseInvoices.invoice_date, from), sql`${purchaseInvoices.invoice_date} <= ${to}`))
      .groupBy(purchaseInvoices.supplier_id, suppliers.name);
    for (const b of billed) supplierRow(b.id, b.name).billed = round2(Number(b.v));
    const paid = await db
      .select({ id: supplierPayments.supplier_id, name: suppliers.name, v: sql<number>`sum(${supplierPayments.amount})::float8` })
      .from(supplierPayments)
      .innerJoin(suppliers, eq(supplierPayments.supplier_id, suppliers.id))
      .where(and(eq(supplierPayments.branch_id, branchId), gte(supplierPayments.paid_at, start), lt(supplierPayments.paid_at, end)))
      .groupBy(supplierPayments.supplier_id, suppliers.name);
    for (const p of paid) supplierRow(p.id, p.name).paid = round2(Number(p.v));

    const supplierList = [...bySupplier.values()].map((s) => ({ ...s, received: round2(s.received) })).sort((a, b) => b.received - a.received || b.billed - a.billed);
    const itemList = [...byItem.values()]
      .map((i) => ({
        name: i.name,
        unit: i.unit,
        qty: i.qty,
        spent: i.spent,
        avg_price: i.qty ? round2(i.spent / i.qty) : 0,
        min_price: i.min,
        max_price: i.max,
        first_price: i.first,
        last_price: i.last,
        price_change: round2(i.last - i.first),
        suppliers: [...i.suppliers],
      }))
      .sort((a, b) => b.spent - a.spent);
    const owed = [...(await this.balances()).values()].reduce((s, b) => s + Math.max(0, b.owes), 0);

    return {
      from,
      to,
      totals: {
        received: round2(supplierList.reduce((s, x) => s + x.received, 0)),
        billed: round2(supplierList.reduce((s, x) => s + x.billed, 0)),
        paid: round2(supplierList.reduce((s, x) => s + x.paid, 0)),
        owed_now: round2(owed),
      },
      suppliers: supplierList,
      items: itemList,
    };
  }

  /** Total we owe all suppliers, and how much of it is late (for the Buying home). */
  async owedSummary() {
    const me = whoAmI();
    if (!me.abilities.pay && !me.abilities.buy) return null;
    const list = await this.listSuppliers();
    return {
      owed: round2(list.reduce((s, x) => s + Math.max(0, x.owes), 0)),
      late: round2(list.reduce((s, x) => s + x.late, 0)),
      suppliers_owed: list.filter((x) => x.owes > 0).length,
    };
  }
}
