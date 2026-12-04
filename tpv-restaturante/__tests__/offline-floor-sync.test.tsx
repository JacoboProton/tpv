import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enqueueMutation, getMutations } from '../lib/offline';
import { useOfflineSync } from '../hooks/useOfflineSync';

function OfflineSyncProbe() {
  useOfflineSync();
  return null;
}

const baseFloor = {
  tables: [{ id: 't1', name: 'Mesa 1', status: 'libre' }],
  orders: {},
  zones: [],
  background: null,
};

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('offline floor conflict handling', () => {
  it('rebases non-overlapping edits after a 409 and keeps the mutation queued', async () => {
    const localFloor = {
      ...baseFloor,
      tables: [{ id: 't1', name: 'Mesa 1', status: 'ocupada' }],
    };
    const serverFloor = {
      ...baseFloor,
      tables: [{ id: 't1', name: 'Terraza 1', status: 'libre' }],
      vectorClock: { server: 5 },
      updatedAt: 500,
    };
    enqueueMutation({
      key: '/api/floor',
      method: 'PUT',
      payload: localFloor,
      basePayload: baseFloor,
      idempotencyKey: 'floor-change',
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      if (init?.method === 'GET') return Response.json(serverFloor);
      return new Response(JSON.stringify({ error: 'Conflict — floor desactualizado' }), { status: 409 });
    });
    const root = createRoot(document.createElement('div'));

    try {
      await act(async () => { root.render(<OfflineSyncProbe />); });
      await act(async () => {
        window.dispatchEvent(new Event('online'));
        await new Promise(resolve => setTimeout(resolve, 0));
      });

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const [mutation] = getMutations();
      expect(mutation).toBeDefined();
      expect(mutation.basePayload).toEqual(serverFloor);
      expect(mutation.payload).toMatchObject({
        tables: [{ id: 't1', name: 'Terraza 1', status: 'ocupada' }],
        vectorClock: { server: 5 },
      });
      expect(mutation.nextRetryAt).toBeLessThanOrEqual(Date.now());
    } finally {
      await act(async () => { root.unmount(); });
    }
  });

  it('blocks and retains a same-field conflict for review', async () => {
    const localFloor = {
      ...baseFloor,
      tables: [{ id: 't1', name: 'Mesa 1', status: 'ocupada' }],
    };
    const serverFloor = {
      ...baseFloor,
      tables: [{ id: 't1', name: 'Mesa 1', status: 'cuenta' }],
      vectorClock: { server: 5 },
      updatedAt: 500,
    };
    enqueueMutation({
      key: '/api/floor',
      method: 'PUT',
      payload: localFloor,
      basePayload: baseFloor,
      idempotencyKey: 'floor-conflict',
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      if (init?.method === 'GET') return Response.json(serverFloor);
      return new Response(JSON.stringify({ error: 'Conflict — floor desactualizado' }), { status: 409 });
    });
    const root = createRoot(document.createElement('div'));

    try {
      await act(async () => { root.render(<OfflineSyncProbe />); });
      await act(async () => {
        window.dispatchEvent(new Event('online'));
        await new Promise(resolve => setTimeout(resolve, 0));
      });

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(getMutations()).toHaveLength(1);
      expect(getMutations()[0].blocked).toBe(true);
      expect(getMutations()[0].lastError).toContain('tables.t1');
    } finally {
      await act(async () => { root.unmount(); });
    }
  });
});
