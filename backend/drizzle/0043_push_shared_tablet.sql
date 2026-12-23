-- One tablet can hold several people (a storekeeper and an order tablet, each
-- in their own app icon). The browser has one push address, so it may now
-- belong to more than one person: one row per address and person.
DROP INDEX IF EXISTS "web_push_devices_endpoint_idx";--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "web_push_devices_endpoint_user_idx" ON "web_push_devices" USING btree ("endpoint","user_id");
