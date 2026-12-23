import type { Page } from "@playwright/test";

/**
 * The phone's sign-in runs out (or the person signs out): the pa_token cookie
 * goes, and so does the sign-in each person keeps on the phone
 * (pa_people[id].session, see lib/window-session.ts). Clearing only the
 * cookie is no sign-out any more: the person's window puts it back.
 */
export async function signOutPhone(page: Page): Promise<void> {
  await page.evaluate(() => {
    try {
      const all = JSON.parse(localStorage.getItem("pa_people") || "{}") as Record<string, { session?: unknown }>;
      for (const id of Object.keys(all)) delete all[id].session;
      localStorage.setItem("pa_people", JSON.stringify(all));
    } catch {
      /* nothing kept */
    }
  });
  await page.context().clearCookies({ name: "pa_token" });
}
