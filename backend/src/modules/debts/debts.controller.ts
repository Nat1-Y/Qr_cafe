import { Body, Controller, Delete, Get, Param, Post, Put, Query } from "@nestjs/common";
import { ApiOperation, ApiQuery, ApiTags } from "@nestjs/swagger";
import { DebtsService } from "./debts.service";

// Debts (እዳ): people who take now and pay later. Owner only — the check is
// in DebtsService, so it holds for every route here.
@ApiTags("debts")
@Controller("debts")
export class DebtsController {
  constructor(private readonly debts: DebtsService) {}

  @ApiOperation({ summary: "Everyone in the debt list with what they owe" })
  @ApiQuery({ name: "since", required: false, description: "Count payments from this ISO time" })
  @Get()
  async list(@Query("since") since?: string) {
    return { status: "success", data: await this.debts.list(since) };
  }

  @ApiOperation({ summary: "Add a person to the debt list" })
  @Post("people")
  async createPerson(@Body() body: any) {
    const person = await this.debts.createPerson(body);
    return { status: "success", message: "Person added", data: { person } };
  }

  @ApiOperation({ summary: "One person and their history" })
  @Get("people/:id")
  async getPerson(@Param("id") id: string) {
    return { status: "success", data: await this.debts.getPerson(id) };
  }

  @ApiOperation({ summary: "Change a person's name, phone or note" })
  @Put("people/:id")
  async updatePerson(@Param("id") id: string, @Body() body: any) {
    const person = await this.debts.updatePerson(id, body);
    return { status: "success", message: "Saved", data: { person } };
  }

  @ApiOperation({ summary: "Take a person off the list (only when they owe nothing)" })
  @Delete("people/:id")
  async removePerson(@Param("id") id: string) {
    return { status: "success", message: "Removed from the list", data: await this.debts.removePerson(id) };
  }

  @ApiOperation({ summary: "Write down a debt (they took) or a payment (they paid)" })
  @Post("people/:id/entries")
  async addEntry(@Param("id") id: string, @Body() body: any) {
    const data = await this.debts.addEntry(id, body);
    return { status: "success", message: body?.kind === "payment" ? "Payment saved" : "Debt saved", data };
  }

  @ApiOperation({ summary: "Remove a line written by mistake" })
  @Delete("entries/:id")
  async removeEntry(@Param("id") id: string) {
    return { status: "success", message: "Line removed", data: await this.debts.removeEntry(id) };
  }
}
