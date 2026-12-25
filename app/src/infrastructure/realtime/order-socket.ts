// Real-time order channel for the desktop app.
//
// While the app is online, this keeps an active socket.io connection to the
// backend's `/orders` namespace. The connection authenticates with the device's
// enrollment token, so the backend places it in its branch room and pushes only
// this branch's new orders (see backend OrdersGateway). The cashier dashboard
// subscribes via subscribeNewOrder() to react the instant a waiter creates an
// order — no more 3s polling lag.
//
// Connection lifecycle follows the browser's own online/offline events (an
// instant, trustworthy signal); socket.io's built-in reconnection/backoff
// rides out anything short of that (bad wifi, high latency, a slow backend)
// without us tearing the connection down.

import { io, type Socket } from "socket.io-client";
import { API_BASE_URL } from "@/infrastructure/api/http-client";
import { getDeviceToken, getDeviceEnrollment } from "@/shared/utils/deviceToken";
import { getSessionUser } from "@/shared/utils/sessionUser";
import { syncEngine } from "@/infrastructure/sync/sync-engine";

type OrderHandler = (order: any) => void;
type NewOrderHandler = OrderHandler;
type ItemsAddedHandler = (payload: { order: any; addition: any }) => void;
export type QrEvent =
  | { type: "assist_request"; payload: { request?: any } }
  | { type: "assist_dismissed"; payload: { id?: string } }
  | { type: "qr_test_ticket"; payload: { section?: string } };
type QrEventHandler = (event: QrEvent) => void;

/** Derive the server origin (no /api prefix, no path) for the socket URL. */
const deriveOrigin = (base: string): string => {
  try {
    return new URL(base).origin;
  } catch {
    if (base) return base.replace(/\/api\/?$/, "").replace(/\/+$/, "");
    if (typeof window !== "undefined") return window.location.origin;
    return "";
  }
};

class OrderSocketManager {
  private socket: Socket | null = null;
  private started = false;
  private readonly handlers = new Set<NewOrderHandler>();
  private readonly updateHandlers = new Set<OrderHandler>();
  private readonly itemsAddedHandlers = new Set<ItemsAddedHandler>();
  private readonly qrHandlers = new Set<QrEventHandler>();
  private readonly requestPaperHandlers = new Set<(payload: unknown) => void>();

