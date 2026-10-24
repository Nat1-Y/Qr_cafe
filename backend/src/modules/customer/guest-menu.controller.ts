import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Put,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { menuItems } from "../../db/tables/menu-items.table";
import { branches } from "../../db/tables/branches.table";
import { RequirePermission } from "../../common/permissions/require-permission.decorator";
import { requireBranchId } from "../../common/tenant/tenant-context";
import { MenuService } from "../menu/menu.service";
import { CustomerMenuService } from "./customer-menu.service";
import { BranchImagesService } from "./branch-images.service";
import { cleanText } from "./customer.validation";

export const DESCRIPTION_MAX = 300;

/**
 * The owner's control over the menu guests see when they scan the café's QR
 * code: photos, descriptions, what's on sale, what's hidden from guests and
 * what the café recommends. Same permission as the rest of the menu.
 */
@ApiTags("menu")
@RequirePermission("menu")
@Controller("guest-menu")
export class GuestMenuController {
  constructor(
    private readonly menu: CustomerMenuService,
    private readonly menuService: MenuService,
    private readonly images: BranchImagesService,
  ) {}

  /**
   * Every café item, grouped like the guest menu, with what guests see — and
   * the café's QR token, which the dashboard uses to show the guest photos.
   */
  @Get()
  async list() {
    const [branch] = await db
      .select({ token: branches.qr_token })
      .from(branches)
      .where(eq(branches.id, requireBranchId()))
      .limit(1);
    return { status: "success", data: { cafe_token: branch?.token ?? null, sections: await this.menu.ownerView() } };
  }

  @Patch("items/:id")
  async update(@Param("id", new ParseUUIDPipe()) id: string, @Body() body: Record<string, unknown> | null) {
    await this.requireItem(id);
    const b = body ?? {};
    const patch: Record<string, unknown> = {};
    const bool = (field: string, key: string) => {
      if (b[field] === undefined) return;
      if (typeof b[field] !== "boolean") throw new BadRequestException("Choose on or off.");
      patch[key] = b[field];
    };
    bool("is_available", "is_available");
    bool("hidden", "qr_hidden");
    bool("recommended", "qr_recommended");
    if (b.description !== undefined) {
      const text = b.description == null ? "" : cleanText(b.description);
      if (text.length > DESCRIPTION_MAX) {
        throw new BadRequestException(`Keep the description under ${DESCRIPTION_MAX} characters.`);
      }
      patch.description = text || null;
    }
    if (Object.keys(patch).length === 0) throw new BadRequestException("Nothing to change.");
    await this.menuService.update(id, patch);
    return { status: "success", data: { item: await this.menu.ownerItem(id) } };
  }

  /** Upload the item's photo: the image bytes, already resized by the dashboard. */
  @Put("items/:id/photo")
  async putPhoto(@Param("id", new ParseUUIDPipe()) id: string, @Body() body: unknown) {
    await this.requireItem(id);
    await this.images.put("menu_item", id, body);
    return { status: "success", data: { item: await this.menu.ownerItem(id) } };
  }

  @Delete("items/:id/photo")
  async deletePhoto(@Param("id", new ParseUUIDPipe()) id: string) {
    await this.requireItem(id);
    await this.images.remove("menu_item", id);
    // An older picture set on the item itself would show again; clear it too.
    const item = await this.menu.ownerItem(id);
    if (item?.legacy_image) await this.menuService.update(id, { image_url: null });
    return { status: "success", data: { item: await this.menu.ownerItem(id) } };
  }

  private async requireItem(id: string) {
    const [row] = await db
      .select({ id: menuItems.id })
      .from(menuItems)
      .where(and(eq(menuItems.id, id), eq(menuItems.branch_id, requireBranchId()), eq(menuItems.type, "cafe")))
      .limit(1);
    if (!row) throw new NotFoundException("That item isn't on the menu.");
  }
}
