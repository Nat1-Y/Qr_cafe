// What the waiter app remembers while it is open (never saved on the phone):
// where "Back" goes, and an order that was started but not sent yet, so going
// Home and back doesn't empty it. Signing out forgets all of it.

const HOME = "/waiter";
const ORDER = "/waiter/create-order";

// The order screen as last left: plain, or adding to one order (?orderId=…).
let orderScreen = ORDER;
// The last of the two main screens (Home or the order screen).
let mainScreen = HOME;

/** Called on every waiter page: `href` is the path with its ?query. */
export function rememberScreen(href: string) {
  const path = href.split("?")[0];
  if (path === ORDER) {
    orderScreen = href;
    mainScreen = href;
  } else if (path === HOME) {
    mainScreen = HOME;
  }
}

/** Where "Back" goes from a page: Home → the order screen; others → where they were opened. */
export function backFrom(pathname: string): string {
  return pathname === HOME ? orderScreen : mainScreen;
}

export type OrderDraft<Item = unknown> = { orderItems: Item[]; notes: string; selectedTable: string };

const drafts = new Map<string, OrderDraft>();
const draftKey = (userId: unknown, orderId: string | null) => `${userId ?? ""}:${orderId ?? "new"}`;

export function readDraft<Item>(userId: unknown, orderId: string | null): OrderDraft<Item> | null {
  return (drafts.get(draftKey(userId, orderId)) as OrderDraft<Item> | undefined) ?? null;
}

export function saveDraft(userId: unknown, orderId: string | null, draft: OrderDraft) {
  const empty = draft.orderItems.length === 0 && !draft.notes && !draft.selectedTable;
  if (empty) drafts.delete(draftKey(userId, orderId));
  else drafts.set(draftKey(userId, orderId), draft);
}

/** The extra items were sent: "Back" must not open that order's add screen again. */
export function doneAddingItems() {
  orderScreen = ORDER;
  mainScreen = HOME;
}

export function forgetWaiter() {
  orderScreen = ORDER;
  mainScreen = HOME;
  drafts.clear();
}
