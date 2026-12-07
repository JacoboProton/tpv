import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const executedSql: unknown[] = [];

vi.mock('@/lib/drizzle', () => ({
  getDb: () => ({
    execute: (q: unknown) => {
      executedSql.push(q);
      return Promise.resolve({ rows: [] });
    },
  }),
}));

import { backupAll } from '../lib/backup';

beforeEach(() => {
  executedSql.length = 0;
});

function toQuery(q: unknown) {
  return new PgDialect().sqlToQuery(q as SQL);
}

describe('lib/backup backupAll(tenantId)', () => {
  it('filtra las tablas con tenant_id por el tenant pasado', async () => {
    await backupAll('tenant-A');

    const statements = executedSql.map(toQuery);

    for (const identidad of ['sales', 'orders', 'products', 'employees', 'categories']) {
      const stmt = statements.find((s) => s.sql.includes(`FROM ${identidad} `));
      expect(stmt, `${identidad} debería incluirse en el backup`).toBeDefined();
      expect(stmt!.sql.toLowerCase()).toContain('where tenant_id =');
      expect(stmt!.params).toContain('tenant-A');
    }
  });

  it('incluye la tabla de backups filtrada por tenant', async () => {
    await backupAll('tenant-B');
    const stmt = toQuery(executedSql.find((q) => toQuery(q).sql.includes('FROM backups')) as unknown);
    expect(stmt.sql.toLowerCase()).toContain('where tenant_id =');
    expect(stmt.params).toContain('tenant-B');
  });

  it('incluye la fila del tenant en la tabla tenants', async () => {
    await backupAll('tenant-C');
    const stmt = toQuery(executedSql.find((q) => toQuery(q).sql.includes('FROM tenants')) as unknown);
    expect(stmt.sql.toLowerCase()).toContain('where id =');
    expect(stmt.params).toContain('tenant-C');
  });

  it('filters tenant-scoped tables whose columns were missing from the Drizzle schema', async () => {
    await backupAll('tenant-D');

    for (const table of [
      'clockin_corrections',
      'shift_objectives',
      'supplier_price_history',
      'auto_order_settings',
      'buffet_rounds',
      'buffet_waste',
      'product_batches',
    ]) {
      const query = toQuery(executedSql.find((q) => toQuery(q).sql.includes(`FROM ${table} `)) as unknown);
      expect(query.sql.toLowerCase(), table).toContain('where tenant_id =');
      expect(query.params, table).toContain('tenant-D');
    }

    const modifierRecipes = toQuery(executedSql.find((q) => toQuery(q).sql.includes('FROM modifier_recipes')) as unknown);
    expect(modifierRecipes.sql).toContain('mo.tenant_id = $1');
    expect(modifierRecipes.params).toContain('tenant-D');
  });

  it('keeps global Fiskaly configuration out of non-default tenant backups', async () => {
    await backupAll('tenant-E');
    const query = toQuery(executedSql.find((q) => toQuery(q).sql.includes('FROM fiskaly_config')) as unknown);
    expect(query.sql).toContain('WHERE false');
  });

  it('includes global Fiskaly configuration only in the default tenant backup', async () => {
    await backupAll('default');
    const query = toQuery(executedSql.find((q) => toQuery(q).sql.includes('FROM fiskaly_config')) as unknown);
    expect(query.sql).toBe('SELECT * FROM fiskaly_config');
  });

  it('orders product modifiers by their composite key columns', async () => {
    await backupAll('tenant-F');

    const query = toQuery(executedSql.find((q) => toQuery(q).sql.includes('FROM product_modifiers')) as unknown);
    expect(query.sql.toLowerCase()).toContain('order by group_id, product_id');
    expect(query.sql.toLowerCase()).toContain('where tenant_id =');
    expect(query.params).toContain('tenant-F');
  });
});
