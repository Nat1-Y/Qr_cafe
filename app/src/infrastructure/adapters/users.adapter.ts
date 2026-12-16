import { localDbTables } from "@/db/localDb";
import { isStaffOn } from "@/lib/staff-name";
import { api, isOnline } from "@/infrastructure/api/http-client";
import {
  deleteById,
  findByIdOrRemote,
  readRows,
  upsertRows,
} from "@/infrastructure/database/local-db-query";

const readUsers = async () => {
  return readRows(localDbTables.users);
};

const findUser = async (id: string) => {
  return findByIdOrRemote(localDbTables.users, id);
};


// Concurrency lock to prevent parallel getAll calls from racing
let _getAllLock: Promise<any> | null = null;

// When the staff list last came from the server (0 = not since the app opened).
let staffLoadedAt = 0;
const STAFF_MAX_AGE_MS = 5 * 60_000;

/** True when the auto-sync should fetch the staff list again. Stays true after
 * a failed fetch, so the next tick tries again. */
export const isStaffListStale = (): boolean =>
  Date.now() - staffLoadedAt > STAFF_MAX_AGE_MS;

/** True when the staff list came from the server at or after this time. */
export const staffLoadedSince = (time: number): boolean => staffLoadedAt >= time;

// Last time we fetched the list because of this person. Someone outside this
// branch (the owner) never shows up in it, so don't keep asking for them.
const staffAskedAt = new Map<string, number>();

/** Fetch the staff list if any of these people isn't in it yet. Never throws. */
export const refreshStaffFor = async (
  ids: Array<string | null | undefined>,
): Promise<void> => {
  try {
    if (!isOnline()) return;
    const now = Date.now();
    const toCheck = [...new Set(ids)].filter(
      (id): id is string =>
        !!id && now - (staffAskedAt.get(id) ?? 0) > STAFF_MAX_AGE_MS,
    );
    if (toCheck.length === 0) return;
    const known = new Set((await readUsers()).map((u: any) => String(u.id)));
    const missing = toCheck.filter((id) => !known.has(id));
    if (missing.length === 0) return;
    await usersAdapter.getAll();
    // Only a fetch that worked counts; after a failed one, ask again next time.
    if (staffLoadedAt >= now) {
      for (const id of missing) staffAskedAt.set(id, now);
    }
  } catch (err) {
    console.warn("[Users Sync] Couldn't refresh staff", err);
  }
};

// Roles that always belong to one branch, so always come in its staff list.
const BRANCH_ROLES = new Set(["cafe_waiter", "waiter", "cashier"]);

// Saved by the till on its own staff rows (see settings.adapter). The server's
// staff list doesn't carry them, so a refresh must not wipe them.
const TILL_ONLY_FIELDS = [
  "cancel_password",
  "history_lookback_days",
  "print_copies",
] as const;


