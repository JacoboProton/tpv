import { Redis } from '@upstash/redis';

interface RedisClient {
  incr: (k: string) => Promise<number>;
  expire: (k: string, s: number) => Promise<number>;
  ttl: (k: string) => Promise<number>;
}

let redis: RedisClient | null | undefined;
const isProduction = process.env.NODE_ENV === 'production';
const allowProductionMemoryFallback = process.env.RATE_LIMIT_ALLOW_MEMORY_FALLBACK === 'true';

function getRedisClient(): RedisClient | null {
  if (redis !== undefined) return redis;

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url && !token) {
    redis = null;
    return redis;
  }
  if (!url || !token) {
    throw new Error('Configura UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN juntos');
  }

  const parsedUrl = new URL(url);
  if (parsedUrl.protocol !== 'https:') {
    throw new Error('UPSTASH_REDIS_REST_URL debe usar HTTPS');
  }

  const r = new Redis({ url, token });
  redis = {
    incr: (k) => r.incr(k),
    expire: (k, s) => r.expire(k, s),
    ttl: (k) => r.ttl(k),
  };
  return redis;
}

const memStore = new Map<string, { count: number; resetAt: number }>();
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of memStore) {
      if (now > entry.resetAt) memStore.delete(key);
    }
  }, 300_000);
}

let warnedMemFallback = false;
function warnMemFallback(): void {
  if (warnedMemFallback) return;
  warnedMemFallback = true;
  console.warn(
    '[rate-limit] RATE_LIMIT_ALLOW_MEMORY_FALLBACK=true: usando memoria local, no compartida. ' +
    'No escales este despliegue a varias réplicas sin configurar Upstash Redis.'
  );
}

function getSharedStore(): RedisClient | null {
  const client = getRedisClient();
  if (client || !isProduction) return client;
  if (allowProductionMemoryFallback) {
    warnMemFallback();
    return null;
  }
  throw new Error(
    'Rate limiting en producción requiere UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN'
  );
}

async function memLimit(key: string, max: number, windowMs: number): Promise<{ allowed: boolean; remaining: number; reset: number }> {
  const now = Date.now();
  const entry = memStore.get(key);
  if (!entry || now > entry.resetAt) {
    memStore.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: max - 1, reset: now + windowMs };
  }
  entry.count++;
  if (entry.count > max) {
    return { allowed: false, remaining: 0, reset: entry.resetAt };
  }
  return { allowed: true, remaining: max - entry.count, reset: entry.resetAt };
}

async function redisLimit(
  client: RedisClient,
  key: string,
  max: number,
  windowMs: number,
): Promise<{ allowed: boolean; remaining: number; reset: number }> {
  const windowSeconds = Math.ceil(windowMs / 1000);
  const count = await client.incr(key);
  if (count === 1) {
    await client.expire(key, windowSeconds);
  }
  const ttl = await client.ttl(key);
  const reset = ttl > 0 ? Date.now() + ttl * 1000 : Date.now() + windowMs;
  return {
    allowed: count <= max,
    remaining: Math.max(0, max - count),
    reset,
  };
}

export async function rateLimit(
  key: string,
  max: number,
  windowMs: number,
): Promise<{ allowed: boolean; remaining: number; reset: number }> {
  const client = getSharedStore();
  return client ? redisLimit(client, key, max, windowMs) : memLimit(key, max, windowMs);
}

export function isE2ETestMode(): boolean {
  return process.env.TPV_E2E_TEST === 'true' &&
    (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test');
}

export function resetRateLimitsForE2E(): void {
  if (!isE2ETestMode()) {
    throw new Error('Rate-limit reset is only available to the E2E test server');
  }
  if (getRedisClient()) {
    throw new Error('E2E rate-limit reset requires the in-memory rate-limit store');
  }
  memStore.clear();
}

export async function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number,
): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
  const result = await rateLimit(key, maxAttempts, windowMs);
  return { allowed: result.allowed, remaining: result.remaining, resetAt: result.reset };
}

export async function getBlockMillis(key: string): Promise<number> {
  const client = getSharedStore();
  if (client) {
    const ttl = await client.ttl(key);
    return ttl > 0 ? ttl * 1000 : 0;
  }
  const entry = memStore.get(key);
  if (!entry) return 0;
  const remain = entry.resetAt - Date.now();
  return remain > 0 ? remain : 0;
}

export async function setBlock(key: string, windowMs: number): Promise<void> {
  const client = getSharedStore();
  if (client) {
    await client.incr(key);
    await client.expire(key, Math.ceil(windowMs / 1000));
    return;
  }
  memStore.set(key, { count: 1, resetAt: Date.now() + windowMs });
}

export function getClientIp(req: Request): string {
  // IP verificada por nuestro custom server (header interno no spoofeable).
  const peerIp = req.headers.get('x-tpv-peer-ip');
  if (peerIp) return peerIp.trim();
  // Tras un load balancer de confianza (Render/Railway/Vercel), el primer
  // valor de x-forwarded-for es la IP real del cliente, firmada por el proxy.
  // Sin ese proxy de confianza, un cliente podría fabricarlo; el custom server
  // ya lo sobreescribe, así que aquí preferimos el header interno si existe.
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  const realIp = req.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  return '127.0.0.1';
}
