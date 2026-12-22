import { describe, expect, it } from "vitest";
import {
  cleanStorekeeperPages,
  storekeeperPageOf,
  storekeeperPagesFromMeta,
} from "../lib/shared/role-rules";

describe("a storekeeper's pages", () => {
  it("someone with nothing saved has all five", () => {
    expect(storekeeperPagesFromMeta(null)).toEqual(["stores", "sold", "items", "purchase", "history"]);
    expect(storekeeperPagesFromMeta({ store_location_ids: ["x"] })).toHaveLength(5);
  });

  it("keeps only what the owner picked, in the usual order", () => {
    expect(storekeeperPagesFromMeta({ storekeeper_pages: ["history", "sold", "nope", "sold"] })).toEqual([
      "sold",
      "history",
    ]);
    expect(cleanStorekeeperPages("sold")).toEqual([]);
  });

  it("knows which page an address belongs to", () => {
    expect(storekeeperPageOf("/dashboard/store/locations")).toBe("stores");
    expect(storekeeperPageOf("/dashboard/store/sold")).toBe("sold");
    expect(storekeeperPageOf("/dashboard/requests/items/new")).toBe("items");
    expect(storekeeperPageOf("/dashboard/requests/purchase")).toBe("purchase");
    expect(storekeeperPageOf("/dashboard/requests/history")).toBe("history");
    expect(storekeeperPageOf("/dashboard/profile")).toBeNull();
  });
});
