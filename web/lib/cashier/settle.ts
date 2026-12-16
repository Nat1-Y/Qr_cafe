// The cashier's money actions, shared by the Till and Waiters pages.
import { cashierServices } from "@/lib/cashier/api";
import type { QueueOrder, SettleTask } from "@/lib/cashier/queue";

type AnyRes = { data?: { data?: Record<string, unknown> } & Record<string, unknown> } | undefined;

/**
 * Take one payment. A section share goes through settleDepartment; a whole
 * order is saved as a paid payment and then confirmed. For a cashier held to
 * some sections a "whole" order is all their own sections in it.
 */
export async function takePayment(task: SettleTask, method: string, userId?: string): Promise<void> {
  if (task.kind === "department") {
    await cashierServices.payments.settleDepartment({
      order_id: task.order.id,
      department: task.due.department,
      payment_method: method,
      processed_by: userId,
    });
    return;
  }
  if (task.order.section_scoped) {
    for (const due of task.order.department_dues ?? []) {
      if (!due.settled) await takePayment({ kind: "department", order: task.order, due }, method, userId);
    }
    return;
  }
  const createRes = (await cashierServices.payments.create({
    order_id: task.order.id,
    amount: task.order.total_amount,
    payment_method: method,
    status: "paid",
    processed_by: userId,
  })) as AnyRes;
  const payment = (createRes?.data?.data?.payment ?? createRes?.data?.payment) as { id?: string } | undefined;
  if (payment?.id) {
    await cashierServices.payments.confirm(payment.id, { processed_by: userId });
  }
}

/** Cancel an order and record a cancelled payment for it. */
export async function cancelOrder(order: QueueOrder, userId?: string): Promise<void> {
  await cashierServices.orders.updateStatus(order.id, { status: "cancelled" });
  await cashierServices.payments.create({
    order_id: order.id,
    amount: order.total_amount,
    payment_method: "cash",
    status: "cancelled",
    processed_by: userId,
  });
}

/** Does this branch need the manager PIN to cancel? (false if unknown) */
export async function fetchCancelPinRequired(): Promise<boolean> {
  try {
    const res = (await cashierServices.settings.getCancelPasswordStatus()) as AnyRes;
    const payload = (res?.data ?? res) as { data?: { is_set?: unknown }; is_set?: unknown } | undefined;
    return Boolean(payload?.data?.is_set ?? payload?.is_set);
  } catch {
    return false;
  }
}

/** Check the manager PIN for cancelling. Throws if the server can't be reached. */
export async function checkCancelPin(pin: string): Promise<boolean> {
  const res = (await cashierServices.settings.verifyCancelPassword(pin)) as AnyRes;
  const payload = (res?.data ?? res) as { data?: { valid?: unknown }; valid?: unknown } | undefined;
  return Boolean(payload?.data?.valid ?? payload?.valid);
}

/** Section names from the menu, for headings ({} if they can't be loaded). */
export async function fetchDeptList(): Promise<unknown[]> {
  try {
    const res = (await cashierServices.menu.getMainCategories()) as AnyRes;
    const payload = (res?.data ?? res) as Record<string, unknown> | undefined;
    const data = payload?.data as Record<string, unknown> | unknown[] | undefined;
    const list =
      (data && !Array.isArray(data) ? data.mainCategories : undefined) || payload?.mainCategories || data || [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
