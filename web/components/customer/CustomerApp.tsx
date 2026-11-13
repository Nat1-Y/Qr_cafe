"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { I18nProvider, stageLabelKey, useI18n, type MessageKey } from "@/lib/customer/i18n";
import { guestApi, GuestApiError } from "@/lib/customer/api";
import { readJSON, removeKey, storageKeys, writeJSON } from "@/lib/customer/storage";
import { useGuestOrders } from "@/lib/customer/use-guest-orders";
import type { GuestTable, Landing, Menu, MenuChange, MenuItem, OrderLineInput, PaymentOption, PublicInfo } from "@/lib/customer/types";
import { addToCart, cartCount, cartTotal, setLineQuantity, type CartLine } from "@/lib/ordering/cart";
import { LiveRegion, MenuSkeleton, OfflineBanner, WelcomeSkeleton } from "./bits";
import { CartBar } from "./CartBar";
import { PaymentScreen } from "./PaymentScreen";
import { BrokenQr, LoadError, Welcome } from "./Welcome";
import { useGuestBrand } from "./GuestBrand";

// Sheets and dialogs load on first use, keeping the first paint small.
const ItemSheet = dynamic(() => import("./ItemSheet"), { ssr: false });
const ChangesDialog = dynamic(() => import("./ChangesDialog"), { ssr: false });
// The menu, the order check and the tracker load right after the first screen.
const MenuScreen = dynamic(() => import("./MenuScreen").then((m) => m.MenuScreen), { loading: () => <MenuSkeleton /> });
const ReviewScreen = dynamic(() => import("./ReviewScreen").then((m) => m.ReviewScreen), { loading: () => <MenuSkeleton /> });
const OrdersView = dynamic(() => import("./OrdersView").then((m) => m.OrdersView), { loading: () => <MenuSkeleton /> });

/**
 * The guest's whole visit, one screen at a time:
 *   tables  "Which table are you at?"  (step 1)
 *   menu    "What would you like?"     (step 2)
 *   review  "Check your order"         (step 3)
 *   orders  "Thank you!" + progress, Order more / Call a waiter / Ask for the bill
 */
type View = "tables" | "menu" | "review" | "orders";

interface GuestAppProps {
  /** The café's QR token. */
  token: string;
  /** Café info and tables fetched on the server, so the first paint needs no JS. */
  initialInfo?: PublicInfo | null;
  /** The server already knows the code is unknown or replaced. */
  initialBroken?: boolean;
  /** Pre-picked table, from an old per-table card. */
  initialTableId?: string | null;
}
type Phase = "loading" | "ready" | "broken" | "error";

interface Pending {
  id: string;
  signature: string;
}

function newId(): string {
  const c: Crypto = globalThis.crypto;
  // randomUUID only exists in secure contexts (https/localhost); a phone on
  // http://192.168.x.x during testing gets the RFC 4122 v4 fallback.
  if (typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Android/iOS back closes the open sheet instead of leaving the page: opening
 * pushes a history entry, back pops it and closes.
 */
function useBackToClose(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);
  useEffect(() => {
    if (!open) return;
    const marker = { sheet: Date.now() };
    window.history.pushState(marker, "");
    const onPop = () => closeRef.current();
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      if (window.history.state && (window.history.state as { sheet?: number }).sheet === marker.sheet) {
        window.history.back();
      }
    };
  }, [open]);
}

