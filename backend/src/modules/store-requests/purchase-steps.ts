import { eq, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { businesses } from "../../db/schema";

// "F&B manager checks purchases": a switch per business that only the
// platform admin changes (Businesses → the business → Purchase steps). It
// lives on businesses.meta, so no table is needed.
//
//   off  storekeeper → owner OK → purchaser buys → storekeeper receives
//   on   storekeeper → owner OK → purchaser buys → F&B manager measures and
//        checks → owner's final OK → the items go into the store at once
export const PURCHASE_FB_CHECK = "purchase_fb_check";

export const FB_MANAGER_ROLE = "fb_manager";

/** Is the switch on in this meta? */
export function fbCheckFromMeta(meta: unknown): boolean {
  return (meta as Record<string, unknown> | null)?.[PURCHASE_FB_CHECK] === true;
}

/** Is "F&B manager checks purchases" on for this business? */
export async function purchaseFbCheckOn(businessId: string): Promise<boolean> {
  const [b] = await db.select({ meta: businesses.meta }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return fbCheckFromMeta(b?.meta);
}

// "Workflow A": a switch per business that the OWNER changes (Settings →
// Purchase steps). Also on businesses.meta.
//
//   storekeeper asks → owner types a price for each item (the system works
//   out price × how many and the total) → purchaser ticks each item as bought
//   (the system adds up what was spent and what money is still with them) →
//   owner checks the buying → F&B manager measures → owner's final OK → the
//   items go into the store at once.
//
// Workflow A always has the F&B step, even when "F&B manager checks
// purchases" is off.
export const PURCHASE_WORKFLOW_A = "purchase_workflow_a";

export function workflowAFromMeta(meta: unknown): boolean {
  return (meta as Record<string, unknown> | null)?.[PURCHASE_WORKFLOW_A] === true;
}

// "No purchaser": a switch per business that the OWNER changes (Settings →
// Purchase steps). Also on businesses.meta.
//
//   storekeeper asks → owner approves → the items go into the asking store
//   at once. No purchaser, no F&B step, no Receive tap.
//
// It wins over the other two: when it is on, Workflow A is off and the F&B
// check is skipped.
export const PURCHASE_DIRECT = "purchase_direct";

export function directFromMeta(meta: unknown): boolean {
  return (meta as Record<string, unknown> | null)?.[PURCHASE_DIRECT] === true;
}

/** The ways a purchase request can go, as the owner picks them. */
export type PurchaseMode = "normal" | "workflow_a" | "direct";

/** The switches of a business at once. */
export async function purchaseSteps(
  businessId: string,
): Promise<{ fbCheck: boolean; workflowA: boolean; direct: boolean; mode: PurchaseMode }> {
  const [b] = await db.select({ meta: businesses.meta }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  const direct = directFromMeta(b?.meta);
  const workflowA = !direct && workflowAFromMeta(b?.meta);
  return {
    fbCheck: !direct && fbCheckFromMeta(b?.meta),
    workflowA,
    direct,
    mode: direct ? "direct" : workflowA ? "workflow_a" : "normal",
  };
}

/** The owner picks how purchase requests go. Only these two keys of meta change. */
export async function setPurchaseMode(businessId: string, mode: PurchaseMode): Promise<void> {
  const keys = { [PURCHASE_WORKFLOW_A]: mode === "workflow_a", [PURCHASE_DIRECT]: mode === "direct" };
  await db
    .update(businesses)
    .set({
      meta: sql`coalesce(${businesses.meta}, '{}'::jsonb) || ${JSON.stringify(keys)}::jsonb`,
      updated_at: new Date(),
    })
    .where(eq(businesses.id, businessId));
}
