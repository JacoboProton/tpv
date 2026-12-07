DO $$
DECLARE
	cross_tenant_stock_count bigint;
BEGIN
	SELECT COUNT(*) INTO cross_tenant_stock_count
	FROM "product_stock" ps
	LEFT JOIN "products" p
		ON p."id" = ps."product_id"
		AND p."tenant_id" = ps."tenant_id"
	WHERE p."id" IS NULL;

	IF cross_tenant_stock_count > 0 THEN
		RAISE EXCEPTION 'Cannot add tenant-scoped product stock foreign key: % stock rows reference missing products or products owned by another tenant', cross_tenant_stock_count;
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "product_stock" DROP CONSTRAINT "product_stock_product_id_fkey";
--> statement-breakpoint
ALTER TABLE "product_stock" ADD CONSTRAINT "product_stock_tenant_product_fkey" FOREIGN KEY ("product_id","tenant_id") REFERENCES "public"."products"("id","tenant_id") ON DELETE cascade ON UPDATE no action;