function GuestApp({ token, initialInfo, initialBroken, initialTableId }: GuestAppProps) {
  const { t, lang } = useI18n();
  const { setTheme } = useTheme();

  // With server-rendered info the first screen paints straight from HTML;
  // the guest session is started in the background right after.
  const [phase, setPhase] = useState<Phase>(initialBroken ? "broken" : initialInfo ? "ready" : "loading");
  const [landing, setLanding] = useState<Landing | null>(
    initialInfo ? { ...initialInfo, session: { token: "", expires_at: "" } } : null,
  );
  // The business's colour (the server already put it in the first HTML; this
  // covers a page that had to fetch its info itself).
  useGuestBrand(landing?.cafe.brand_color ?? null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [menuFailed, setMenuFailed] = useState(false);
  const [viewChoice, setViewChoice] = useState<View | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [tableId, setTableId] = useState<string | null>(initialTableId ?? null);
  const [tableNotice, setTableNotice] = useState<string | null>(null);
  const pickerReturn = useRef<View>("menu");
  // True when the table screen was opened on top of another screen (so
  // picking a table goes back to it instead of stacking a new one).
  const pickerPushed = useRef(false);
  // The screen on show, for marking the first history entry (see go()).
  const viewRef = useRef<View>("tables");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [restored, setRestored] = useState(false);
  const [orderNote, setOrderNote] = useState("");
  const [itemSheet, setItemSheet] = useState<{ item: MenuItem; drink: boolean; groupName: string } | null>(null);
  const [changes, setChanges] = useState<MenuChange[] | null>(null);
  const [sending, setSending] = useState(false);
  const sendLock = useRef(false);
  // The "Try again" toast action re-runs the latest send().
  const retrySend = useRef<() => void>(() => {});
  const [celebrate, setCelebrate] = useState<{ id: string; kind: "sent" | "added" | "paid" } | null>(null);
  // Pay-first: opening the payment page, confirming on return, or stuck.
  const [paying, setPaying] = useState<{ phase: "opening" | "confirming" | "waiting" | "help"; intentId: string } | null>(null);
  const [payNotice, setPayNotice] = useState<string | null>(null);
  const confirmStarted = useRef(false);
  const [payInstructions, setPayInstructions] = useState<string | null>(null);
  const [payOptions, setPayOptions] = useState<PaymentOption[]>([]);
  const [assistSent, setAssistSent] = useState<"call_waiter" | "request_bill" | null>(null);
  const [assistBusy, setAssistBusy] = useState(false);
  const [announce, setAnnounce] = useState("");

  const session = landing?.session.token || null;
  const { orders, loaded: ordersLoaded, sessionEnded, lastChange, upsert } = useGuestOrders(token, session);
  const table = useMemo<GuestTable | null>(
    () => (tableId ? (landing?.tables.find((x) => x.id === tableId) ?? null) : null),
    [landing, tableId],
  );

  // Guests follow their phone's light/dark setting unless they've picked one.
  useEffect(() => {
    try {
      if (!window.localStorage.getItem("theme")) setTheme("system");
    } catch {
      // storage blocked — stay on the default
    }
  }, [setTheme]);

  // After the first paint (which matches the server's), bring back this
  // phone's table and unsent items. A table from an old card wins, and the
  // ?table= is dropped from the address so a reload uses what we saved.
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (initialTableId) {
        writeJSON(storageKeys.table(token), initialTableId);
        const url = new URL(window.location.href);
        url.searchParams.delete("table");
        // No state of our own: Next.js fills in its router state and syncs the URL.
        window.history.replaceState(null, "", url.toString());
      } else {
        setTableId(readJSON<string | null>(storageKeys.table(token), null));
      }
      setLines(readJSON<CartLine[]>(storageKeys.cart(token), []));
      setRestored(true);
    }, 0);
    return () => window.clearTimeout(id);
  }, [token, initialTableId]);

  useEffect(() => {
    if (restored) writeJSON(storageKeys.cart(token), lines);
  }, [token, lines, restored]);

  // A remembered table that's gone (removed, or hidden by the owner) is forgotten.
  useEffect(() => {
    if (!landing || !tableId || landing.tables.some((x) => x.id === tableId)) return;
    const id = window.setTimeout(() => {
      setTableId(null);
      removeKey(storageKeys.table(token));
    }, 0);
    return () => window.clearTimeout(id);
  }, [landing, tableId, token]);

  // The phone's Back button steps back through the screens instead of leaving.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const v = (e.state as { guestView?: View } | null)?.guestView;
      setViewChoice(v ?? null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = useCallback((next: View, opts: { replace?: boolean } = {}) => {
    const current = (window.history.state as { guestView?: View } | null) ?? {};
    // The first screen has no history entry of ours yet: mark it, so Back
    // from the next screen returns to it.
    if (!current.guestView && !opts.replace) window.history.replaceState({ ...current, guestView: viewRef.current }, "");
    const state = { ...((window.history.state as object | null) ?? {}), guestView: next };
    if (opts.replace) window.history.replaceState(state, "");
    else window.history.pushState(state, "");
    setViewChoice(next);
    window.scrollTo({ top: 0 });
  }, []);

  const loadMenu = useCallback(async () => {
    try {
      const m = await guestApi.menu(token);
      setMenu(m);
      setMenuFailed(false);
    } catch {
      setMenuFailed(true);
    }
  }, [token]);

  const load = useCallback(async () => {
    try {
      const saved = readJSON<string | null>(storageKeys.session(token), null);
      const l = await guestApi.landing(token, saved);
      writeJSON(storageKeys.session(token), l.session.token);
      setLanding(l);
      setPhase("ready");
      void loadMenu();
    } catch (err) {
      setPhase(err instanceof GuestApiError && err.status === 404 ? "broken" : "error");
    }
  }, [token, loadMenu]);

  useEffect(() => {
    if (initialBroken) return;
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load, initialBroken]);

  // Status changes are announced for screen readers ("Order 12: Being prepared").
  const liveMessage = useMemo(() => {
    if (!lastChange) return announce;
    const stage = t(stageLabelKey(lastChange.stage));
    return t("liveStatus", {
      n: lastChange.orderNumber ?? "",
      stage: lastChange.paid && lastChange.stage === "served" ? `${stage} · ${t("paid")}` : stage,
    });
  }, [lastChange, announce, t]);

  const canOrder = Boolean(landing?.ordering.open);
  const count = cartCount(lines);
  const total = cartTotal(lines);
  const qtyById = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of lines) m.set(l.menu_item_id, (m.get(l.menu_item_id) ?? 0) + l.quantity);
    return m;
  }, [lines]);

  let view: View = viewChoice ?? (orders.length > 0 ? "orders" : canOrder && table ? "menu" : browsing ? "menu" : "tables");
  if (!table && (view === "review" || (view === "menu" && canOrder))) view = "tables";
  if (view === "orders" && orders.length === 0) view = canOrder && table ? "menu" : "tables";
  // A returning guest: wait for their orders instead of flashing the menu first.
  const settling = viewChoice == null && restored && table != null && (!session || !ordersLoaded);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useBackToClose(itemSheet != null, () => setItemSheet(null));

  const pickTable = useCallback(
    (picked: GuestTable) => {
      setTableId(picked.id);
      writeJSON(storageKeys.table(token), picked.id);
      setTableNotice(null);
      if (pickerPushed.current) {
        pickerPushed.current = false;
        window.history.back();
      } else {
        go(pickerReturn.current);
      }
    },
    [token, go],
  );

  const changeTable = useCallback(
    (from: View) => {
      pickerReturn.current = from === "tables" ? "menu" : from;
      pickerPushed.current = true;
      go("tables");
    },
    [go],
  );

  /** The table can't take orders any more: ask again, kindly. */
  const askForTableAgain = useCallback(() => {
    setTableId(null);
    removeKey(storageKeys.table(token));
    setTableNotice(t("tableAgain"));
    pickerReturn.current = lines.length > 0 ? "review" : "menu";
    pickerPushed.current = view !== "tables";
    go("tables");
  }, [token, t, lines.length, view, go]);

  // Read through a ref so the add/less handlers stay stable and the menu
  // cards don't all re-render on every tap.
  const qtyRef = useRef(qtyById);
  useEffect(() => {
    qtyRef.current = qtyById;
  }, [qtyById]);

  const addItem = useCallback(
    (item: MenuItem, quantity: number, note: string) => {
      setLines((prev) =>
        addToCart(prev, { menu_item_id: item.id, name: item.name, unit_price: item.price ?? 0, main_category: "" }, quantity, note),
      );
      setAnnounce(t("addedLive", { name: item.name, count: (qtyRef.current.get(item.id) ?? 0) + quantity }));
    },
    [t],
  );

  /** One less of an item: from the plain line first, else the most recent one. */
  const lessItem = useCallback((item: MenuItem) => {
    setLines((prev) => {
      const mine = prev.filter((l) => l.menu_item_id === item.id);
      const line = mine.find((l) => !l.note) ?? mine[mine.length - 1];
      return line ? setLineQuantity(prev, line.key, line.quantity - 1) : prev;
    });
  }, []);

  const errorText = useCallback(
    (err: unknown): string => {
      if (!(err instanceof GuestApiError)) return t("errGeneric");
      if (err.isNetwork) return t("errNetwork");
      const byStatus: Partial<Record<number, MessageKey>> = {
        401: "errSession",
        403: "errClosed",
        429: "errSlowDown",
      };
      const key = byStatus[err.status];
      if (key) return t(key);
      // Server copy is plain English; in Amharic use our own words.
      if (err.status === 400) return lang === "en" && err.message ? err.message : t("errInput");
      return lang === "en" && err.message ? err.message : t("errGeneric");
    },
    [t, lang],
  );

  /** Apply a "menu changed" diff to the order: drop what's gone, re-price the rest. */
  const applyChanges = useCallback((list: MenuChange[]) => {
    setLines((prev) =>
      prev.flatMap((l) => {
        const c = list.find((x) => x.menu_item_id === l.menu_item_id);
        if (!c) return [l];
        if (c.reason === "price_changed" && c.price != null) return [{ ...l, unit_price: c.price }];
        return [];
      }),
    );
  }, []);

  // More items for an order this guest already sent to the same table go onto
  // that order (one bill, "ITEMS ADDED" tickets); otherwise it's a new order.
  // (Not when guests pay first: every paid checkout is its own order.)
  const payFirst = Boolean(landing?.options.pay_first);
  const openOrder = useMemo(
    () => (table && !payFirst ? (orders.find((o) => o.can_add_items && o.table_number === table.number) ?? null) : null),
    [orders, table, payFirst],
  );

  /**
   * Back from the payment page (or reopened while paying): ask the café
   * whether the payment went through. Paid → the order is in; cancelled or
   * failed → nothing was ordered and the dishes are still in the basket.
   */
  const confirmCheckout = useCallback(
    async (intentId: string) => {
      if (!session) return;
      setPaying({ phase: "confirming", intentId });
      const deadline = Date.now() + 45_000;
      for (;;) {
        try {
          const st = await guestApi.checkoutStatus(token, session, intentId);
          if (st.status === "succeeded") {
            removeKey(storageKeys.checkout(token));
            if (!st.order) {
              setPaying({ phase: "help", intentId });
              return;
            }
            upsert(st.order);
            setCelebrate({ id: st.order.id, kind: "paid" });
            setPayInstructions(null);
            setAnnounce(`${t("thanksTitle")} ${t("yourNumber")}: ${st.order.order_number ?? ""}`);
            removeKey(storageKeys.pending(token));
            setLines([]);
            setOrderNote("");
            setPaying(null);
            go("orders", { replace: true });
            return;
          }
          if (st.status === "cancelled" || st.status === "failed" || st.status === "expired") {
            removeKey(storageKeys.checkout(token));
            setPaying(null);
            setPayNotice(t(st.status === "cancelled" ? "paymentCancelled" : st.status === "failed" ? "paymentFailed" : "paymentExpired"));
            go("review", { replace: true });
            return;
          }
        } catch (err) {
          if (err instanceof GuestApiError && (err.status === 404 || err.status === 401)) {
            removeKey(storageKeys.checkout(token));
            setPaying(null);
            return;
          }
        }
        if (Date.now() > deadline) {
          setPaying({ phase: "waiting", intentId });
          return;
        }
        await new Promise((r) => window.setTimeout(r, 1500));
      }
    },
    [session, token, upsert, t, go],
  );

  // Once the session is known: a payment returning (?checkout=…) or one left open.
  useEffect(() => {
    if (!session || !restored || confirmStarted.current) return;
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get("checkout");
    const intentId = fromUrl || readJSON<string | null>(storageKeys.checkout(token), null);
    if (!intentId) return;
    confirmStarted.current = true;
    if (fromUrl) {
      url.searchParams.delete("checkout");
      window.history.replaceState(null, "", url.toString());
    }
    const id = window.setTimeout(() => void confirmCheckout(intentId), 0);
    return () => window.clearTimeout(id);
  }, [session, restored, token, confirmCheckout]);

  const send = useCallback(async () => {
    if (!landing || !session || !table || lines.length === 0 || sendLock.current) return;
    sendLock.current = true;
    setSending(true);

    const items: OrderLineInput[] = lines.map((l) => ({
      menu_item_id: l.menu_item_id,
      quantity: l.quantity,
      ...(l.note ? { note: l.note } : {}),
      ...(landing.options.show_prices ? { seen_price: l.unit_price } : {}),
    }));
    const note = openOrder ? "" : orderNote.trim();
    // Same order to the same place → same idempotency key, even across a
    // reload, so a retry after a dropped response can never send it twice.
    const signature = JSON.stringify({ items, note, table: table.id, target: openOrder?.id ?? null });
    const prior = readJSON<Pending | null>(storageKeys.pending(token), null);
    const pending: Pending = prior && prior.signature === signature ? prior : { id: newId(), signature };
    writeJSON(storageKeys.pending(token), pending);

    if (payFirst) {
      try {
        const started = await guestApi.startCheckout(token, session, {
          client_order_id: pending.id,
          table_id: table.id,
          items,
          ...(note ? { order_note: note } : {}),
          return_url: `${window.location.origin}/c/${encodeURIComponent(token)}`,
        });
        writeJSON(storageKeys.checkout(token), started.intent_id);
        setPayNotice(null);
        if (started.checkout_url && started.status !== "succeeded") {
          setPaying({ phase: "opening", intentId: started.intent_id });
          window.location.href = started.checkout_url;
        } else {
          void confirmCheckout(started.intent_id);
        }
      } catch (err) {
        if (err instanceof GuestApiError && err.code === "menu_changed" && err.changes) {
          applyChanges(err.changes);
          setChanges(err.changes);
          void loadMenu();
        } else if (err instanceof GuestApiError && err.code === "table_unavailable") {
          askForTableAgain();
        } else {
          toast.error(errorText(err));
          if (err instanceof GuestApiError && (err.status === 401 || err.status === 403)) void load();
        }
      } finally {
        sendLock.current = false;
        setSending(false);
      }
      return;
    }

    const placeNew = async (clientOrderId: string) => {
      const result = await guestApi.placeOrder(token, session, {
        client_order_id: clientOrderId,
        table_id: table.id,
        items,
        ...(note ? { order_note: note } : {}),
      });
      upsert(result.order);
      setCelebrate({ id: result.order.id, kind: "sent" });
      // Counter instructions are ours to word (and translate); others come from the provider.
      const auto = result.payment.auto;
      setPayInstructions(auto && auto.provider !== "counter" ? auto.instructions : null);
      setPayOptions(result.payment.options);
      setAnnounce(`${t("thanksTitle")} ${t("yourNumber")}: ${result.order.order_number ?? ""}`);
      if (auto?.checkout_url) window.location.href = auto.checkout_url;
    };

    try {
      if (openOrder) {
        try {
          const { order } = await guestApi.addItems(token, session, openOrder.id, { addition_id: pending.id, items });
          upsert(order);
          setCelebrate({ id: order.id, kind: "added" });
          setPayInstructions(null);
          setAnnounce(t("addedTitle"));
        } catch (err) {
          // That order closed in the meantime (paid or served): send these as a new one.
          if (err instanceof GuestApiError && err.status === 409 && err.code !== "menu_changed") await placeNew(newId());
          else throw err;
        }
      } else {
        await placeNew(pending.id);
      }
      removeKey(storageKeys.pending(token));
      setLines([]);
      setOrderNote("");
      go("orders", { replace: true });
    } catch (err) {
      if (err instanceof GuestApiError && err.code === "menu_changed" && err.changes) {
        applyChanges(err.changes);
        setChanges(err.changes);
        void loadMenu();
      } else if (err instanceof GuestApiError && err.code === "table_unavailable") {
        askForTableAgain();
      } else if (err instanceof GuestApiError && err.code === "pay_first") {
        // The café switched to paying first while this page was open.
        toast(t("payFirstNote"));
        void load();
      } else {
        const retry = err instanceof GuestApiError && (err.isNetwork || err.status >= 500);
        toast.error(errorText(err), retry ? { action: { label: t("tryAgain"), onClick: () => retrySend.current() } } : undefined);
        if (err instanceof GuestApiError && (err.status === 401 || err.status === 403)) void load();
      }
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  }, [landing, session, table, lines, openOrder, payFirst, orderNote, token, upsert, t, go, applyChanges, loadMenu, askForTableAgain, errorText, load, confirmCheckout]);

  useEffect(() => {
    retrySend.current = () => void send();
  }, [send]);

  const assist = useCallback(
    async (type: "call_waiter" | "request_bill") => {
      if (!session || !table) return;
      setAssistBusy(true);
      try {
        await guestApi.assist(token, session, type, table.id);
        setAssistSent(type);
      } catch (err) {
        // Over the limit means we already told them — say so, don't scold.
        if (err instanceof GuestApiError && err.status === 429) setAssistSent(type);
        else if (err instanceof GuestApiError && err.code === "table_unavailable") askForTableAgain();
        else toast.error(errorText(err));
      } finally {
        setAssistBusy(false);
        window.setTimeout(() => setAssistSent(null), 60_000);
      }
    },
    [session, table, token, askForTableAgain, errorText],
  );

  const pay = useCallback(
    async (order: { id: string }, provider: string) => {
      if (!session) return;
      try {
        const r = await guestApi.startPayment(token, session, order.id, provider);
        if (r.checkout_url) window.location.href = r.checkout_url;
        else if (r.instructions) toast(r.instructions);
      } catch (err) {
        toast.error(errorText(err));
      }
    },
    [session, token, errorText],
  );

  if (phase === "broken") return <BrokenQr />;
  if (phase === "error") return <LoadError message={t("errNetwork")} onRetry={() => void load()} />;
  if (phase === "loading" || !landing) return <WelcomeSkeleton />;
  if (sessionEnded) return <LoadError message={t("errSession")} onRetry={() => window.location.reload()} />;
  if (paying) {
    return (
      <div className="min-h-dvh bg-background text-[0.9375rem] antialiased">
        <PaymentScreen
          phase={paying.phase}
          intentId={paying.intentId}
          onRetry={() => void confirmCheckout(paying.intentId)}
          onDone={() => {
            setPaying(null);
            go("menu", { replace: true });
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background text-[0.9375rem] antialiased">
      <OfflineBanner />
      <LiveRegion message={liveMessage} />

      {settling ? <MenuSkeleton /> : null}

      {!settling && view === "tables" ? (
        <Welcome
          landing={landing}
          pickedTableId={tableId}
          notice={tableNotice}
          onPick={pickTable}
          onBrowse={() => {
            setBrowsing(true);
            go("menu");
          }}
        />
      ) : null}

      {!settling && view === "menu" ? (
        menu ? (
          <MenuScreen
            landing={landing}
            menu={menu}
            table={canOrder ? table : null}
            canOrder={canOrder && table != null}
            qtyById={qtyById}
            onChangeTable={() => changeTable("menu")}
            onOpenItem={(item, drink, groupName) => setItemSheet({ item, drink, groupName })}
            onAdd={(item) => addItem(item, 1, "")}
            onLess={lessItem}
            bottomSpace={count > 0}
          />
        ) : menuFailed ? (
          <LoadError message={t("menuLoadError")} onRetry={() => void loadMenu()} />
        ) : (
          <MenuSkeleton />
        )
      ) : null}

      {!settling && view === "menu" && canOrder && table ? (
        <CartBar count={count} total={total} showPrice={landing.options.show_prices} onOpen={() => go("review")} />
      ) : null}

      {!settling && view === "review" && table ? (
        <ReviewScreen
          landing={landing}
          table={table}
          lines={lines}
          total={total}
          orderNote={orderNote}
          canAddNote={openOrder == null}
          onOrderNote={setOrderNote}
          onQty={(key, qty) => setLines((p) => setLineQuantity(p, key, qty))}
          onBack={() => window.history.back()}
          onChangeTable={() => changeTable("review")}
          onSend={() => void send()}
          sending={sending}
          payFirst={payFirst}
          notice={payNotice}
        />
      ) : null}

      {!settling && view === "orders" ? (
        <OrdersView
          landing={landing}
          table={table}
          orders={orders}
          celebrate={celebrate}
          payInstructions={payInstructions}
          payOptions={payOptions}
          onPay={(o, p) => void pay(o, p)}
          onOrderMore={() => {
            setCelebrate(null);
            go(table ? "menu" : "tables");
          }}
          onAssist={(type) => void assist(type)}
          assistSent={assistSent}
          assistBusy={assistBusy}
        />
      ) : null}

      {itemSheet ? (
        <ItemSheet
          key={itemSheet.item.id}
          item={itemSheet.item}
          drink={itemSheet.drink}
          groupName={itemSheet.groupName}
          open
          onOpenChange={(o) => !o && setItemSheet(null)}
          allowNotes={landing.options.allow_notes}
          showPrice={landing.options.show_prices}
          canOrder={canOrder && table != null}
          onAdd={(qty, note) => {
            addItem(itemSheet.item, qty, note);
            setItemSheet(null);
          }}
        />
      ) : null}

      {changes ? <ChangesDialog changes={changes} onDone={() => setChanges(null)} /> : null}
    </div>
  );
}

export function CustomerApp(props: GuestAppProps) {
  return (
    <I18nProvider>
      <GuestApp {...props} />
    </I18nProvider>
  );
}
