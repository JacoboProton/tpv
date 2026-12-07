ALTER TABLE "product_modifiers" DROP CONSTRAINT "product_modifiers_pkey";
--> statement-breakpoint
ALTER TABLE "product_modifiers" ADD CONSTRAINT "product_modifiers_pkey" PRIMARY KEY("tenant_id","group_id","product_id");