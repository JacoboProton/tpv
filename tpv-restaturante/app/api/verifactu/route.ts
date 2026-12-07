import { NextRequest } from 'next/server';
import { eq, and, desc, sql } from 'drizzle-orm';
import { getDb } from '../../../lib/drizzle';
import { getTenantId } from '../../../lib/tenant';
import { registerSaleInFiskaly } from '../../../lib/fiskaly';
import { generateRegistroFactura, formatFecha, parseSaleTimestamp } from '../../../lib/verifactu';
import { verifactuRegistros, verifactuCounters } from '../../../db/schema';
import { apiOk, apiError, apiBadRequest } from '../../../lib/infrastructure/response';
import { requireRole } from '../../../lib/rbac';
import { rateLimit } from '../../../lib/rate-limit';

export async function GET(req: NextRequest) {
  const auth = await requireRole(['admin'])(req);
  if (!auth.authorized) return apiError(new Error(auth.error), auth.status);
  try {
    const db = getDb();
    const tenantId = getTenantId(req);
    const rows = await db.select().from(verifactuRegistros)
      .where(eq(verifactuRegistros.tenantId, tenantId))
      .orderBy(desc(verifactuRegistros.id));
    return apiOk(rows);
  } catch (err) { return apiError(err); }
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin'])(req);
  if (!auth.authorized) return apiError(new Error(auth.error), auth.status);
  const tenantId = getTenantId(req);
  const employeeId = auth.employee?.id || 'unknown';

  const rl = await rateLimit(`verifactu:${tenantId}:${employeeId}`, 20, 60_000);
  if (!rl.allowed) return apiError(new Error('Demasiadas facturas, intenta de nuevo en unos segundos'), 429);

  try {
    const db = getDb();
    const tenantId = getTenantId(req);
    const bodyJson: { saleId: string; sale: Record<string, unknown> } = await req.json();
    const { saleId } = bodyJson;
    const sale = bodyJson.sale as {
      closedAt?: number | string | null; total?: number; totalWithTip?: number;
      paymentIntentId?: string; items?: { productId?: string; name?: string; qty?: number; price?: number }[];
      id?: string; tableName?: string;
    };
    if (!saleId || !sale) {
      return apiBadRequest('saleId y sale son requeridos');
    }
    const closedAt = sale.closedAt == null ? Date.now() : parseSaleTimestamp(sale.closedAt);
    if (closedAt === null) return apiBadRequest('sale.closedAt debe ser un timestamp válido');
    const saleWithTimestamp = { ...sale, closedAt };

    const existing = await db.select({ id: verifactuRegistros.id }).from(verifactuRegistros)
      .where(and(eq(verifactuRegistros.saleId, saleId), eq(verifactuRegistros.tenantId, tenantId)));
    if (existing.length > 0) {
      const row = await db.select().from(verifactuRegistros)
        .where(and(eq(verifactuRegistros.saleId, saleId), eq(verifactuRegistros.tenantId, tenantId)))
        .limit(1);
      return apiOk(row[0]);
    }

    const year = new Date(closedAt).getFullYear();
    if (!Number.isFinite(year)) return apiBadRequest('sale.closedAt debe ser un timestamp válido');
    const [counterRow] = await db.insert(verifactuCounters).values({
      tenantId, year, counter: 1,
    }).onConflictDoUpdate({
      target: [verifactuCounters.tenantId, verifactuCounters.year],
      set: { counter: sql`verifactu_counters.counter + 1` },
    }).returning({ counter: verifactuCounters.counter });
    const seq = counterRow.counter;
    const numSerie = `VERI-${year}-${String(seq).padStart(6, '0')}`;

    const importeTotal = Number((sale.total ?? sale.totalWithTip ?? 0).toFixed(2));
    const baseImponible = Number((importeTotal / 1.07).toFixed(2));
    const cuotaIva = Number((importeTotal - baseImponible).toFixed(2));
    const fechaExpedicion = formatFecha(closedAt);
    const now = Date.now();

    let fiskalyInvoiceId: string | null = null;
    let verificationUrl: string | null = null;
    let qrUrl: string | null = null;
    let estado = 'pendiente';
    let hash = '0';
    let xml = '';
    let fechaHoraFirma: string | null = null;

    const lastRows = await db.select({ huella: verifactuRegistros.huella }).from(verifactuRegistros)
      .where(eq(verifactuRegistros.tenantId, tenantId))
      .orderBy(desc(verifactuRegistros.id))
      .limit(1);
    const previousHash = lastRows.length > 0 ? lastRows[0].huella : '0';

    try {
      const fiskalyResult = await registerSaleInFiskaly(saleWithTimestamp, numSerie);
      fiskalyInvoiceId = fiskalyResult.fiskalyInvoiceId ?? null;
      verificationUrl = fiskalyResult.verificationUrl ?? null;
      qrUrl = fiskalyResult.qrUrl ?? null;
      estado = 'registrado';

      const localResult = generateRegistroFactura(saleWithTimestamp, previousHash, numSerie, {
        importeTotal,
        baseImponible,
        cuotaIGIC: cuotaIva,
        fechaExpedicion,
      });
      hash = localResult.hash;
      xml = localResult.xml;
      fechaHoraFirma = localResult.fechaHoraFirma;
      if (!qrUrl) qrUrl = localResult.qrUrl;
    } catch (fkErr) {
      console.warn('Fiskaly fallback a simulación local:', (fkErr as Error).message);
      const fallback = generateRegistroFactura(saleWithTimestamp, previousHash, numSerie, {
        importeTotal,
        baseImponible,
        cuotaIGIC: cuotaIva,
        fechaExpedicion,
      });
      hash = fallback.hash;
      xml = fallback.xml;
      fechaHoraFirma = fallback.fechaHoraFirma;
      qrUrl = fallback.qrUrl;
      estado = 'simulado';
    }

    const inserted = await db.insert(verifactuRegistros).values({
      saleId,
      numSerie,
      fechaExpedicion,
      importeTotal: String(importeTotal),
      baseImponible: String(baseImponible),
      cuotaIva: String(cuotaIva),
      huellaAnterior: previousHash,
      huella: hash,
      xmlRegistro: xml,
      qrUrl: qrUrl || '',
      estado,
      createdAt: now,
      fiskalyInvoiceId,
      verificationUrl,
      fechaHoraFirma,
      paymentIntentId: sale.paymentIntentId ?? '',
      tenantId,
    }).returning();

    return apiOk(inserted[0]);
  } catch (err) { return apiError(err); }
}
