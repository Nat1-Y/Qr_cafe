/**
 * The customer's number: a big plain number on otherwise blank paper, counted
 * 1, 2, 3… for each order that prints one, starting again from 1 every day.
 * It is separate from the branch's order number, which also counts orders that
 * never print a customer paper (coffee only, for example).
 *
 * An order keeps the number it was first given, so a retry or a reprint (even
 * the next day) shows the same one. The count is kept on this till.
 */
export const CUSTOMER_NUMBER_STORAGE_KEY = "cashier_customer_numbers_v1";

const KEEP_MS = 3 * 24 * 60 * 60 * 1000;

interface Entry {
  n: number;
  /** The print that first needed the number ("order:…" or "addition:…"). */
  source: string;
  at: number;
}

interface State {
  day: string;
  last: number;
  orders: Record<string, Entry>;
}

// Used only when the till's storage can't be written, so the count still moves.
let memory: State | null = null;

const dayOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function readState(): State {
  if (memory) return memory;
  try {
    const raw = JSON.parse(localStorage.getItem(CUSTOMER_NUMBER_STORAGE_KEY) || "null");
    if (raw && typeof raw.day === "string" && Number.isFinite(raw.last) && raw.orders) {
      return raw as State;
    }
  } catch {
    // unreadable: start a new count
  }
  return { day: "", last: 0, orders: {} };
}

function writeState(state: State) {
  try {
    localStorage.setItem(CUSTOMER_NUMBER_STORAGE_KEY, JSON.stringify(state));
    memory = null;
  } catch {
    memory = state;
  }
}

/** The number this order already has, if any. */
export function findCustomerNumber(orderId: unknown): number | null {
  return readState().orders[String(orderId ?? "")]?.n ?? null;
}

/** The order's number, giving it the next one if it has none yet. */
export function takeCustomerNumber(
  orderId: unknown,
  source: string,
  now: Date = new Date(),
): { n: number; source: string } {
  const id = String(orderId ?? "");
  const state = readState();
  const known = state.orders[id];
  if (known) return { n: known.n, source: known.source };

  const today = dayOf(now);
  const n = state.day === today ? state.last + 1 : 1;
  const orders = Object.fromEntries(
    Object.entries(state.orders).filter(([, e]) => now.getTime() - e.at < KEEP_MS),
  );
  orders[id] = { n, source, at: now.getTime() };
  writeState({ day: today, last: n, orders });
  return { n, source };
}
