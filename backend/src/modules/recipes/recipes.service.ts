import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { eq, and, asc, inArray } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  recipes,
  recipeIngredients,
  inventoryItems,
  menuItems,
  stockLocations,
} from "../../db/schema";
import { emitCreated, emitDeleted, emitUpdated } from "../sync/sync-emit.util";
import { requireBranchId, tenantInsert } from "../../common/tenant/tenant-context";
import {
  isRecipeStrategy,
  resolveRecipeLocation,
  usableLocations,
  type LocationReason,
  type RecipeStrategy,
} from "./recipe-location";

/** One ingredient after checking: whole small units, sane waste number. */
type CleanIngredient = {
  inventory_item_id: string;
  quantity: number;
  waste_factor: string;
  is_optional: boolean;
  notes: string | null;
  display_order: number;
};

const MAX_WASTE = 9.999; // more than ~10× is always a typing mistake
const MAX_AMOUNT = 1_000_000; // 1,000 kg / 1,000 L in small units

/** Where a recipe's stock comes from, for the recipe screen. */
export type RecipeStockSource = {
  location_id: string;
  location_name: string;
  reason: LocationReason;
} | null;

@Injectable()
export class RecipesService {
  // ── reading ────────────────────────────────────────────────────────────

  private ingredientSelect() {
    return {
      id: recipeIngredients.id,
      recipe_id: recipeIngredients.recipe_id,
      inventory_item_id: recipeIngredients.inventory_item_id,
      quantity: recipeIngredients.quantity,
      waste_factor: recipeIngredients.waste_factor,
      is_optional: recipeIngredients.is_optional,
      notes: recipeIngredients.notes,
      display_order: recipeIngredients.display_order,
      name: inventoryItems.name,
      unit: inventoryItems.unit,
      base_unit: inventoryItems.base_unit,
    };
  }

  /** Ingredients for many recipes in one query, grouped by recipe. */
  private async ingredientsFor(recipeIds: string[]) {
    const byRecipe = new Map<string, any[]>();
    if (recipeIds.length === 0) return byRecipe;
    const rows = await db
      .select(this.ingredientSelect())
      .from(recipeIngredients)
      .leftJoin(inventoryItems, eq(recipeIngredients.inventory_item_id, inventoryItems.id))
      .where(
        and(
          inArray(recipeIngredients.recipe_id, recipeIds),
          eq(recipeIngredients.branch_id, requireBranchId()),
        ),
      )
      .orderBy(asc(recipeIngredients.display_order), asc(recipeIngredients.id));
    for (const row of rows) {
      const list = byRecipe.get(row.recipe_id);
      if (list) list.push(row);
      else byRecipe.set(row.recipe_id, [row]);
    }
    return byRecipe;
  }

  async findAll(menuItemId?: string) {
    const conditions = [eq(recipes.branch_id, requireBranchId())];
    if (menuItemId) {
      conditions.push(eq(recipes.menu_item_id, menuItemId));
    }

    const baseRecipes = await db
      .select()
      .from(recipes)
      .where(and(...conditions))
      .orderBy(asc(recipes.name));

    if (baseRecipes.length === 0) return [];

    const ingredients = await this.ingredientsFor(baseRecipes.map((r) => r.id));
    return baseRecipes.map((recipe) => ({
      ...recipe,
      ingredients: ingredients.get(recipe.id) ?? [],
    }));
  }

  async findById(id: string) {
    const [recipe] = await db
      .select()
      .from(recipes)
      .where(and(eq(recipes.id, id), eq(recipes.branch_id, requireBranchId())))
      .limit(1);

    if (!recipe) {
      throw new NotFoundException("We couldn't find that recipe.");
    }

    const ingredients = await this.ingredientsFor([recipe.id]);
    return { ...recipe, ingredients: ingredients.get(recipe.id) ?? [] };
  }

  async findByMenuItemId(menuItemId: string) {
    const [recipe] = await db
      .select({ id: recipes.id })
      .from(recipes)
      .where(
        and(
          eq(recipes.menu_item_id, menuItemId),
          eq(recipes.branch_id, requireBranchId()),
        ),
      )
      .limit(1);

    if (!recipe) return null;

    return this.findById(recipe.id);
  }

