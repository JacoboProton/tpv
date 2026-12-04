import { beforeEach, describe, expect, it, vi } from 'vitest';
import { req } from '../helpers/request';

const mockRbac = vi.hoisted(() => ({
  authorized: true,
  employee: { id: 'e1', role: 'camarero', tenantId: 'session-tenant' },
}));
const mockDbState = vi.hoisted(() => ({ insertedValues: [] as unknown[] }));

vi.mock('@/lib/rbac', () => ({ requireRole: () => async () => mockRbac }));
vi.mock('@/lib/drizzle', () => ({
  getDb: () => ({
    execute: async () => ({ rows: [{ pos: 1 }] }),
    insert: () => ({
      values: async (values: unknown) => {
        mockDbState.insertedValues.push(values);
        return [];
      },
    }),
  }),
}));

beforeEach(() => {
  mockRbac.authorized = true;
  mockRbac.employee = { id: 'e1', role: 'camarero', tenantId: 'session-tenant' };
  mockDbState.insertedValues = [];
});

describe('POST /api/waitlist tenant isolation', () => {
  it('uses the authenticated tenant rather than the request tenant header', async () => {
    const { POST } = await import('../../app/api/waitlist/route');
    const res = await POST(req('http://localhost', {
      method: 'POST',
      headers: { 'x-tenant-id': 'attacker-tenant' },
      body: { action: 'join', name: 'Cliente', pax: 2 },
    }));

    expect(res.status).toBe(200);
    expect(mockDbState.insertedValues[0]).toMatchObject({ tenantId: 'session-tenant' });
  });
});
