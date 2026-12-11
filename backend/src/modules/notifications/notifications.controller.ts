import { Body, Controller, Get, Post, UnauthorizedException } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { getTenant } from "../../common/tenant/tenant-context";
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
  constructor(private readonly notifications: NotificationsService) {}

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
}
