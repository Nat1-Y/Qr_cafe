import { pgTable, uuid, varchar, text, integer, timestamp } from "drizzle-orm/pg-core";
import { businesses } from "./businesses.table";

// How a business looks once its people sign in: its logo. (The `color`
// column is kept for old rows but no longer used: since 2026-11-14 every
// business wears NYT Software Solutions' colours, only the logo changes.)
// Nothing here = the platform's own look.
//
// Kept out of `businesses` so listing businesses never drags the logo bytes
// along. The logo is stored like branch_images: base64 of a picture that the
// browser already shrank, served with long caching keyed by logo_updated_at.
export const businessBranding = pgTable("business_branding", {
  business_id: uuid("business_id")
    .primaryKey()
    .references(() => businesses.id, { onDelete: "cascade" }),
  // "#rrggbb", lower case. Null = platform colour.
  brand_color: varchar("brand_color", { length: 7 }),
  logo_mime: varchar("logo_mime", { length: 40 }),
  logo_data: text("logo_data"),
  logo_bytes: integer("logo_bytes"),
  logo_updated_at: timestamp("logo_updated_at"),
  updated_at: timestamp("updated_at").defaultNow().notNull(),
});
