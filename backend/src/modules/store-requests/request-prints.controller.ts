import { Body, Controller, Get, Param, Post, Put } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { RequestPrinterService } from "./request-printer.service";
import { StoreRequestsService } from "./store-requests.service";

// Papers for item requests, purchase requests, their history and store lists.
// Who may do what is checked in the services.
@ApiTags("request-prints")
@Controller("request-prints")
export class RequestPrintsController {
  constructor(
    private readonly printer: RequestPrinterService,
    private readonly requests: StoreRequestsService,
  ) {}

  @ApiOperation({ summary: "Owner: which printer each paper comes out on, and the printers there are" })
  @Get("setup")
  async setup() {
    return { status: "success", data: await this.printer.setup() };
  }

  @ApiOperation({ summary: "Owner: pick a printer, body { kind, device_id, printer } (printer null = none); kind item also needs store_id" })
  @Put("setup")
  async save(@Body() body: any) {
    return { status: "success", message: "Saved", data: await this.printer.save(body) };
  }

  @ApiOperation({ summary: "Owner: print a test paper, body { kind, store_id for item }" })
  @Post("test")
  async test(@Body() body: any) {
    return { status: "success", data: await this.printer.test(body?.kind, body?.store_id) };
  }

  @ApiOperation({ summary: "Print one request, a list of them, or a store's items" })
  @Post()
  async print(@Body() body: any) {
    return { status: "success", data: await this.requests.print(body) };
  }

  @ApiOperation({ summary: "Owner: print items sold on the printer picked for it, body { sold }" })
  @Post("sold")
  async sold(@Body() body: any) {
    return { status: "success", data: await this.printer.printSold(body?.sold) };
  }

  @ApiOperation({ summary: "Till: the printers it has" })
  @Put("till/printers")
  async printers(@Body() body: any) {
    return { status: "success", data: await this.printer.setPrinters(body?.printers) };
  }

  @ApiOperation({ summary: "Till: take the papers waiting for it" })
  @Post("till/take")
  async take() {
    return { status: "success", data: await this.printer.take() };
  }

  @ApiOperation({ summary: "Till: this paper came out, or what went wrong" })
  @Post("till/:id")
  async finish(@Param("id") id: string, @Body() body: any) {
    return { status: "success", data: await this.printer.finish(id, body ?? {}) };
  }
}
