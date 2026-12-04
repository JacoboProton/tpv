ALTER TABLE "sales" DROP CONSTRAINT "sales_pkey";--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_pkey" PRIMARY KEY("tenant_id","id");--> statement-breakpoint
ALTER TABLE "product_stock" DROP CONSTRAINT "product_stock_pkey";
--> statement-breakpoint
ALTER TABLE "product_stock" ADD CONSTRAINT "product_stock_pkey" PRIMARY KEY("tenant_id","location","product_id");