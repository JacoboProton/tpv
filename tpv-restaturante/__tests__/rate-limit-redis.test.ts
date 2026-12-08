import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockRedis = vi.hoisted(() => ({
  incr: vi.fn(),
  expire: vi.fn(),
  ttl: vi.fn(),
}));

vi.mock('@upstash/redis', () => ({
  Redis: class {
    incr = mockRedis.incr;
    expire = mockRedis.expire;
    ttl = mockRedis.ttl;
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example.com');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  mockRedis.incr.mockReset();
  mockRedis.expire.mockReset();
  mockRedis.ttl.mockReset();
  mockRedis.incr.mockResolvedValue(1);
  mockRedis.expire.mockResolvedValue(1);
  mockRedis.ttl.mockResolvedValue(60);
});

describe('lib/rate-limit with Upstash Redis', () => {
  it('uses the shared Redis counter and propagates Redis failures instead of switching to memory', async () => {
    const { rateLimit } = await import('../lib/rate-limit');

    await expect(rateLimit('mw:203.0.113.1', 10, 60_000)).resolves.toMatchObject({
      allowed: true,
      remaining: 9,
    });
    expect(mockRedis.incr).toHaveBeenCalledWith('mw:203.0.113.1');
    expect(mockRedis.expire).toHaveBeenCalledWith('mw:203.0.113.1', 60);
    expect(mockRedis.ttl).toHaveBeenCalledWith('mw:203.0.113.1');

    mockRedis.incr.mockRejectedValueOnce(new Error('Redis unavailable'));
    await expect(rateLimit('mw:203.0.113.1', 10, 60_000)).rejects.toThrow('Redis unavailable');
  });

  it('rejects partial credentials and non-HTTPS REST URLs', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    const missingToken = await import('../lib/rate-limit');
    await expect(missingToken.rateLimit('partial-config', 1, 60_000)).rejects.toThrow(
      'Configura UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN juntos',
    );

    vi.resetModules();
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'redis://redis.example.com');
    const directRedisUrl = await import('../lib/rate-limit');
    await expect(directRedisUrl.rateLimit('unsupported-url', 1, 60_000)).rejects.toThrow(
      'UPSTASH_REDIS_REST_URL debe usar HTTPS',
    );
  });
});
