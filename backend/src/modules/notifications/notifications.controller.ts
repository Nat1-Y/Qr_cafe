import { Body, Controller, Get, Post, UnauthorizedException } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { getTenant } from "../../common/tenant/tenant-context";
import { WebPushService } from "../web-push/web-push.service";
import { NotificationsService } from "./notifications.service";

/** The signed-in person (never a till without a sign-in). */
function me(): string {
  const t = getTenant();
  if (!t?.signedIn || !t.userId) throw new UnauthorizedException("Please sign in to see your alerts.");
  return t.userId;
}

// The bell in the web app: every signed-in person sees only their own alerts.
@ApiTags("notifications")
@Controller("notifications")
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly phones: WebPushService,
  ) {}

  @ApiOperation({ summary: "My newest alerts and how many are not read" })
  @Get()
  async list() {
    return { status: "success", data: await this.notifications.list(me()) };
  }

  @ApiOperation({ summary: "Mark my alerts as read (send ids, or nothing for all)" })
  @Post("read")
  async read(@Body() body: { ids?: string[] } | null) {
    await this.notifications.markRead(me(), body?.ids);
    return { status: "success" };
  }

  // ── This phone: alerts while the web app is closed ────────────────────

  @ApiOperation({ summary: "The public key a browser needs to turn on phone alerts" })
  @Get("phone-key")
  async phoneKey() {
    me();
    return { status: "success", data: { key: await this.phones.publicKey() } };
  }

  @ApiOperation({ summary: "Turn on phone alerts for this browser" })
  @Post("phones")
  async addPhone(@Body() body: unknown) {
    await this.phones.save(me(), body);
    return { status: "success" };
  }

  @ApiOperation({ summary: "Turn off phone alerts for this browser" })
  @Post("phones/remove")
  async removePhone(@Body() body: { endpoint?: unknown } | null) {
    await this.phones.remove(me(), body?.endpoint);
    return { status: "success" };
  }

  @ApiOperation({ summary: "Send a test alert to this browser" })
  @Post("phones/test")
  async testPhone(@Body() body: { endpoint?: unknown } | null) {
    await this.phones.test(me(), body?.endpoint);
    return { status: "success" };
  }
}
