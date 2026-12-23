// Reading the tablet set-up from the database. Plain functions (no Nest
// service), so sign-in, the till's printer settings and phone alerts can use
// them without importing the whole screens module.

import { and, eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { businesses } from "../../db/tables/businesses.table";
import { systemSettings } from "../../db/tables/system-settings.table";
import { mainCategories } from "../../db/tables/main-categories.table";
import { MODE_SINCE_KEY, SCREENS_KEY, modeOf, parseScreens, withSpellings, type Screen, type ScreenMode } from "./screen-rules";

export async function businessMode(businessId: string | null | undefined): Promise<ScreenMode> {
  if (!businessId) return "printer";
  const [row] = await db.select({ meta: businesses.meta }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return modeOf(row?.meta);
}

/** When tablets were turned on for this business; 0 = not known. */
export async function modeSinceMs(businessId: string): Promise<number> {
  const [row] = await db.select({ meta: businesses.meta }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return Date.parse(String((row?.meta as Record<string, unknown> | null)?.[MODE_SINCE_KEY] ?? "")) || 0;
}

/** This branch's tablet sections (saved even while the business is on printers). */
export async function branchScreens(branchId: string | null | undefined): Promise<Screen[]> {
  if (!branchId) return [];
  const [row] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(and(eq(systemSettings.branch_id, branchId), eq(systemSettings.key, SCREENS_KEY)))
    .limit(1);
  return parseScreens(row?.value);
}

/**
 * The branch's tablets, each knowing every spelling of its sections (slug and
 * name), so items reach the tablet exactly as the Menu page groups them.
 */
export async function matchingScreens(branchId: string | null | undefined): Promise<Screen[]> {
  const screens = await branchScreens(branchId);
  if (!branchId || screens.length === 0) return screens;
  const menu = await db
    .select({ slug: mainCategories.slug, name: mainCategories.name })
    .from(mainCategories)
    .where(eq(mainCategories.branch_id, branchId));
  return withSpellings(screens, menu);
}

/** The tablets in use: none while the business is on printers. */
export async function activeScreens(businessId: string | null | undefined, branchId: string | null | undefined): Promise<Screen[]> {
  if ((await businessMode(businessId)) !== "tablet") return [];
  return matchingScreens(branchId);
}

/** The tablet this person signs in to, or null. */
export async function screenOfPerson(user: {
  id: string;
  business_id?: string | null;
  branch_id?: string | null;
}): Promise<Screen | null> {
  const screens = await activeScreens(user.business_id, user.branch_id);
  return screens.find((s) => s.people.includes(user.id)) ?? null;
}
