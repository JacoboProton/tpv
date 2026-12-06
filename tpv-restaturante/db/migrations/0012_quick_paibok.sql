ALTER TABLE "auto_order_settings" ADD COLUMN IF NOT EXISTS "tenant_id" text DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "buffet_rounds" ADD COLUMN IF NOT EXISTS "tenant_id" text DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "buffet_waste" ADD COLUMN IF NOT EXISTS "tenant_id" text DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "clockin_corrections" ADD COLUMN IF NOT EXISTS "tenant_id" text DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "product_batches" ADD COLUMN IF NOT EXISTS "tenant_id" text DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "shift_objectives" ADD COLUMN IF NOT EXISTS "tenant_id" text DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "supplier_price_history" ADD COLUMN IF NOT EXISTS "tenant_id" text DEFAULT 'default';--> statement-breakpoint
UPDATE "auto_order_settings" SET "tenant_id" = 'default' WHERE "tenant_id" IS NULL;--> statement-breakpoint
UPDATE "buffet_rounds" SET "tenant_id" = 'default' WHERE "tenant_id" IS NULL;--> statement-breakpoint
UPDATE "buffet_waste" SET "tenant_id" = 'default' WHERE "tenant_id" IS NULL;--> statement-breakpoint
UPDATE "clockin_corrections" SET "tenant_id" = 'default' WHERE "tenant_id" IS NULL;--> statement-breakpoint
UPDATE "product_batches" SET "tenant_id" = 'default' WHERE "tenant_id" IS NULL;--> statement-breakpoint
UPDATE "shift_objectives" SET "tenant_id" = 'default' WHERE "tenant_id" IS NULL;--> statement-breakpoint
UPDATE "supplier_price_history" SET "tenant_id" = 'default' WHERE "tenant_id" IS NULL;--> statement-breakpoint
ALTER TABLE "auto_order_settings" ALTER COLUMN "tenant_id" SET DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "buffet_rounds" ALTER COLUMN "tenant_id" SET DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "buffet_waste" ALTER COLUMN "tenant_id" SET DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "clockin_corrections" ALTER COLUMN "tenant_id" SET DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "product_batches" ALTER COLUMN "tenant_id" SET DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "shift_objectives" ALTER COLUMN "tenant_id" SET DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "supplier_price_history" ALTER COLUMN "tenant_id" SET DEFAULT 'default';--> statement-breakpoint
ALTER TABLE "auto_order_settings" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "buffet_rounds" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "buffet_waste" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "clockin_corrections" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "product_batches" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "shift_objectives" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_price_history" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "auto_order_settings" DROP CONSTRAINT IF EXISTS "auto_order_settings_pkey";--> statement-breakpoint
ALTER TABLE "auto_order_settings" ADD CONSTRAINT "auto_order_settings_pkey" PRIMARY KEY("tenant_id","key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_buffet_rounds_tenant" ON "buffet_rounds" USING btree ("tenant_id" text_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_buffet_waste_tenant" ON "buffet_waste" USING btree ("tenant_id" text_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_clockin_corrections_tenant" ON "clockin_corrections" USING btree ("tenant_id" text_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_product_batches_tenant" ON "product_batches" USING btree ("tenant_id" text_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_shift_objectives_tenant" ON "shift_objectives" USING btree ("tenant_id" text_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_supplier_price_history_tenant" ON "supplier_price_history" USING btree ("tenant_id" text_ops);
