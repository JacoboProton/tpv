import { NextResponse } from 'next/server';
import { getDb } from '../../../lib/drizzle';

function safeErrorDetails(error: unknown): { name?: string; code?: string } {
  const safeLabel = (value: unknown) =>
    typeof value === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(value) ? value : undefined;
  const seen = new Set<object>();
  let current = error;
  let safeName: string | undefined;
  let safeCode: string | undefined;

  for (let depth = 0; depth < 5; depth += 1) {
    if (typeof current !== 'object' || current === null || seen.has(current)) break;
    seen.add(current);

    const details = current as { name?: unknown; code?: unknown; cause?: unknown };
    safeName ??= safeLabel(details.name);
    safeCode ??= safeLabel(details.code);
    current = details.cause;
  }

  return {
    ...(safeName ? { name: safeName } : {}),
    ...(safeCode ? { code: safeCode } : {}),
  };
}

// SIN requireRole — endpoint de health check necesario para que el
// orquestador (Render, Docker) verifique que la app responde. Revela
// solo estado de BD + uptime, ningún dato sensible. El rate limit
// global del middleware (120 req/min) aplica igualmente.
export async function GET() {
  const checks: Record<string, string> = {};
  let ok = true;

  try {
    const db = getDb();
    await db.execute('SELECT 1');
    checks.database = 'ok';
  } catch (e) {
    console.error('[Health] Database check failed', safeErrorDetails(e));
    checks.database = 'unavailable';
    ok = false;
  }

  return NextResponse.json({
    status: ok ? 'ok' : 'degraded',
    uptime: Math.floor(process.uptime()),
    timestamp: Date.now(),
    checks,
  }, { status: ok ? 200 : 503 });
}
