// One tablet, two app icons: a storekeeper and the order tablet. Each icon is
// its own window (own sessionStorage) on the same browser (shared
// localStorage and cookies). Signing in on one must never sign the other out.
import { beforeEach, describe, expect, it } from "vitest";

const store = new Map<string, string>();
const fakeStorage = (m: Map<string, string>) =>
  ({
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
  }) as Storage;
const windows = { keeper: new Map<string, string>(), tablet: new Map<string, string>() };
let current: Map<string, string> = windows.keeper;
let cookies = new Map<string, string>();

Object.assign(globalThis, {
  window: { location: { protocol: "https:", pathname: "/dashboard" }, addEventListener() {} },
  localStorage: fakeStorage(store),
  sessionStorage: {
    getItem: (k: string) => current.get(k) ?? null,
    setItem: (k: string, v: string) => void current.set(k, v),
    removeItem: (k: string) => void current.delete(k),
  },
  document: {
    visibilityState: "visible",
    addEventListener() {},
    get cookie() {
      return [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    set cookie(line: string) {
      const [pair, ...rest] = line.split(";");
      const [k, v] = pair.split("=");
      if (rest.some((r) => r.trim() === "max-age=0")) cookies.delete(k.trim());
      else cookies.set(k.trim(), v);
    },
  },
});

const ws = await import("../lib/window-session");
const { getToken } = await import("../lib/api");

const KEEPER = "11111111-1111-4111-8111-111111111111";
const TABLET = "22222222-2222-4222-8222-222222222222";
const jwt = (sub: string, role: string) =>
  `x.${btoa(JSON.stringify({ sub, role, exp: Math.floor(Date.now() / 1000) + 3600 })).replace(/=+$/, "")}.y`;
const keeperToken = jwt(KEEPER, "storekeeper");
const tabletToken = jwt(TABLET, "tablet");

/** What a sign-in in one window does (lib/auth.ts startSession, own app). */
function signIn(id: string, token: string, role: string) {
  ws.setWindowPersonId(id);
  ws.keepSession(id, token, { id, role });
  document.cookie = `pa_token=${token}; path=/`;
  localStorage.setItem("pa_user", JSON.stringify({ id, role }));
}

describe("one tablet, two app icons", () => {
  beforeEach(() => {
    store.clear();
    windows.keeper.clear();
    windows.tablet.clear();
    cookies = new Map();
    store.set(
      "pa_people",
      JSON.stringify({
        [KEEPER]: { person: { id: KEEPER, name: "Abebe", role: "storekeeper" }, enrollment: { token: "dev-keeper" } },
        [TABLET]: { person: { id: TABLET, name: "Tsega", role: "tablet" }, enrollment: { token: "dev-tablet" } },
      }),
    );
  });

  it("both stay signed in, each window uses its own person", () => {
    current = windows.keeper;
    signIn(KEEPER, keeperToken, "storekeeper");
    current = windows.tablet;
    signIn(TABLET, tabletToken, "tablet");

    // The storekeeper's window still works as the storekeeper.
    current = windows.keeper;
    expect(getToken()).toBe(keeperToken);
    expect(ws.windowEnrollment()?.token).toBe("dev-keeper");
    current = windows.tablet;
    expect(getToken()).toBe(tabletToken);
    expect(ws.windowEnrollment()?.token).toBe("dev-tablet");
  });

  it("coming to the front puts the browser sign-in back on that window's person", () => {
    current = windows.keeper;
    signIn(KEEPER, keeperToken, "storekeeper");
    current = windows.tablet;
    signIn(TABLET, tabletToken, "tablet");
    expect(cookies.get("pa_token")).toBe(tabletToken);

    current = windows.keeper;
    ws.applyWindowSession();
    expect(decodeURIComponent(cookies.get("pa_token")!)).toBe(keeperToken);
    expect(JSON.parse(store.get("pa_user")!).id).toBe(KEEPER);
    expect(JSON.parse(store.get("pa_device")!).token).toBe("dev-keeper");
  });

  it("a window opened again from its icon finds its person's sign-in", () => {
    current = windows.tablet;
    signIn(TABLET, tabletToken, "tablet");
    // Android closed the app: a fresh window, the icon's ?p= says whose it is.
    windows.tablet.clear();
    ws.setWindowPersonId(TABLET);
    expect(ws.windowSession()?.token).toBe(tabletToken);
  });

  it("someone not signed in sees nobody else's sign-in", () => {
    current = windows.tablet;
    signIn(TABLET, tabletToken, "tablet");
    current = windows.keeper;
    ws.setWindowPersonId(KEEPER);
    expect(getToken()).toBeNull();
    expect(ws.othersSignedIn(KEEPER)).toBe(true);
  });

  it("an older sign-in from before this change is kept for its own window", () => {
    current = windows.keeper;
    ws.setWindowPersonId(KEEPER);
    document.cookie = `pa_token=${keeperToken}; path=/`;
    localStorage.setItem("pa_user", JSON.stringify({ id: KEEPER, role: "storekeeper" }));
    ws.applyWindowSession();
    expect(getToken()).toBe(keeperToken);
  });

  it("signing out one person leaves the other", () => {
    current = windows.keeper;
    signIn(KEEPER, keeperToken, "storekeeper");
    current = windows.tablet;
    signIn(TABLET, tabletToken, "tablet");
    ws.dropSession(TABLET);
    expect(getToken()).toBeNull();
    current = windows.keeper;
    expect(getToken()).toBe(keeperToken);
  });

  it("an ordinary browser tab keeps using the cookie", () => {
    current = new Map();
    document.cookie = `pa_token=owner-token; path=/`;
    expect(getToken()).toBe("owner-token");
  });
});