  /**
   * Which store location a recipe would take its stock from right now — the
   * same answer orders get. With no recipe yet, it shows where a new recipe
   * (default rule) would take from.
   */
  async stockSourceFor(
    menuItemId: string,
    recipe?: { deduct_strategy?: string | null; deduct_from_location_id?: string | null } | null,
  ): Promise<RecipeStockSource> {
    const branchId = requireBranchId();
    const [menuItem] = await db
      .select({ main_category: menuItems.main_category })
      .from(menuItems)
      .where(and(eq(menuItems.id, menuItemId), eq(menuItems.branch_id, branchId)))
      .limit(1);
    if (!menuItem) return null;
    const locations = await db
      .select()
      .from(stockLocations)
      .where(eq(stockLocations.branch_id, branchId));
    const resolved = resolveRecipeLocation(
      recipe ?? { deduct_strategy: "by_menu_category" },
      menuItem,
      locations,
    );
    if (!resolved) return null;
    return {
      location_id: resolved.location.id,
      location_name: resolved.location.name,
      reason: resolved.reason,
    };
  }

  // ── checking what was sent ─────────────────────────────────────────────

  private async cleanStrategy(payload: any, fallback?: { strategy: string; locationId: string | null }) {
    const rawStrategy = payload.deduct_strategy ?? fallback?.strategy ?? "by_menu_category";
    if (!isRecipeStrategy(rawStrategy)) {
      throw new BadRequestException("Pick where the stock comes from.");
    }
    const strategy: RecipeStrategy = rawStrategy;

    let locationId: string | null =
      payload.deduct_from_location_id !== undefined
        ? payload.deduct_from_location_id
          ? String(payload.deduct_from_location_id)
          : null
        : (fallback?.locationId ?? null);

    if (strategy !== "fixed_location") {
      locationId = null;
    } else {
      if (!locationId) {
        throw new BadRequestException("Pick the store location for this recipe.");
      }
      const rows = await db
        .select()
        .from(stockLocations)
        .where(
          and(eq(stockLocations.id, locationId), eq(stockLocations.branch_id, requireBranchId())),
        )
        .limit(1);
      if (usableLocations(rows).length === 0) {
        throw new BadRequestException(
          "We couldn't find that store location, or it is turned off. Pick another one.",
        );
      }
    }
    return { strategy, locationId };
  }

  private cleanYield(value: unknown, fallback = 1) {
    if (value === undefined || value === null || value === "") return fallback;
    const n = Math.floor(Number(value));
    if (!Number.isFinite(n) || n < 1 || n > 1000) {
      throw new BadRequestException("Servings must be a whole number from 1 to 1000.");
    }
    return n;
  }

  /**
   * Checks the ingredient list: every stock item must be in this branch,
   * amounts are whole small units (g, ml, piece) of at least 1, the same item
   * twice is added together.
   */
  private async cleanIngredients(input: unknown): Promise<CleanIngredient[]> {
    if (input === undefined || input === null) return [];
    if (!Array.isArray(input)) {
      throw new BadRequestException("The ingredient list is not right. Please try again.");
    }

    const byItem = new Map<string, CleanIngredient>();
    input.forEach((raw: any, index: number) => {
      const itemId = raw?.inventory_item_id ? String(raw.inventory_item_id) : "";
      if (!itemId) {
        throw new BadRequestException("Pick a store item for every ingredient.");
      }
      const amount = Math.round(Number(raw.quantity));
      if (!Number.isFinite(amount) || amount < 1) {
        throw new BadRequestException(
          "Each ingredient needs an amount of at least 1 (in g, ml or pieces).",
        );
      }
      if (amount > MAX_AMOUNT) {
        throw new BadRequestException("An ingredient amount is too big. Please check it.");
      }
      let waste = Number(raw.waste_factor ?? 1);
      if (!Number.isFinite(waste) || waste < 1) waste = 1;
      if (waste > MAX_WASTE) {
        throw new BadRequestException("The extra-for-waste number is too big. Use a number like 1.1.");
      }

      const existing = byItem.get(itemId);
      if (existing) {
        existing.quantity += amount;
        return;
      }
      byItem.set(itemId, {
        inventory_item_id: itemId,
        quantity: amount,
        waste_factor: waste.toFixed(3),
        is_optional: Boolean(raw.is_optional),
        notes: raw.notes ? String(raw.notes).slice(0, 500) : null,
        display_order:
          raw.display_order !== undefined && Number.isFinite(Number(raw.display_order))
            ? Number(raw.display_order)
            : index,
      });
    });

    const list = [...byItem.values()];
    if (list.length === 0) return list;

    const found = await db
      .select({ id: inventoryItems.id })
      .from(inventoryItems)
      .where(
        and(
          inArray(
            inventoryItems.id,
            list.map((i) => i.inventory_item_id),
          ),
          eq(inventoryItems.branch_id, requireBranchId()),
        ),
      );
    const known = new Set(found.map((r) => r.id));
    if (list.some((i) => !known.has(i.inventory_item_id))) {
      throw new BadRequestException(
        "One of the ingredients is not in your store any more. Remove it and pick again.",
      );
    }
    return list;
  }

