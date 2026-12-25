"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { io, type Socket } from "socket.io-client";

import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import {
  BellIcon,
  BellRingIcon,
  ChefHatIcon,
  CheckCircle2Icon,
  Loader2,
  LogOutIcon,
  MonitorSmartphoneIcon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
  WifiOffIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { LanguageSwitch } from "@/components/language-switch";
import { OrderCard } from "@/components/kitchen/order-card";
import { getToken } from "@/lib/api";
import { getUser, logout, roleLabel } from "@/lib/auth";
import { signInPath } from "@/lib/business-link";
import { windowPersonId } from "@/lib/window-session";
import { hasFixedPages } from "@/lib/role-pages";
import { landingRoute } from "@/lib/permissions";
import { getDeviceToken } from "@/lib/device";
import { friendlyError } from "@/lib/errors";
import { announce, getAlertPrefs, setAlertPrefs, stopAlert, unlockAlertSound } from "@/lib/notify/alert-sound";
import { answerPhone } from "@/lib/notify/phone-alerts";
import { usePhoneAlerts } from "@/lib/notify/use-phone-alerts";
import { apiBase } from "@/lib/staff/qr-live";
import {
  Screens,
  cacheScreen,
  cachedScreen,
  clearScreenCache,
  countsOf,
  hasMore,
  keepForOffline,
  queueTap,
  queuedTaps,
  sendTaps,
  stillShown,
  withTaps,
  type Counts,
  type MyScreen,
  type ScreenOrder,
  type ScreenStatus,
} from "@/lib/screens";
import { cn } from "@/lib/utils";

/** The live line brings every change at once; this is only the safety net. */
const POLL_LIVE_MS = 15_000;
const POLL_OFFLINE_MS = 6_000;
/** Orders nobody started ring again after this long. */
const REMIND_MS = 3 * 60_000;
/** A new card glows this long. */
const FRESH_MS = 12_000;

const OWNER_ROLES = ["owner", "business_admin", "super_admin", "admin"];
const TABLET_KEY = "qr_screen_tablet";

type Column = { key: ScreenStatus; title: string; empty: string };
const COLUMNS: Column[] = [
  { key: "new", title: "New", empty: "No new orders" },
  { key: "cooking", title: "Making now", empty: "Nothing in the making" },
  { key: "ready", title: "Ready", empty: "Nothing ready yet" },
];

/** A second tap on the same card this soon is a slip: Start must not become Ready. */
const TAP_GAP_MS = 800;

export function KitchenScreen() {
  const router = useRouter();
  const [data, setData] = useState<MyScreen | null>(null);
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(true);
  /** Why the server gave no tablet (e.g. tablets not turned on): said on the page. */
  const [problem, setProblem] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [started, setStarted] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [fresh, setFresh] = useState<Map<string, number>>(new Map());
  const [taps, setTaps] = useState(() => (typeof window === "undefined" ? [] : queuedTaps()));
  const [tab, setTab] = useState<ScreenStatus>("new");
  const [menuOpen, setMenuOpen] = useState(false);
  const [sound, setSound] = useState(true);
  const [tablet, setTablet] = useState<string | null>(null);

  const user = typeof window === "undefined" ? null : getUser();
  const isManager = !!user && OWNER_ROLES.includes(user.role);
  const bearer = typeof window === "undefined" ? null : getToken();
  const phone = usePhoneAlerts(bearer, "kitchen");

  /** What this tablet has already shown, per order. null = nothing loaded yet. */
  const seen = useRef<Map<string, Counts> | null>(null);
  const loadNo = useRef(0);
  /** Answers to checks older than this are out of date. */
  const validFrom = useRef(0);
  const lastRing = useRef(0);
  const tabletRef = useRef<string | null>(null);
  /** Server clock minus this tablet's clock (for "hide after"). */
  const clockGap = useRef(0);
  /** Seconds a new order stays (owner's setting); 0 = until Ready. */
  const hideRef = useRef(0);

  // Not signed in (for example this person's own app on a shared tablet,
  // signed out there): back to the sign-in, never someone else's orders.
  useEffect(() => {
    if (!getToken()) {
      const mine = windowPersonId();
      router.replace(mine ? `/branch/pin?p=${mine}` : signInPath());
      return;
    }
    // A storekeeper (or purchaser, control person) is never on a tablet:
    // their own pages, not an empty order tablet.
    const role = getUser()?.role;
    if (hasFixedPages(role)) router.replace(landingRoute(role));
  }, [router]);

  // ── Loading ────────────────────────────────────────────────────────────────

  const flush = useCallback(async () => {
    if (queuedTaps().length === 0) return true;
    const { sent, refused, offline } = await sendTaps();
    setTaps(queuedTaps());
    if (refused.length > 0) toast.error(friendlyError(refused[0].error));
    if (sent.some((s) => s.status === "ready" && Date.now() - s.at < 15_000)) toast.success(t("Sent: the waiter knows it is ready"));
    if (offline) setOnline(false);
    return !offline;
  }, []);

  const load = useCallback(async () => {
    const no = ++loadNo.current;
    try {
      await flush();
      // Only owners and managers pick a tablet; everyone else gets their own.
      // (The pick is saved on the device, shared by every app on it.)
      const me = getUser();
      const next = await Screens.mine(me && OWNER_ROLES.includes(me.role) ? tabletRef.current : null);
      // A newer answer is already shown, or a tap came after this check.
      if (no < validFrom.current) return;
      validFrom.current = no;
      setOnline(true);
      setProblem(null);
      const serverNow = Date.parse(next.server_time ?? "");
      if (Number.isFinite(serverNow)) clockGap.current = serverNow - Date.now();
      hideRef.current = next.screen?.hide_after ?? 0;
      // Ring for orders (or added items) this tablet has not seen yet.
      const known = seen.current;
      if (known) {
        const arrived = next.orders.filter((o) => hasMore(o, known.get(o.id)));
        if (arrived.length > 0) {
          announce(arrived.length > 1 ? "urgent" : "normal");
          lastRing.current = Date.now();
          setFresh((old) => {
            const m = new Map(old);
            arrived.forEach((o) => m.set(o.id, Date.now()));
            return m;
          });
          setTab(arrived.some((o) => o.status === "new") ? "new" : "cooking");
          // Short-lived orders: say who sent it, as it will not stay long.
          if (hideRef.current > 0) {
            for (const o of arrived) {
              toast(o.waiter_name ? t("{name} sent an order", { name: o.waiter_name }) : t("A new order came in"));
            }
          }
        }
      }
      seen.current = new Map(next.orders.map((o) => [o.id, countsOf(o)]));
      setData(next);
      cacheScreen(next);
    } catch (e) {
      const status = (e as { status?: number })?.status;
      if (status == null) {
        // No internet: keep showing what we had (or what this tablet saved).
        setOnline(false);
        setData((d) => d ?? cachedScreen());
      } else if (status !== 401) {
        // Said on the page itself when there is no tablet to show.
        setProblem(friendlyError(e));
        setData((d) => {
          if (d?.screen) toast.error(friendlyError(e));
          return d ?? { screen: null, screens: [], orders: [] };
        });
      }
    } finally {
      setLoading(false);
    }
  }, [flush]);

  // First load: the tablet chosen before (managers), then the list.
  useEffect(() => {
    try {
      tabletRef.current = localStorage.getItem(TABLET_KEY);
    } catch {
      // private window
    }
    const kick = window.setTimeout(() => {
      // What this tablet saw last, while the server answers.
      const cached = cachedScreen();
      if (cached) setData((d) => d ?? cached);
      setTablet(tabletRef.current);
      setSound(getAlertPrefs().sound);
      void load();
    }, 0);
    // Keep the page on the tablet, so it also opens with no internet.
    const keep = window.setTimeout(() => void keepForOffline(), 8000);
    return () => {
      window.clearTimeout(kick);
      window.clearTimeout(keep);
    };
  }, [load]);

  // Live line to the server: any change → load again.
  useEffect(() => {
    const deviceToken = getDeviceToken();
    if (!deviceToken) return;
    let socket: Socket | null = null;
    let timer: number | undefined;
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 250);
    };
    try {
      socket = io(`${new URL(apiBase()).origin}/orders`, { auth: { deviceToken }, transports: ["websocket", "polling"] });
      socket.on("connect", () => {
        setLive(true);
        soon();
      });
      socket.on("disconnect", () => setLive(false));
      for (const ev of ["new_order", "order_items_added", "order_updated", "screen_update", "screens_changed"]) socket.on(ev, soon);
    } catch {
      // No live line: the regular checks below still load the orders.
    }
    return () => {
      window.clearTimeout(timer);
      socket?.close();
    };
  }, [load]);

  // Check by hand too: slowly when live, often when not.
  useEffect(() => {
    const id = window.setInterval(() => void load(), live ? POLL_LIVE_MS : POLL_OFFLINE_MS);
    const back = () => void load();
    window.addEventListener("online", back);
    const visible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("online", back);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [live, load]);

  // The clock on the cards, and the reminder ring for orders nobody started.
  const hideMs = (data?.screen?.hide_after ?? 0) * 1000;
  const allOrders = useMemo(() => withTaps(data?.orders ?? [], taps, data?.screen?.id), [data, taps]);
  // Owner's "hide after": a new order shows for a short time, then goes away.
  const orders = useMemo(
    () => stillShown(allOrders, hideMs, now + clockGap.current),
    [allOrders, hideMs, now],
  );
  // With "hide after" on, the clock ticks every second so orders leave on time.
  useEffect(() => {
    if (hideMs <= 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hideMs]);
  const oldestNew = useMemo(
    () => orders.filter((o) => o.status === "new").reduce((m, o) => Math.min(m, Date.parse(o.created_at ?? "") || m), Infinity),
    [orders],
  );
  useEffect(() => {
    const id = window.setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (Number.isFinite(oldestNew) && n - oldestNew > REMIND_MS && n - lastRing.current > REMIND_MS) {
        lastRing.current = n;
        announce("normal");
      }
      setFresh((old) => {
        if (old.size === 0) return old;
        const m = new Map([...old].filter(([, at]) => n - at < FRESH_MS));
        return m.size === old.size ? old : m;
      });
    }, 15_000);
    return () => window.clearInterval(id);
  }, [oldestNew]);

  // Keep the screen awake while the tablet shows orders.
  useEffect(() => {
    if (!started) return;
    let lock: { release: () => Promise<void> } | null = null;
    const ask = async () => {
      try {
        const wl = (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
        if (wl && document.visibilityState === "visible") lock = await wl.request("screen");
      } catch {
        // not allowed: the tablet's own sleep setting applies
      }
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      document.removeEventListener("visibilitychange", ask);
      void lock?.release().catch(() => undefined);
    };
  }, [started]);

  // While this screen is open, it rings for new orders itself: no second alert.
  useEffect(
    () => answerPhone((kind) => kind === "screen_order" && document.visibilityState === "visible"),
    [],
  );

  // ── Taps ───────────────────────────────────────────────────────────────────

  const move = useCallback(
    async (order: ScreenOrder, to: ScreenStatus) => {
      const screenId = data?.screen?.id;
      if (!screenId) return;
      stopAlert();
      setBusy((b) => new Set(b).add(order.id));
      window.setTimeout(
        () =>
          setBusy((b) => {
            const n = new Set(b);
            n.delete(order.id);
            return n;
          }),
        TAP_GAP_MS,
      );
      // The whole order, also the part "hide after" took off the card: that was made before.
      const whole = allOrders.find((o) => o.id === order.id) ?? order;
      // Shown at once and kept on the tablet; the server catches up.
      queueTap({ order_id: order.id, screen_id: screenId, status: to, at: Date.now(), items: countsOf(whole) });
      setTaps(queuedTaps());
      validFrom.current = loadNo.current + 1; // checks from before this tap are old
      if (await flush()) void load();
      else toast("Saved on this tablet. It will be sent when the internet is back.");
    },
    [data, allOrders, flush, load],
  );

  function begin() {
    unlockAlertSound();
    setStarted(true);
    const el = document.documentElement as HTMLElement & { requestFullscreen?: () => Promise<void> };
    void el.requestFullscreen?.().catch(() => undefined);
  }

  function pickTablet(id: string) {
    tabletRef.current = id;
    validFrom.current = loadNo.current + 1;
    setTablet(id);
    seen.current = null;
    try {
      localStorage.setItem(TABLET_KEY, id);
    } catch {
      // private window
    }
    setLoading(true);
    void load();
  }

  function signOut() {
    const back = signInPath();
    clearScreenCache();
    logout();
    router.replace(back);
  }

  // ── Drawing ────────────────────────────────────────────────────────────────

  const byStatus = (s: ScreenStatus) => {
    const list = orders.filter((o) => o.status === s);
    // Oldest first, except Ready: the newest ready on top.
    return s === "ready"
      ? list.sort((a, b) => Date.parse(b.ready_at ?? "") - Date.parse(a.ready_at ?? ""))
      : list.sort((a, b) => Date.parse(a.created_at ?? "") - Date.parse(b.created_at ?? ""));
  };

  if (loading && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="size-10 animate-spin text-primary" />
      </div>
    );
  }

  if (!data?.screen) {
    return (
      <NotOnATablet
        isManager={isManager}
        who={user ? `${user.full_name || user.username} · ${roleLabel(user.role)}` : null}
        problem={problem}
        onCheck={load}
        onButton={isManager ? () => router.push("/dashboard/settings/tablets") : signOut}
      />
    );
  }

  const counts = Object.fromEntries(COLUMNS.map((c) => [c.key, byStatus(c.key).length])) as Record<ScreenStatus, number>;

  return (
    <div className="flex min-h-screen flex-col" onPointerDown={stopAlert}>
      {/* Top bar */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center gap-3 bg-background/95 px-4 py-3 backdrop-blur">
        <ChefHatIcon className="size-8 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl leading-tight font-bold">{data.screen.name}</h1>
          {hideMs > 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("New orders show for {time}", {
                time: hideMs < 60_000 ? t("{n} seconds", { n: hideMs / 1000 }) : t("{n} min", { n: hideMs / 60_000 }),
              })}
            </p>
          ) : null}
          <p className="flex items-center gap-1.5 text-sm font-medium">
            {online ? (
              <>
                <span className={cn("size-2.5 rounded-full", live ? "bg-success" : "bg-amber-500")} />
                <span className="text-muted-foreground">{live ? "Live" : "Checking every few seconds"}</span>
              </>
            ) : (
              <span className="flex items-center gap-1.5 text-destructive">
                <WifiOffIcon className="size-4" /> No internet. Orders are saved; they update when it is back.
              </span>
            )}
            {taps.length > 0 ? (
              <span className="text-amber-700">· {t("{n} taps waiting to send", { n: taps.length })}</span>
            ) : null}
          </p>
        </div>
        <p className="hidden text-3xl font-bold tabular-nums sm:block">
          {new Date(now).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
        </p>
        {isManager && data.screens.length > 1 ? (
          <select
            value={tablet ?? data.screen.id}
            onChange={(e) => pickTablet(e.target.value)}
            aria-label="Choose a tablet"
            className="h-11 rounded-xl bg-muted px-3 text-base font-semibold">
            {data.screens.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        ) : null}
        <Button variant="secondary" size="lg" onClick={() => setMenuOpen(true)} aria-label="Tablet settings">
          <SlidersHorizontalIcon />
        </Button>
      </header>

      {/* Tabs on narrow screens */}
      <nav className="flex gap-2 px-4 pb-2 lg:hidden">
        {COLUMNS.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => setTab(c.key)}
            className={cn(
              "flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl text-base font-bold",
              tab === c.key ? "bg-primary text-primary-foreground" : "bg-card text-foreground",
            )}>
            {c.title}
            <span className="rounded-full bg-black/10 px-2 text-sm tabular-nums">{counts[c.key]}</span>
          </button>
        ))}
      </nav>

      {/* Three lists side by side on a tablet */}
      <main className="grid flex-1 gap-4 px-4 pb-6 lg:grid-cols-3">
        {COLUMNS.map((c) => {
          const list = byStatus(c.key);
          return (
            <section key={c.key} className={cn("min-w-0", tab !== c.key && "hidden lg:block")}>
              <h2 className="mb-3 hidden items-center gap-2 text-xl font-bold lg:flex">
                {c.key === "ready" ? <CheckCircle2Icon className="size-6 text-success" /> : null}
                {c.title}
                <span className="rounded-full bg-card px-2.5 text-base tabular-nums">{counts[c.key]}</span>
              </h2>
              {list.length === 0 ? (
                <p className="rounded-card bg-card/60 px-4 py-10 text-center text-lg text-muted-foreground">{c.empty}</p>
              ) : (
                <ul className="space-y-4">
                  {list.map((o) => (
                    <OrderCard
                      key={o.id}
                      order={o}
                      now={now}
                      fresh={fresh.has(o.id)}
                      busy={busy.has(o.id)}
                      onMove={(to) => void move(o, to)}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </main>

      {/* First tap: lets the tablet ring, stay awake and fill the screen. */}
      {!started ? (
        <button
          type="button"
          onClick={begin}
          className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-background/90 p-6 text-center backdrop-blur">
          <BellRingIcon className="size-20 text-primary" />
          <span className="text-3xl font-bold">Tap to start</span>
          <span className="max-w-md text-lg text-muted-foreground">
            The tablet then rings for every new order and stays awake.
          </span>
        </button>
      ) : null}

      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tablet settings</DialogTitle>
            <DialogDescription>{data.screen.name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center gap-4 rounded-2xl bg-muted/50 px-4 py-3">
              <BellIcon className="size-5 text-primary" />
              <span className="flex-1 font-semibold">Bell for new orders</span>
              <Switch
                checked={sound}
                onCheckedChange={(on) => {
                  setAlertPrefs({ sound: on });
                  setSound(on);
                  if (on) announce("normal");
                }}
                aria-label="Bell for new orders"
              />
            </label>
            {phone.state !== "not-possible" ? (
              <label className="flex cursor-pointer items-center gap-4 rounded-2xl bg-muted/50 px-4 py-3">
                <BellRingIcon className="size-5 text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">Alerts when the app is closed</span>
                  <span className="block text-sm text-muted-foreground">
                    {phone.state === "blocked"
                      ? "Alerts are blocked. Allow notifications for this site in the tablet's settings."
                      : phone.state === "iphone-home-screen"
                        ? "On iPad: tap Share, then “Add to Home Screen”, and open it from there."
                        : "New orders still reach this tablet if the page is closed."}
                  </span>
                </span>
                <Switch
                  checked={phone.state === "on"}
                  disabled={phone.busy || phone.state === "blocked" || phone.state === "iphone-home-screen"}
                  onCheckedChange={(on) => void (on ? phone.turnOn() : phone.turnOff())}
                  aria-label="Alerts when the app is closed"
                />
              </label>
            ) : null}
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-muted/50 px-4 py-3">
              <span className="font-semibold">Language</span>
              <LanguageSwitch />
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <Button variant="secondary" onClick={() => void load()}>
                <RefreshCwIcon /> Check now
              </Button>
              <Button variant="secondary" onClick={begin}>
                <MonitorSmartphoneIcon /> Full screen
              </Button>
              <Button variant="destructive" className="ml-auto" onClick={signOut}>
                <LogOutIcon /> Sign out
              </Button>
            </div>
            {user ? <p className="text-sm text-muted-foreground">{t("Signed in: {name}", { name: user.full_name || user.username })}</p> : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Signed in, but on no tablet section yet. Says who is signed in (a shared
 * tablet has several apps) and checks again by itself, so the orders appear
 * as soon as the owner puts this person on a tablet.
 */
function NotOnATablet({
  isManager,
  who,
  problem,
  onCheck,
  onButton,
}: {
  isManager: boolean;
  who: string | null;
  problem: string | null;
  onCheck: () => unknown;
  onButton: () => void;
}) {
  useEffect(() => {
    const id = window.setInterval(onCheck, 15_000);
    return () => window.clearInterval(id);
  }, [onCheck]);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <MonitorSmartphoneIcon className="size-16 text-primary" />
      <h1 className="text-2xl font-bold">This tablet is not set up yet</h1>
      {who ? (
        <p className="text-lg font-medium text-foreground">{t("Signed in: {name}", { name: who })}</p>
      ) : null}
      {problem ? (
        <p role="alert" className="max-w-md text-lg font-medium text-destructive">
          {problem}
        </p>
      ) : null}
      <p className="max-w-md text-lg text-muted-foreground">
        {isManager
          ? "Make a tablet section first: Settings → Order tablets."
          : "Ask your manager to put you on a tablet section: Settings → Order tablets. Your orders show here by themselves."}
      </p>
      <div className="flex gap-2">
        <Button size="lg" onClick={onCheck}>
          <RefreshCwIcon /> Check again
        </Button>
        <Button size="lg" variant="secondary" onClick={onButton}>
          {isManager ? "Order tablets" : "Sign out"}
        </Button>
      </div>
    </div>
  );
}
