import { readFileSync } from 'node:fs';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import {
  autoOrderSettings,
  buffetRounds,
  buffetWaste,
  clockinCorrections,
  productBatches,
  productModifiers,
  productStock,
  sales,
  shiftObjectives,
  supplierPriceHistory,
} from '../../db/schema';

const productStockMigration = readFileSync(
  'db/migrations/0013_tenant_scoped_product_stock_fk.sql',
  'utf8',
);

describe('tenant-scoped primary keys', () => {
  it('uses tenant and sale id as the sales primary key', () => {
    const primaryKeys = getTableConfig(sales).primaryKeys;
    expect(primaryKeys.map(({ columns }) => columns.map(({ name }) => name)))
      .toContainEqual(['tenant_id', 'id']);
  });

  it('uses tenant, location, and product as the product stock primary key', () => {
    const primaryKeys = getTableConfig(productStock).primaryKeys;
    expect(primaryKeys.map(({ columns }) => columns.map(({ name }) => name)))
      .toContainEqual(['tenant_id', 'location', 'product_id']);
  });

  it('scopes product stock references to the same tenant as the product', () => {
    const foreignKeys = getTableConfig(productStock).foreignKeys;
    const productTenantKey = foreignKeys.find(({ reference }) => reference().name === 'product_stock_tenant_product_fkey');

    expect(productTenantKey).toBeDefined();
    expect(productTenantKey?.reference().columns.map(({ name }) => name))
      .toEqual(['product_id', 'tenant_id']);
    expect(productTenantKey?.reference().foreignColumns.map(({ name }) => name))
      .toEqual(['id', 'tenant_id']);
  });

  it('checks existing stock ownership before replacing the product foreign key', () => {
    const ownershipCheck = productStockMigration.indexOf('DO $$');
    const foreignKeyReplacement = productStockMigration.indexOf('DROP CONSTRAINT "product_stock_product_id_fkey"');

    expect(ownershipCheck).toBeGreaterThanOrEqual(0);
    expect(foreignKeyReplacement).toBeGreaterThan(ownershipCheck);
    expect(productStockMigration).toContain('AND p."tenant_id" = ps."tenant_id"');
    expect(productStockMigration).toContain('WHERE p."id" IS NULL');
    expect(productStockMigration).toContain('RAISE EXCEPTION');
    expect(productStockMigration).toContain('FOREIGN KEY ("product_id","tenant_id")');
  });

  it('includes tenant in the product modifier association primary key', () => {
    const primaryKeys = getTableConfig(productModifiers).primaryKeys;
    expect(primaryKeys.map(({ columns }) => columns.map(({ name }) => name)))
      .toContainEqual(['tenant_id', 'group_id', 'product_id']);
  });

  it('uses tenant and setting key for auto-order settings', () => {
    const primaryKeys = getTableConfig(autoOrderSettings).primaryKeys;
    expect(primaryKeys.map(({ columns }) => columns.map(({ name }) => name)))
      .toContainEqual(['tenant_id', 'key']);
  });

  it('declares tenant ownership for legacy operational tables', () => {
    for (const table of [
      clockinCorrections,
      shiftObjectives,
      supplierPriceHistory,
      buffetRounds,
      buffetWaste,
      productBatches,
    ]) {
      expect(getTableConfig(table).columns.map(({ name }) => name)).toContain('tenant_id');
    }
  });
});
