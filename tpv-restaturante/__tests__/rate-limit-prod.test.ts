import { afterEach, describe, it, expect, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('lib/rate-limit production fallback', () => {
  it('falls back to in-memory in production without Redis', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.resetModules();

    const { rateLimit } = await import('../lib/rate-limit');
    const result = await rateLimit('prod-test', 1, 1000);
    expect(result.allowed).toBe(true);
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
    expect((await rateLimit('production-with-e2e-flag', 1, 60_000)).allowed).toBe(true);
    expect(() => resetRateLimitsForE2E()).toThrow('Rate-limit reset is only available to the E2E test server');
    expect((await rateLimit('production-with-e2e-flag', 1, 60_000)).allowed).toBe(false);
  });
});