  // ── writing ────────────────────────────────────────────────────────────

  async create(payload: any) {
    const menuItemId = payload.menu_item_id ? String(payload.menu_item_id) : "";
    if (!menuItemId) {
      throw new BadRequestException("Choose a menu item.");
    }

    const [menuItem] = await db
      .select()
      .from(menuItems)
      .where(and(eq(menuItems.id, menuItemId), eq(menuItems.branch_id, requireBranchId())))
      .limit(1);
    if (!menuItem) {
      throw new NotFoundException("We couldn't find that menu item.");
    }

    const existing = await this.findByMenuItemId(menuItemId);
    if (existing) {
      throw new BadRequestException("This menu item already has a recipe.");
    }

    const name = String(payload.name || menuItem.name).trim().slice(0, 200) || menuItem.name;
    const { strategy, locationId } = await this.cleanStrategy(payload);
    const yieldQty = this.cleanYield(payload.yield_quantity);
    const ingredients = await this.cleanIngredients(payload.ingredients);

    const id = await db.transaction(async (tx) => {
      const [insertedRecipe] = await tx
        .insert(recipes)
        .values({
          ...tenantInsert(),
          ...(payload.id ? { id: String(payload.id) } : {}),
          menu_item_id: menuItemId,
          name,
          yield_quantity: yieldQty,
          deduct_from_location_id: locationId,
          deduct_strategy: strategy,
          is_active: payload.is_active !== undefined ? Boolean(payload.is_active) : true,
          meta: payload.meta || {},
        })
        .returning();

      if (ingredients.length > 0) {
        await tx.insert(recipeIngredients).values(
          ingredients.map((ing) => ({
            ...tenantInsert(),
            recipe_id: insertedRecipe.id,
            ...ing,
          })),
        );
      }
      return insertedRecipe.id;
    });

    const full = await this.findById(id);
    await emitCreated(db, "recipe", "RECIPE_CREATED", full as any);
    return full;
  }

  async update(id: string, payload: any) {
    const existing = await this.findById(id);

    const { strategy, locationId } = await this.cleanStrategy(payload, {
      strategy: existing.deduct_strategy,
      locationId: existing.deduct_from_location_id,
    });
    const yieldQty = this.cleanYield(payload.yield_quantity, existing.yield_quantity);
    const ingredients =
      payload.ingredients !== undefined ? await this.cleanIngredients(payload.ingredients) : null;
    const name =
      payload.name !== undefined && String(payload.name).trim()
        ? String(payload.name).trim().slice(0, 200)
        : existing.name;

    await db.transaction(async (tx) => {
      await tx
        .update(recipes)
        .set({
          name,
          yield_quantity: yieldQty,
          deduct_from_location_id: locationId,
          deduct_strategy: strategy,
          is_active: payload.is_active !== undefined ? Boolean(payload.is_active) : existing.is_active,
          meta: payload.meta !== undefined ? payload.meta : existing.meta,
          updated_at: new Date(),
        })
        .where(and(eq(recipes.id, id), eq(recipes.branch_id, requireBranchId())));

      // The ingredient list is replaced as a whole when one is sent.
      if (ingredients) {
        await tx
          .delete(recipeIngredients)
          .where(
            and(
              eq(recipeIngredients.recipe_id, id),
              eq(recipeIngredients.branch_id, requireBranchId()),
            ),
          );
        if (ingredients.length > 0) {
          await tx.insert(recipeIngredients).values(
            ingredients.map((ing) => ({
              ...tenantInsert(),
              recipe_id: id,
              ...ing,
            })),
          );
        }
      }
    });

    const full = await this.findById(id);
    await emitUpdated(db, "recipe", "RECIPE_UPDATED", full as any);
    return full;
  }

  /**
   * Save the recipe of one menu item: makes it when there is none, replaces it
   * when there is. The menu screen uses this so it never has to know the
   * recipe id first.
   */
  async saveForMenuItem(menuItemId: string, payload: any) {
    const existing = await this.findByMenuItemId(menuItemId);
    if (existing) return this.update(existing.id, payload);
    return this.create({ ...payload, menu_item_id: menuItemId });
  }

  async delete(id: string) {
    const existing = await this.findById(id);
    await emitDeleted(db, "recipe", "RECIPE_DELETED", id);
    await db.delete(recipes).where(and(eq(recipes.id, id), eq(recipes.branch_id, requireBranchId())));
    return existing;
  }
}
