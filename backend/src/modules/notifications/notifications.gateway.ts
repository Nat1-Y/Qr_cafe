import { Logger } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from "@nestjs/websockets";
import { Namespace, Socket } from "socket.io";
import { DevicesService } from "../devices/devices.service";

/** A signed-in person's private room on the /notifications namespace. */
export function userRoom(userId: string) {
  return `user:${userId}`;
}

/**
 * Live push for the bell in the web app. A browser opens a socket on
 * `/notifications` with its sign-in token (handshake.auth.token) and joins
 * its own room only, so nobody hears someone else's alerts. When the socket
 * is down, the web app asks GET /notifications now and then instead.
 */
@WebSocketGateway({ namespace: "/notifications", cors: { origin: "*" } })
export class NotificationsGateway implements OnGatewayConnection {
  private readonly logger = new Logger(NotificationsGateway.name);

  @WebSocketServer()
  server!: Namespace;

  constructor(
    private readonly jwt: JwtService,
    private readonly devices: DevicesService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const auth = (client.handshake.auth ?? {}) as Record<string, unknown>;
      const header = client.handshake.headers["authorization"];
      const raw =
        (typeof auth.token === "string" && auth.token) ||
        (typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : "");
      if (!raw) throw new Error("no token");
      const claims = this.jwt.verify(raw) as {
        sub?: string;
        role?: string;
        branch_id?: string | null;
        device_id?: string;
      };
      if (!claims?.sub) throw new Error("no user");
      // A waiter's long sign-in stops working once they are turned off.
      if (
        claims.device_id &&
        !(await this.devices.staffStillOn(claims.sub, claims.role ?? null, claims.branch_id ?? null))
      ) {
        throw new Error("turned off");
      }
      client.data.userId = claims.sub;
      await client.join(userRoom(claims.sub));
    } catch {
      client.disconnect(true);
    }
  }

  /** Send one alert to one person's open screens. */
  toUser(userId: string, notification: unknown) {
    if (!this.server) return;
    try {
      this.server.to(userRoom(userId)).emit("notification", { notification });
    } catch (err) {
      this.logger.warn(`Alert push failed: ${(err as Error)?.message}`);
    }
  }

  /** Tell a person's other screens that alerts were read. */
  readOnOtherScreens(userId: string, ids: string[] | "all") {
    if (!this.server) return;
    this.server.to(userRoom(userId)).emit("notifications_read", { ids });
  }
}