  /**
   * Begin tracking connectivity so the socket connects/reconnects as it comes
   * back. Hard-offline (`navigator.onLine === false`) is the only thing that
   * tears the socket down explicitly — it's an instant, trustworthy signal.
   * `syncEngine`'s derived online flag is coarser (debounced against flaky
   * health probes) and is used only as an opportunistic "try reconnecting"
   * nudge after every sync cycle, never as a disconnect trigger: on a bad but
   * not dead connection we'd rather let socket.io's own reconnection backoff
   * (already configured below) ride it out than repeatedly kill and restart
   * the connection out from under it.
   */
  private ensureStarted() {
    if (this.started) return;
    this.started = true;
    syncEngine.subscribe(() => {
      this.connect();
    });
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => this.connect());
      window.addEventListener("offline", () => this.disconnect());
    }
  }

  /**
   * Auth payload for the gateway. A device-enrolled POS authenticates with its
   * token (the backend resolves it to the device's branch). For clients the
   * token alone can't scope — owner/business accounts have no single branch
   * (branch_id is null) — we also send an explicit branchId fallback: the branch
   * the device is enrolled to, or the user's own pinned branch. The gateway
   * prefers the token and only uses branchId when the token doesn't resolve.
   */
  private buildAuth(): { deviceToken?: string; branchId?: string } | null {
    const token = getDeviceToken();
    const branchId =
      getDeviceEnrollment()?.branchId ||
      (getSessionUser()?.branch_id as string | undefined) ||
      undefined;
    if (!token && !branchId) return null;
    return {
      ...(token ? { deviceToken: token } : {}),
      ...(branchId ? { branchId } : {}),
    };
  }

  private connect() {
    const auth = this.buildAuth();
    // Without a device token or a branch the backend can't scope us to a branch.
    if (!auth) return;

    if (this.socket) {
      (this.socket.auth as any) = auth;
      if (!this.socket.connected) this.socket.connect();
      return;
    }

    const origin = deriveOrigin(API_BASE_URL);
    if (!origin) return;

    const socket = io(`${origin}/orders`, {
      auth,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    const dispatch = <T>(handlers: Set<(payload: T) => void>, payload: T) => {
      handlers.forEach((handler) => {
        try {
          handler(payload);
        } catch {
          /* a misbehaving subscriber shouldn't break the others */
        }
      });
    };

    socket.on("new_order", (payload: any) => {
      dispatch(this.handlers, payload?.order ?? payload);
    });

    // An existing order changed server-side — e.g. a web cashier confirmed or
    // settled its payment. Carries the full updated order so subscribers can
    // persist it locally and reflect the new status instantly.
    socket.on("order_updated", (payload: any) => {
      dispatch(this.updateHandlers, payload?.order ?? payload);
    });

    // Items were added to an existing order — e.g. a waiter added another
    // round from the web portal. Carries the updated order plus the addition
    // record itself, so the cashier printing engine can print just what was
    // added instantly instead of waiting for the next catch-up pull.
    socket.on("order_items_added", (payload: any) => {
      dispatch(this.itemsAddedHandlers, payload);
    });

    // QR ordering: guest "Call waiter" / "Ask for the bill", a staff member
    // clearing one, and the owner's "Print a test QR ticket".
    socket.on("assist_request", (payload: any) => {
      dispatch(this.qrHandlers, { type: "assist_request", payload });
    });
    socket.on("assist_dismissed", (payload: any) => {
      dispatch(this.qrHandlers, { type: "assist_dismissed", payload });
    });
    socket.on("qr_test_ticket", (payload: any) => {
      dispatch(this.qrHandlers, { type: "qr_test_ticket", payload });
    });

    // A paper for an item or purchase request waits for one of the tills.
    socket.on("request_paper", (payload: any) => {
      dispatch(this.requestPaperHandlers, payload);
    });

    this.socket = socket;
  }

  private disconnect() {
    this.socket?.disconnect();
  }

  /**
   * Subscribe to new-order pushes for this device's branch. Returns an
   * unsubscribe function. The connection stays open after unsubscribe so other
   * subscribers (and reconnects) keep working.
   */
  subscribeNewOrder(handler: NewOrderHandler): () => void {
    this.handlers.add(handler);
    this.ensureStarted();
    this.connect();
    return () => {
      this.handlers.delete(handler);
    };
  }

  /**
   * Subscribe to updates of existing orders (e.g. a payment confirmed/settled on
   * the web cashier) for this device's branch. Returns an unsubscribe function.
   */
  subscribeOrderUpdated(handler: OrderHandler): () => void {
    this.updateHandlers.add(handler);
    this.ensureStarted();
    this.connect();
    return () => {
      this.updateHandlers.delete(handler);
    };
  }

  /**
   * Subscribe to item-addition events for this device's branch. Returns an
   * unsubscribe function.
   */
  subscribeItemsAdded(handler: ItemsAddedHandler): () => void {
    this.itemsAddedHandlers.add(handler);
    this.ensureStarted();
    this.connect();
    return () => {
      this.itemsAddedHandlers.delete(handler);
    };
  }

  /** Subscribe to QR-ordering events (assist requests, test tickets). */
  subscribeQrEvents(handler: QrEventHandler): () => void {
    this.qrHandlers.add(handler);
    this.ensureStarted();
    this.connect();
    return () => {
      this.qrHandlers.delete(handler);
    };
  }

  /** A request paper is waiting on the server (see useRequestPapers). */
  subscribeRequestPaper(handler: () => void): () => void {
    this.requestPaperHandlers.add(handler);
    this.ensureStarted();
    this.connect();
    return () => {
      this.requestPaperHandlers.delete(handler);
    };
  }

  isConnected(): boolean {
    return !!this.socket?.connected;
  }

  /** Explicit hard teardown — call on logout so a signed-out session stops
   * receiving another branch's order events. */
  stop(): void {
    this.disconnect();
  }
}

export const orderSocket = new OrderSocketManager();
export default orderSocket;
