import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPublicPath } from '../proxy';
import { req } from './helpers/request';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('proxy public routes', () => {
  it('keeps waitlist and KDS audit endpoints behind authenticated proxy handling', async () => {
    expect(await isPublicPath(req('http://localhost/api/waitlist'))).toBe(false);
    expect(await isPublicPath(req('http://localhost/api/waitlist/'))).toBe(false);
    expect(await isPublicPath(req('http://localhost/api/kds/audit'))).toBe(false);
  });

  it('only bypasses auth for the intended KDS pairing flows', async () => {
    expect(await isPublicPath(req('http://localhost/api/kds?deviceId=device-1'))).toBe(true);
    expect(await isPublicPath(req('http://localhost/api/kds?deviceId='))).toBe(false);
    expect(await isPublicPath(req('http://localhost/api/kds'))).toBe(false);
    expect(await isPublicPath(req('http://localhost/api/kds', {
      method: 'POST',
      body: { action: 'verify', code: 'ABC123', deviceId: 'device-1' },
    }))).toBe(true);
    expect(await isPublicPath(req('http://localhost/api/kds', {
      method: 'POST',
      body: { action: 'generate' },
    }))).toBe(false);
  });

  it('only exposes the rate-limit reset route in E2E test mode', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    expect(await isPublicPath(req('http://localhost/api/test/reset-rate-limits'))).toBe(false);

    vi.stubEnv('TPV_E2E_TEST', 'true');
    expect(await isPublicPath(req('http://localhost/api/test/reset-rate-limits'))).toBe(true);
    expect(await isPublicPath(req('http://localhost/api/test/reset-rate-limits/other'))).toBe(false);
  });
});
