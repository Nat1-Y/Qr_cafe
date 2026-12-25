import { Logger } from "@nestjs/common";
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { Namespace, Socket } from "socket.io";
import { DevicesService } from "../devices/devices.service";
import { toGuestOrder } from "../../common/ordering/guest-order";
import { TelegramNotifier } from "../telegram/telegram-notifier.service";
import { StaffPushService, type AssistPush } from "../web-push/staff-push.service";

/** A QR guest's private room on the /customer namespace. */
export function guestRoom(sessionId: string) {
  return `cs:${sessionId}`;
}

/**
 * Real-time push channel for order events. Cashier/kitchen clients open a
 * socket on the `/orders` namespace and are placed into a room scoped to their
 * branch. When a waiter creates an order, OrderService calls notifyNewOrder()
 * which fans the event out only to that branch's room — so a cashier is
 * notified instantly and never sees another tenant's traffic.
 *
 * Clients authenticate the same way the REST API pins a device: a device token
 * (handshake.auth.deviceToken or the x-device-token header) is resolved to a
 * branch. Owner/admin clients without a device token may pass an explicit
 * branchId in handshake.auth.
 */
@WebSocketGateway({
  namespace: "/orders",
  cors: { origin: "*" },
})
export class OrdersGateway implements OnGatewayConnection {
  private readonly logger = new Logger(OrdersGateway.name);

  @WebSocketServer()
  server!: Namespace;

  constructor(
    private readonly devices: DevicesService,
    // Telegram alerts (staff group, kitchen groups) for the same events.
    private readonly telegram: TelegramNotifier,
    // Staff phones, also while the web app is closed.
    private readonly staffPush: StaffPushService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const auth = (client.handshake.auth ?? {}) as Record<string, unknown>;
      const token =
        (auth.deviceToken as string | undefined) ||
        (client.handshake.headers["x-device-token"] as string | undefined);

      let branchId: string | null = null;
      if (token) {
        const tenant = await this.devices.resolveToken(String(token));
        branchId = tenant?.branchId ?? null;
      }
      // A bare branchId is no credential: accepting it let anyone listen to a
      // branch's orders (guest names and phones included). Every client sends
      // its device token; the old fallback survives only behind the same
      // emergency switch as the REST API.
      if (!branchId && auth.branchId && process.env.LEGACY_UNAUTHENTICATED_TENANT === "true") {
        branchId = String(auth.branchId);
      }

      if (!branchId) {
        this.logger.warn(
          `Rejecting order socket ${client.id}: could not resolve a branch`,
        );
        client.disconnect(true);
        return;
      }

      client.data.branchId = branchId;
      await client.join(this.room(branchId));
      this.logger.log(`Order socket ${client.id} joined ${this.room(branchId)}`);
    } catch (err) {
      this.logger.error(`Order socket ${client.id} connection failed`, err);
      client.disconnect(true);
    }
  }

  /** Push a freshly created order to every client watching its branch. */
  notifyNewOrder(branchId: string | null | undefined, order: unknown) {
    if (branchId) {
      this.telegram.orderCreated(order);
      this.staffPush.orderCreated(branchId, order);
      this.staffPush.toScreens(branchId, order);
    }
    if (!branchId || !this.server) return;
    this.server.to(this.room(branchId)).emit("new_order", { order });
    this.notifyGuest(order);
  }

  /**
   * Push an updated order to every client watching its branch. Used when an
   * order changes server-side after creation — e.g. a web cashier confirms or
   * settles its payment — so a POS reading from its local DB reflects the new
   * status instantly instead of waiting for the next pull.
   */
  notifyOrderUpdated(branchId: string | null | undefined, order: unknown) {
    if (branchId) this.telegram.orderUpdated(order);
    if (!branchId || !this.server) return;
    this.server.to(this.room(branchId)).emit("order_updated", { order });
    this.notifyGuest(order);
  }

  /** A held QR order was accepted: now the kitchen and bar tablets get it. */
  notifyAccepted(branchId: string | null | undefined, order: unknown) {
    if (branchId) this.staffPush.toScreens(branchId, order);
  }

  /**
   * Every order that is new to the server in a till's sync (cancelled ones
   * and ones printed on paper too): the owner's Telegram order record.
   */
  notifyOrdersArrived(branchId: string, newOrderIds: string[]) {
    if (branchId && newOrderIds.length) this.telegram.ordersArrived(branchId, newOrderIds);
  }

  /**
   * Orders that came in from a till's sync (they send no new_order): the order
   * tablets load again, and closed ones get an alert.
   */
  notifySynced(branchId: string, newOrderIds: string[]) {
    for (const id of newOrderIds) this.staffPush.toScreens(branchId, { id });
    this.server?.to(this.room(branchId)).emit("screens_changed", {});
  }

  /**
   * Push an item-addition event to every client watching its branch — lets a
   * POS print the added items immediately instead of waiting for the next
   * catch-up pull.
   */
  notifyItemsAdded(
    branchId: string | null | undefined,
    payload: { order: unknown; addition: unknown; onPaper?: boolean },
  ) {
    if (branchId) {
      this.telegram.itemsAdded(payload);
      if (!payload.onPaper) this.staffPush.toScreens(branchId, payload.order, payload.addition);
    }
    if (!branchId || !this.server) return;
    this.server.to(this.room(branchId)).emit("order_items_added", payload);
    this.notifyGuest(payload.order);
  }

  /**
   * QR orders: also send the guest view (no staff data) to the ordering
   * guest's own session room on the /customer namespace — never a branch room.
   */
  notifyGuest(order: unknown) {
    const sessionId = (order as { customer_session_id?: string | null } | null)
      ?.customer_session_id;
    if (!sessionId) return;
    try {
      this.server.server
        ?.of("/customer")
        .to(guestRoom(sessionId))
        .emit("order_updated", {
          order: toGuestOrder(order as Record<string, unknown>),
        });
    } catch (err) {
      this.logger.warn(`Guest push failed: ${(err as Error)?.message}`);
    }
  }

  /** A guest asked for a waiter or the bill (QR ordering). */
  notifyAssist(branchId: string | null | undefined, request: unknown) {
    if (branchId) {
      this.telegram.assist(branchId, request as Parameters<TelegramNotifier["assist"]>[1]);
      this.staffPush.assist(branchId, request as AssistPush);
    }
    if (!branchId || !this.server) return;
    this.server.to(this.room(branchId)).emit("assist_request", { request });
  }

  /** Owner asked the POS to print a sample QR ticket for one section. */
  notifyTestTicket(branchId: string | null | undefined, payload: { section: string }) {
    if (!branchId || !this.server) return;
    this.server.to(this.room(branchId)).emit("qr_test_ticket", payload);
  }

  /** A request paper waits for a till's printer: the tills look at once. */
  notifyRequestPaper(branchId: string) {
    this.server?.to(this.room(branchId)).emit("request_paper", {});
  }

  /** A staff member handled an assist request — clear it on every screen. */
  notifyAssistDismissed(branchId: string | null | undefined, id: string) {
    if (!branchId || !this.server) return;
    this.server.to(this.room(branchId)).emit("assist_dismissed", { id });
  }

  private room(branchId: string) {
    return `branch:${branchId}`;
  }
}
