/** What "Confirm all" needs to know about an order in the payment list. */
export interface OrderToPay {
  id: string | number;
  /** What this cashier still has to take for it. */
  total_amount?: unknown;
  meta?: unknown;
}

/**
 * Orders "Confirm all" may take: not a guest's phone order that still waits
 * for a cashier to accept it (the kitchen has not got it yet).
 */
export const confirmableOrders = <T extends OrderToPay>(orders: T[]): T[] =>
  orders.filter((o) => (o.meta as { awaiting_accept?: unknown } | null | undefined)?.awaiting_accept !== true);

export const totalToPay = (orders: OrderToPay[]): number =>
  orders.reduce((sum, o) => sum + (parseFloat(String(o.total_amount)) || 0), 0);

/** Take each order in turn. An order that fails doesn't stop the rest. */
export async function confirmAllOrders<T extends OrderToPay>(
  orders: T[],
  takeOne: (order: T) => Promise<void>,
  onProgress?: (done: number) => void,
): Promise<{ paid: number; failed: number }> {
  let paid = 0;
  let failed = 0;
  for (const order of orders) {
    try {
      await takeOne(order);
      paid += 1;
    } catch (error) {
      console.error("[confirm all] Couldn't take payment for order", order.id, error);
      failed += 1;
    }
    onProgress?.(paid + failed);
  }
  return { paid, failed };
}
