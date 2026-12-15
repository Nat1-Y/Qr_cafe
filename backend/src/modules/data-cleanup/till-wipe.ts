import { and, desc, eq, inArray } from "drizzle-orm";
import type { DbTx } from "../../db/drizzle";
import { branchDevices } from "../../db/tables/branch-devices.table";
import { dataCleanupRequests } from "../../db/tables/data-cleanup-requests.table";

/**
 * The owner deleted a branch's orders on the server: queue an approved clean-up
 * for every till of that branch. Each till picks it up on its next check (about
 * every 30 seconds while online), sends what it still has, then clears its own
 * copy. Phones and browsers ("web" devices) keep no copy, so they are skipped.
 */
export async function queueTillWipes(
  tx: DbTx,
  branchId: string,
  userId?: string | null,
): Promise<number> {
  const tills = await tx
    .select({ id: branchDevices.id, name: branchDevices.name, business_id: branchDevices.business_id })
    .from(branchDevices)
    .where(
      and(
        eq(branchDevices.branch_id, branchId),
        eq(branchDevices.status, "active"),
        eq(branchDevices.kind, "pos"),
      ),
    );
  if (tills.length === 0) return 0;

  // One open request per till: replace any that is still waiting.
  await tx.delete(dataCleanupRequests).where(
    and(
      eq(dataCleanupRequests.branch_id, branchId),
      inArray(dataCleanupRequests.device_id, tills.map((d) => d.id)),
      inArray(dataCleanupRequests.status, ["pending", "approved"]),
    ),
  );
  const now = new Date();
  await tx.insert(dataCleanupRequests).values(
    tills.map((d) => ({
      business_id: d.business_id,
      branch_id: branchId,
      device_id: d.id,
      device_name: d.name,
      reason: "Orders and payments were deleted",
      status: "approved",
      requested_at: now,
      reviewed_at: now,
      reviewed_by_user_id: userId ?? null,
    })),
  );
  return tills.length;
}

/** Everything up to this time is being cleared from the branch's tills (null: nothing is). */
export async function tillWipeCutoff(tx: DbTx, branchId: string): Promise<Date | null> {
  const [row] = await tx
    .select({ at: dataCleanupRequests.reviewed_at })
    .from(dataCleanupRequests)
    .where(
      and(
        eq(dataCleanupRequests.branch_id, branchId),
        eq(dataCleanupRequests.status, "approved"),
      ),
    )
    .orderBy(desc(dataCleanupRequests.reviewed_at))
    .limit(1);
  return row?.at ?? null;
}
