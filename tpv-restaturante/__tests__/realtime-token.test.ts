// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { GET } from '../app/api/realtime/token/route';

vi.mock('@/lib/rbac', () => ({
  getSessionEmployee: vi.fn(async () => null),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('/api/realtime/token tenant authorization', () => {
  it('rejects a tenant header that is not in the public allowlist', async () => {
    vi.stubEnv('ALLOWED_PUBLIC_TENANTS', 'restaurant-a');

    const response = await GET(new NextRequest('http://localhost/api/realtime/token', {
      headers: { 'x-tenant-id': 'restaurant-victim' },
    }));

    expect(response.status).toBe(403);
  });

  it('places only the allowlisted tenant in the signed Realtime token', async () => {
    const secret = 'test-supabase-jwt-secret';
    vi.stubEnv('ALLOWED_PUBLIC_TENANTS', 'restaurant-a,restaurant-b');
    vi.stubEnv('SUPABASE_JWT_SECRET', secret);

    const response = await GET(new NextRequest('http://localhost/api/realtime/token', {
      headers: { 'x-tenant-id': 'restaurant-b' },
    }));
    expect(response.status).toBe(200);
    const body = await response.json() as { token: string };
    const { payload } = await jwtVerify(body.token, new TextEncoder().encode(secret));

    expect(payload.tenant_id).toBe('restaurant-b');
    expect(payload.role).toBe('authenticated');
    expect((payload.app_metadata as Record<string, unknown>).tenant_id).toBe('restaurant-b');
  });
});
