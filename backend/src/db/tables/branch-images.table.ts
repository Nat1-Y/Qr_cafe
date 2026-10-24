import { pgTable, uuid, varchar, text, integer, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { tenantColumns } from "./_tenant";

// Pictures guests see on the QR ordering page: the café's logo and menu item
// photos. Kept out of menu_items (and its sync events) so the tills' menu
// pulls stay small; served to phones through /api/public/c/:token/... with
// long-lived caching, keyed by updated_at.
//
//   kind "logo"      → ref_id = the branch id (one logo per café)
//   kind "menu_item" → ref_id = the menu item id
export const branchImages = pgTable(
  "branch_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ...tenantColumns(),
    kind: varchar("kind", { length: 20 }).notNull(),
    ref_id: uuid("ref_id").notNull(),
    mime: varchar("mime", { length: 40 }).notNull(),
    // Base64 of the image bytes (already resized on the owner's device).
    data: text("data").notNull(),
    bytes: integer("bytes").notNull(),
    updated_at: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("branch_images_ref_idx").on(t.branch_id, t.kind, t.ref_id)],
);
