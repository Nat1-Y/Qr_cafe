-- Platform-wide settings the platform admin changes from the dashboard: the
-- online payment gateways guests pay through (Chapa, EthSwitch) and the API's
-- public address for their callbacks. Secret values are stored encrypted.
CREATE TABLE IF NOT EXISTS "platform_settings" (
	"key" varchar(64) PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
