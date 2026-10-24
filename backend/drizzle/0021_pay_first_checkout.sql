-- Pay-first QR checkout: a payment attempt can exist before its order. The
-- priced cart lives in `checkout` until the payment succeeds; then the order
-- is created and order_id filled in.
ALTER TABLE "payment_intents" ALTER COLUMN "order_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD COLUMN "checkout" jsonb;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD COLUMN "customer_session_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_customer_session_id_customer_sessions_id_fk" FOREIGN KEY ("customer_session_id") REFERENCES "public"."customer_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_intents_session_idx" ON "payment_intents" USING btree ("customer_session_id");