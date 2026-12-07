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
