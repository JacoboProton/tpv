import { NextResponse } from 'next/server';
import { isE2ETestMode, resetRateLimitsForE2E } from '@/lib/rate-limit';

export async function POST() {
  if (!isE2ETestMode()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  resetRateLimitsForE2E();
  return NextResponse.json({ ok: true });
}
