import { beforeEach, describe, expect, it, vi } from 'vitest';
import { req } from '../helpers/request';

const mockInsert = vi.hoisted(() => vi.fn());
const mockSelect = vi.hoisted(() => vi.fn());
const mockRateLimit = vi.hoisted(() => vi.fn(async () => ({ allowed: true, remaining: 19, reset: 0 })));
const mockRbac = vi.hoisted(() => ({
  authorized: true,
  employee: { id: 'e1', role: 'admin', tenantId: 'default' },
}));

vi.mock('@/lib/drizzle', () => ({
  getDb: () => ({ insert: mockInsert, select: mockSelect }),
}));
vi.mock('@/lib/rbac', () => ({ requireRole: () => async () => mockRbac }));
vi.mock('@/lib/tenant', () => ({ getTenantId: () => 'default' }));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mockRateLimit }));
vi.mock('@/lib/fiskaly', () => ({ registerSaleInFiskaly: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  mockRbac.authorized = true;
});

describe('POST /api/verifactu', () => {
  it('rejects invalid sale timestamps before inserting a counter', async () => {
    const { POST } = await import('../../app/api/verifactu/route');
    const response = await POST(req('http://localhost/api/verifactu', {
      method: 'POST',
      body: { saleId: 's1', sale: { closedAt: 'NaN', total: 11 } },
    }));

    expect(response.status).toBe(400);
    expect(mockSelect).not.toHaveBeenCalled();
    expect(mockInsert).not.toHaveBeenCalled();
  });
});