export const usersAdapter = {
  getAll: async (params?: any) => {
    // Serialize concurrent calls to prevent race conditions
    if (_getAllLock) {
      return _getAllLock;
    }
    const doGetAll = async () => {
      // 1. If online, fetch fresh data from backend
      if (isOnline()) {
        try {
          const response = await api.get("/users", { params });
          const remoteUsers =
            response.data?.data?.users ?? response.data?.users ?? [];

          if (Array.isArray(remoteUsers) && remoteUsers.length > 0) {
            const savedById = new Map<string, any>(
              (await readUsers()).map((u: any) => [String(u.id), u]),
            );
            const localUsers = remoteUsers.map((u: any) => {
              const saved = savedById.get(String(u.id));
              const kept: Record<string, any> = {};
              for (const field of TILL_ONLY_FIELDS) {
                const value = u[field] ?? saved?.[field];
                if (value != null) kept[field] = value;
              }
              return {
                ...kept,
                id: u.id,
                username: u.username,
                role: u.role,
                is_active: u.is_active !== false ? 1 : 0,
                pin: u.pin || "",
                passcode: u.password_hash,
                synced: 1,
                full_name: u.full_name,
                first_name: u.first_name ,
                last_name: u.last_name,
                phone: u.phone,
                // The menu sections a cashier may see and take money for.
                cashier_departments: u.cashier_departments,
              };
            });

            // Someone the owner deleted is no longer in the list. Keep their row
            // (old orders still need the name) but turn it off here, or they
            // would stay a working waiter whenever there is no internet.
            const here = new Set(remoteUsers.map((u: any) => String(u.id)));
            const gone = params
              ? []
              : [...savedById.values()]
                  .filter((u: any) => BRANCH_ROLES.has(u.role) && !here.has(String(u.id)) && isStaffOn(u))
                  .map((u: any) => ({ ...u, is_active: 0 }));

            console.log("[Users Sync] Upserting", localUsers.length, "users");
            await upsertRows(localDbTables.users, [...localUsers, ...gone]);
            staffLoadedAt = Date.now();

            return {
              data: { status: "success", data: { users: localUsers } },
              status: 200,
              statusText: "OK",
              headers: {},
              config: {} as any,
            };
          }
        } catch (err) {
          console.error(
            "Error fetching users online, falling back to localDb:",
            err,
          );
        }
      }

      // 2. Offline fallback: retrieve cached users from local DB
      const cachedUsers = await readUsers();
      return {
        data: { status: "success", data: { users: cachedUsers } },
        status: 200,
        statusText: "OK",
        headers: {},
        config: {} as any,
      };
    }; // end doGetAll

    _getAllLock = doGetAll();
    try {
      return await _getAllLock;
    } finally {
      _getAllLock = null;
    }
  },
  getById: async (id: string) => {
    const user = await findUser(id);
    if (user) {
      return {
        data: { status: "success", data: user },
        status: 200,
        statusText: "OK",
        headers: {},
        config: {} as any,
      };
    }
    return {
      data: { status: "error", message: "We couldn't find that person on this till." },
      status: 404,
      statusText: "Not Found",
      headers: {},
      config: {} as any,
    } as any;
  },
  syncBulk: (payload: any) => api.post("/users/sync", payload),
  create: async (userData: any) => {
    if (!isOnline()) {
      return Promise.reject(
        new Error("No internet. Connect to add staff."),
      );
    }
    const response = await api.post("/users", userData);
    return response;
  },
  update: async (id: string, userData: any) => {
    if (!isOnline()) {
      return Promise.reject(
        new Error("No internet. Connect to change staff."),
      );
    }

    const response = await api.put(`/users/${id}`, userData);
    return response;
  },
  delete: async (id: string) => {
    if (!isOnline()) {
      return Promise.reject(
        new Error("No internet. Connect to change staff."),
      );
    }

    const response = await api.delete(`/users/${id}`);
    return response;
  },
  toggleStatus: async (id: string) => {
    if (!isOnline()) {
      return Promise.reject(
        new Error("No internet. Connect to change staff."),
      );
    }

    const response = await api.patch(`/users/${id}/toggle-status`);
    return response;
  },
  getByRole: async (role: string) => {
    const resp = await usersAdapter.getAll();
    const usersList = resp.data?.data?.users ?? [];
    const filtered = usersList.filter((u: any) => u.role === role);
    return {
      data: { status: "success", data: { users: filtered } },
      status: 200,
      statusText: "OK",
      headers: {},
      config: {} as any,
    };
  },
  getEmployees: async () => {
    return usersAdapter.getAll();
  },
  getWaiters: async () => {
    const resp = await usersAdapter.getAll();
    const usersList = resp.data?.data?.users ?? [];
    // Only people who are working now: turned-off waiters are left out.
    const filtered = usersList.filter(
      (u: any) => (u.role === "cafe_waiter" || u.role === "waiter") && isStaffOn(u),
    );
    return {
      data: { status: "success", data: { users: filtered } },
      status: 200,
      statusText: "OK",
      headers: {},
      config: {} as any,
    };
  },
  getCashiers: async () => {
    const resp = await usersAdapter.getAll();
    const usersList = resp.data?.data?.users ?? [];
    const filtered = usersList.filter((u: any) => u.role === "cashier");
    return {
      data: { status: "success", data: { users: filtered } },
      status: 200,
      statusText: "OK",
      headers: {},
      config: {} as any,
    };
  },
};
