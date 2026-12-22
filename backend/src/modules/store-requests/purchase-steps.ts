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

/** Both switches of a business at once. */
export async function purchaseSteps(businessId: string): Promise<{ fbCheck: boolean; workflowA: boolean }> {
  const [b] = await db.select({ meta: businesses.meta }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return { fbCheck: fbCheckFromMeta(b?.meta), workflowA: workflowAFromMeta(b?.meta) };
}

/** The owner turns Workflow A on or off. Only this key of meta changes. */
export async function setWorkflowA(businessId: string, on: boolean): Promise<void> {
  await db
    .update(businesses)
    .set({
      meta: sql`coalesce(${businesses.meta}, '{}'::jsonb) || ${JSON.stringify({ [PURCHASE_WORKFLOW_A]: on })}::jsonb`,
      updated_at: new Date(),
    })
    .where(eq(businesses.id, businessId));
}
