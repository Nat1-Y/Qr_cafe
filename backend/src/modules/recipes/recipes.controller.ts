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
import { ApiTags } from "@nestjs/swagger";
import { RecipesService } from "./recipes.service";
import { AlsoReadWith, RequirePermission } from "../../common/permissions/require-permission.decorator";

@ApiTags("recipes")
@RequirePermission("menu")
@Controller("recipes")
export class RecipesController {
  constructor(private readonly recipesService: RecipesService) {}

  @AlsoReadWith("items_sold")
  @Get()
  async getAll(@Query("menu_item_id") menuItemId?: string) {
    const recipes = await this.recipesService.findAll(menuItemId);
    return {
      status: "success",
      data: { recipes, count: recipes.length },
    };
  }

  /**
   * The recipe of one menu item (or null), plus the store location its stock
   * comes from right now — the same place orders use.
   */
  @Get("menu-item/:menuItemId")
  async getByMenuItem(@Param("menuItemId") menuItemId: string) {
    const recipe = await this.recipesService.findByMenuItemId(menuItemId);
    const stock_source = await this.recipesService.stockSourceFor(menuItemId, recipe);
    return { status: "success", data: { recipe, stock_source } };
  }

  /** Make or replace the recipe of one menu item. */
  @Put("menu-item/:menuItemId")
  async saveForMenuItem(@Param("menuItemId") menuItemId: string, @Body() body: any) {
    const recipe = await this.recipesService.saveForMenuItem(menuItemId, body ?? {});
    const stock_source = await this.recipesService.stockSourceFor(menuItemId, recipe);
    return {
      status: "success",
      message: "Recipe saved",
      data: { recipe, stock_source },
    };
  }

  @Get(":id")
  async getOne(@Param("id") id: string) {
    const recipe = await this.recipesService.findById(id);
    return { status: "success", data: { recipe } };
  }

  @Post()
  async create(@Body() body: any) {
    const recipe = await this.recipesService.create(body);
    return {
      status: "success",
      message: "Recipe added",
      data: { recipe },
    };
  }

  @Put(":id")
  async update(@Param("id") id: string, @Body() body: any) {
    const recipe = await this.recipesService.update(id, body);
    return {
      status: "success",
      message: "Recipe saved",
      data: { recipe },
    };
  }

  @Delete(":id")
  async delete(@Param("id") id: string) {
    await this.recipesService.delete(id);
    return {
      status: "success",
      message: "Recipe deleted",
    };
  }
}
