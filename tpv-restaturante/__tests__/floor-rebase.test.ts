import { describe, expect, it } from 'vitest';
import { rebaseFloorSnapshot } from '../lib/floor-rebase';

const table = (name: string, status: string) => ({
  id: 't1', name, status,
});

describe('rebaseFloorSnapshot', () => {
  it('merges independent table and order field changes', () => {
    const base = {
      tables: [table('Mesa 1', 'libre')],
      orders: { o1: { id: 'o1', items: [{ id: 'i1', qty: 1 }], employeeName: 'Ana' } },
      zones: [],
      background: null,
    };
    const local = {
      ...base,
      tables: [table('Mesa 1', 'ocupada')],
      orders: { o1: { ...base.orders.o1, items: [{ id: 'i1', qty: 2 }] } },
    };
    const remote = {
      ...base,
      tables: [table('Terraza 1', 'libre')],
      orders: { o1: { ...base.orders.o1, employeeName: 'Luis' } },
      vectorClock: { server: 3 },
      updatedAt: 300,
    };

    const result = rebaseFloorSnapshot(base, local, remote);

    expect(result).toEqual({
      ok: true,
      floor: {
        tables: [table('Terraza 1', 'ocupada')],
        orders: {
          o1: { id: 'o1', items: [{ id: 'i1', qty: 2 }], employeeName: 'Luis' },
        },
        zones: [],
        background: null,
      },
    });
  });

  it('reports a conflict when both sides change the same field differently', () => {
    const base = { tables: [table('Mesa 1', 'libre')], orders: {} };
    const local = { ...base, tables: [table('Mesa 1', 'ocupada')] };
    const remote = { ...base, tables: [table('Mesa 1', 'cuenta')] };

    expect(rebaseFloorSnapshot(base, local, remote)).toEqual({
      ok: false,
      reason: 'tables.t1: edición concurrente',
    });
  });

  it('reports a conflict when a concurrent deletion overlaps a local edit', () => {
    const base = { tables: [table('Mesa 1', 'libre')], orders: {} };
    const local = { ...base, tables: [table('Mesa 1', 'ocupada')] };
    const remote = { tables: [], orders: {} };

    expect(rebaseFloorSnapshot(base, local, remote)).toEqual({
      ok: false,
      reason: 'tables.t1: edición concurrente',
    });
  });
});
