import { afterEach, describe, it, expect, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('lib/rate-limit production fallback', () => {
  it('fails closed in production without Redis unless the local fallback is explicitly enabled', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('REDIS_URL', 'redis://redis.example.com:6379');
    vi.resetModules();

    const { rateLimit } = await import('../lib/rate-limit');
    await expect(rateLimit('prod-test', 1, 1000)).rejects.toThrow(
      'Rate limiting en producción requiere UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN',
    );
  });

  it('allows an explicit single-replica memory fallback in production and warns that it is local', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('RATE_LIMIT_ALLOW_MEMORY_FALLBACK', 'true');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.resetModules();

    const { rateLimit } = await import('../lib/rate-limit');
    expect((await rateLimit('prod-local-test', 1, 1000)).allowed).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('usando memoria local, no compartida'));
  });

  it('works in development without Redis', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.resetModules();

    const { rateLimit } = await import('../lib/rate-limit');
    const result = await rateLimit('dev-test', 2, 60_000);
    expect(result.allowed).toBe(true);
  });

  it('resets in-memory limits only for the explicit E2E test server', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('TPV_E2E_TEST', 'true');
    vi.resetModules();

    const { rateLimit, resetRateLimitsForE2E } = await import('../lib/rate-limit');
    expect((await rateLimit('e2e-test', 1, 60_000)).allowed).toBe(true);
    expect((await rateLimit('e2e-test', 1, 60_000)).allowed).toBe(false);
    resetRateLimitsForE2E();
    expect((await rateLimit('e2e-test', 1, 60_000)).allowed).toBe(true);
  });

  it('refuses to reset limits in production even if the E2E flag is present', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('TPV_E2E_TEST', 'true');
    vi.resetModules();

    const { rateLimit, resetRateLimitsForE2E } = await import('../lib/rate-limit');
    await expect(rateLimit('production-with-e2e-flag', 1, 60_000)).rejects.toThrow(
      'Rate limiting en producción requiere UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN',
    );
    expect(() => resetRateLimitsForE2E()).toThrow('Rate-limit reset is only available to the E2E test server');
  });
});