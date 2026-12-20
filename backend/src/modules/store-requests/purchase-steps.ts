import { eq } from "drizzle-orm";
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
