import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { InventoryService } from "./inventory.service";
import { RequirePermission, ForAnyStaff } from "../../common/permissions/require-permission.decorator";
import { refuseIfPageOff, refuseStorekeeper } from "../../common/permissions/storekeeper";

// Transfer routes below override the class-level "inventory" resource with
// their own "transfers" resource/permission (its own row in the roles editor,
// including its own stock-location scope), independent of general inventory
// CRUD access.
//
// Storekeepers are stopped here (not in the service) on the routes that add or
// move stock, because their requests use the same service methods to bring the
// items in.

@ApiTags("inventory")
@RequirePermission("inventory")
@Controller("inventory")
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  async getAll(
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("search") search?: string,
  ) {
    const pageNum = page ? Number(page) : 1;
    const limitNum = limit ? Number(limit) : 50;
    const result = await this.inventoryService.findAll(pageNum, limitNum, search);
    return { status: "success", data: result };
  }

  @RequirePermission("transfers")
  @Get("transfers")
  async getTransfers(
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("status") status?: string,
    @Query("search") search?: string,
  ) {
    const pageNum = page ? Number(page) : 1;
    const limitNum = limit ? Number(limit) : 10;
    const result = await this.inventoryService.findTransfers(pageNum, limitNum, {
      status,
      search,
    });
    return { status: "success", data: result };
  }

  @ApiOperation({ summary: "Get full detail for a single stock transfer" })
  @RequirePermission("transfers")
  @Get("transfers/:id")
  async getTransfer(@Param("id") id: string) {
    const transfer = await this.inventoryService.findTransferById(id);
    return { status: "success", data: { transfer } };
  }

  @ApiOperation({
    summary:
      "Branch-wide stock ledger: every deduction/addition with the balance left after each entry",
  })
  @Get("ledger")
  async getLedger(
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("movement_type") movementType?: string,
    @Query("location_id") locationId?: string,
    @Query("search") search?: string,
    @Query("date_from") dateFrom?: string,
    @Query("date_to") dateTo?: string,
  ) {
    const result = await this.inventoryService.getLedger({
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      movementType,
      locationId,
      search,
      dateFrom,
      dateTo,
    });
    return { status: "success", data: result };
  }

  @ApiOperation({
    summary: "Items sold from each store in the chosen days (storekeepers: only their own stores)",
  })
  @Get("sold")
  async getSold(
    @Query("location_id") locationId?: string,
    @Query("date_from") dateFrom?: string,
    @Query("date_to") dateTo?: string,
  ) {
    await refuseIfPageOff("sold");
    const items = await this.inventoryService.soldByStore({ locationId, dateFrom, dateTo });
    return { status: "success", data: { items } };
  }

  @ApiOperation({
    summary: "How much came into each store (item requests, transfers in, bought items)",
  })
  @Get("came-in")
  async getCameIn(@Query("date_from") dateFrom?: string, @Query("date_to") dateTo?: string) {
    const items = await this.inventoryService.cameIn({ dateFrom, dateTo });
    return { status: "success", data: { items } };
  }

  @ApiOperation({
    summary: "Store day book (owner only): was, came in, sold and left for each item in the chosen days",
  })
  @Get("day-book")
  async getDayBook(
    @Query("item_id") itemId?: string,
    @Query("location_id") locationId?: string,
    @Query("date_from") dateFrom?: string,
    @Query("date_to") dateTo?: string,
  ) {
    const data = await this.inventoryService.dayBook({ itemId, locationId, dateFrom, dateTo });
    return { status: "success", data };
  }

  // Item links (one-to-many transfer relations). Declared before ":id" so
  // "links" isn't captured as an item id.
  @ApiOperation({ summary: "List one-to-many transfer links between items" })
  @Get("links")
  async getLinks() {
    const result = await this.inventoryService.findLinks();
    return { status: "success", data: result };
  }

  @ApiOperation({ summary: "Create or update a transfer link (upserts by source item)" })
  @Post("links")
  async createLink(@Body() body: any) {
    const link = await this.inventoryService.createLink(body);
    return {
      status: "success",
      message: "Pack contents saved",
      data: { link },
    };
  }

  @Delete("links/:id")
  async deleteLink(@Param("id") id: string) {
    await this.inventoryService.deleteLink(id);
    return { status: "success", message: "Pack contents removed" };
  }

  @Post()
  async create(@Body() body: any) {
    refuseStorekeeper();
    const item = await this.inventoryService.create(body);
    return {
      status: "success",
      message: "Stock item added",
      data: { item },
    };
  }

  @ApiOperation({
    summary: "Store page New item: add an amount of an item (new or known) to one store",
  })
  @Post("store-add")
  async addToStore(@Body() body: any) {
    refuseStorekeeper();
    const { item, created } = await this.inventoryService.addToStore(body);
    return {
      status: "success",
      message: created ? "Item added" : "Amount added",
      data: { item, created },
    };
  }

  @ApiOperation({ summary: "Bulk sync inventory items" })
  @Post("sync")
  async bulkSync(@Body() body: any) {
    const data = await this.inventoryService.syncBulk(
      body.inventoryItems || body.items || [],
    );
    return {
      status: "success",
      message: "Stock items saved",
      data,
    };
  }

  @ApiOperation({
    summary: "Per-menu-item availability derived from current stock + recipes",
  })
  @ForAnyStaff()
  @Get("menu-availability")
  async menuAvailability() {
    const items = await this.inventoryService.menuAvailability();
    return { status: "success", data: { items } };
  }

  @ApiOperation({
    summary: "Owner-curated inventory items exposed to waiters, with quantity left",
  })
  @ForAnyStaff()
  @Get("waiter-visible")
  async waiterVisibleItems() {
    const items = await this.inventoryService.getWaiterVisibleItems();
    return { status: "success", data: { items } };
  }

  @Get(":id")
  async getOne(@Param("id") id: string) {
    const item = await this.inventoryService.findOne(id);
    return { status: "success", data: { item } };
  }

  @Put(":id")
  async update(@Param("id") id: string, @Body() body: any) {
    const item = await this.inventoryService.update(id, body);
    return {
      status: "success",
      message: "Stock item saved",
      data: { item },
    };
  }

  @Delete(":id")
  async delete(@Param("id") id: string) {
    await this.inventoryService.delete(id);
    return { status: "success", message: "Stock item deleted" };
  }

  @Put(":id/quantity")
  async updateQuantity(@Param("id") id: string, @Body() body: any) {
    const item = await this.inventoryService.updateQuantity(id, body);
    return {
      status: "success",
      message: "Stock amount saved",
      data: { item },
    };
  }

  @Get(":id/movements")
  async getMovements(
    @Param("id") id: string,
    @Query("locationId") locationId?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    const pageNum = page ? Number(page) : 1;
    const limitNum = limit ? Number(limit) : 20;
    const result = await this.inventoryService.getStockMovements(
      id,
      locationId || undefined,
      pageNum,
      limitNum,
    );
    return { status: "success", data: result };
  }

  @RequirePermission("transfers")
  @Post("transfers")
  async createTransfer(@Body() body: any) {
    refuseStorekeeper();
    const transfer = await this.inventoryService.createTransfer(body);
    return {
      status: "success",
      message: "Stock moved",
      data: { transfer },
    };
  }

  @RequirePermission("transfers")
  @Post("transfers/:id/receive")
  async receiveTransfer(@Param("id") id: string, @Body() body: any) {
    const transfer = await this.inventoryService.receiveTransfer(
      id,
      body,
    );
    return {
      status: "success",
      message: "Stock received",
      data: { transfer },
    };
  }

  @Post("check-availability")
  async checkAvailability(@Body() body: any) {
    const result = await this.inventoryService.checkAvailability(
      body.items || [],
    );
    return { status: "success", data: result };
  }
}
