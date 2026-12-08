import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockExecute = vi.hoisted(() => vi.fn());

vi.mock('@/lib/drizzle', () => ({
  getDb: () => ({ execute: mockExecute }),
}));

beforeEach(() => {
  mockExecute.mockReset().mockResolvedValue({ rows: [] });
});

describe('GET /api/health', () => {
  it('returns 200 when the database check succeeds', async () => {
    const { GET } = await import('../../app/api/health/route');
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: 'ok',
      checks: { database: 'ok' },
    });
  });

  it('logs only safe error labels and returns a generic database status', async () => {
    const error = Object.assign(new Error('connection string contains a secret'), {
      code: 'ECONNREFUSED',
      host: 'private-db.example',
    });
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockExecute.mockRejectedValue(error);

    const { GET } = await import('../../app/api/health/route');
    const response = await GET();
    const responseBody = await response.text();

    expect(response.status).toBe(503);
    expect(responseBody).toContain('"database":"unavailable"');
    expect(responseBody).not.toContain('secret');
    expect(responseBody).not.toContain('ECONNREFUSED');
    expect(logError).toHaveBeenCalledWith('[Health] Database check failed', {
      name: 'Error',
      code: 'ECONNREFUSED',
    });
    expect(JSON.stringify(logError.mock.calls)).not.toContain('private-db.example');
    expect(JSON.stringify(logError.mock.calls)).not.toContain('secret');
  });
});
