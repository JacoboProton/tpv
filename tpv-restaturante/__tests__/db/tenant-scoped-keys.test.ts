import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { productStock, sales } from '../../db/schema';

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
});
