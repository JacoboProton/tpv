import { describe, expect, it } from 'vitest';
import { isPublicPath } from '../proxy';
import { req } from './helpers/request';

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
});
