import { NextRequest } from 'next/server';
import { and, desc, eq, gte, inArray, like, lte, sql } from 'drizzle-orm';
import { getDb } from '../../../lib/drizzle';
import { getTenantId } from '../../../lib/tenant';
import { sales, verifactuRegistros, ticketCounters } from '../../../db/schema';
import { apiOk, apiError, apiBadRequest } from '../../../lib/infrastructure/response';
import { requireRole } from '../../../lib/rbac';
import { rateLimit } from '../../../lib/rate-limit';
import { SalePostBody } from '@/lib/schemas/api-schemas';
import { withIdempotency } from '@/lib/idempotency';

export async function GET(req: NextRequest) {
  const auth = await requireRole(['admin', 'camarero'])(req);
  if (!auth.authorized) return apiError(new Error(auth.error), auth.status);
  try {
    const db = getDb();
    const tenantId = getTenantId(req);
    const { searchParams } = new URL(req.url);
    const from = searchParams.get('from');
    const to = searchParams.get('to');
    const year = searchParams.get('year');
    const ticketNumber = searchParams.get('ticketNumber');

    // Pagination params
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get('pageSize') || '50', 10)));
    const offset = (page - 1) * pageSize;

    const conditions: ReturnType<typeof eq>[] = [];
    if (tenantId !== 'all') conditions.push(eq(sales.tenantId, tenantId));

    if (ticketNumber) {
      conditions.push(eq(sales.ticketNumber, parseInt(ticketNumber, 10)));
    } else {
      if (year) {
        const y = parseInt(year, 10);
        conditions.push(gte(sales.closedAt, new Date(y, 0, 1).getTime()));
        conditions.push(lte(sales.closedAt, new Date(y + 1, 0, 1).getTime() - 1));
      } else {
        if (from) conditions.push(gte(sales.closedAt, Number(from)));
        if (to) conditions.push(lte(sales.closedAt, Number(to)));
      }
    }

    // Total count for pagination metadata
    const [{ count: total }] = await db
      .select({ count: sql<number>`count(*)` })
      .from(sales)
      .where(and(...conditions));

    const rows = await db.select().from(sales)
      .where(and(...conditions))
      .orderBy(desc(sales.closedAt))
      .limit(pageSize)
      .offset(offset);

    const saleIds = rows.map((r: typeof sales.$inferSelect) => r.id);
    const verifactuMap: Record<string, { estado: string; numSerie: string; qrUrl: string }> = {};
    if (saleIds.length > 0) {
      const verifactuRows = await db
        .select({ saleId: verifactuRegistros.saleId, estado: verifactuRegistros.estado, numSerie: verifactuRegistros.numSerie, qrUrl: verifactuRegistros.qrUrl })
        .from(verifactuRegistros)
        .where(inArray(verifactuRegistros.saleId, saleIds));
      for (const v of verifactuRows) {
        verifactuMap[v.saleId] = { estado: v.estado, numSerie: v.numSerie, qrUrl: v.qrUrl };
      }
    }

    const mapped = rows.map((r: typeof sales.$inferSelect) => ({
      id: r.id, tableId: r.tableId, tableName: r.tableName,
      items: r.items, subtotal: Number(r.subtotal),
      discount: Number(r.discount), discountAmount: Number(r.discountAmount),
      total: Number(r.total), tip: Number(r.tip), totalWithTip: Number(r.totalWithTip),
      payments: r.payments, paymentMethod: r.paymentMethod, tipMethod: r.tipMethod,
      isFiado: r.isFiado, isDebtPayment: r.isDebtPayment,
      employeeId: r.employeeId, employeeName: r.employeeName,
      closedAt: Number(r.closedAt),
      invoiceNif: r.invoiceNif, invoiceName: r.invoiceName,
      invoiceAddress: r.invoiceAddress, invoiceEmail: r.invoiceEmail,
      invoiceNumber: r.invoiceNumber, invoiceCreated: r.invoiceCreated,
      invoiceCreatedAt: r.invoiceCreatedAt ? Number(r.invoiceCreatedAt) : null,
      refunds: r.refunds || [],
      paymentIntentId: r.paymentIntentId || '',
      stripeConfirmed: !!r.stripeConfirmed,
      disputeStatus: r.disputeStatus || '',
      disputeData: r.disputeData || {},
      verifactuStatus: verifactuMap[r.id]?.estado || '',
      verifactuNumSerie: verifactuMap[r.id]?.numSerie || '',
      verifactuQrUrl: verifactuMap[r.id]?.qrUrl || '',
      ticketNumber: r.ticketNumber,
    }));
    const totalPages = Math.ceil(total / pageSize);
    return apiOk({
      data: mapped,
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      }
    });
  } catch (err) { return apiError(err); }
}

export async function POST(req: NextRequest) {
  const auth = await requireRole(['admin', 'camarero'])(req);
  if (!auth.authorized) return apiError(new Error(auth.error), auth.status);
  const tenantId = getTenantId(req);
  const employeeId = auth.employee?.id || 'unknown';

  const rl = await rateLimit(`sales:${tenantId}:${employeeId}`, 30, 60_000);
  if (!rl.allowed) return apiError(new Error('Demasiadas ventas, intenta de nuevo en unos segundos'), 429);

  return withIdempotency(req, '/api/sales', async () => {
    try {
      const db = getDb();
      const parsed = SalePostBody.safeParse(await req.json());
      if (!parsed.success) return apiBadRequest(parsed.error.message);
      const s = parsed.data;
      const tenantId = getTenantId(req);

      const year = new Date(Number(s.closedAt || Date.now())).getFullYear();
      const [counterRow] = await db.insert(ticketCounters).values({
        tenantId, year, counter: 1,
      }).onConflictDoUpdate({
        target: [ticketCounters.tenantId, ticketCounters.year],
        set: { counter: sql`ticket_counters.counter + 1` },
      }).returning({ counter: ticketCounters.counter });
      const ticketNumber = counterRow.counter;

      if (s.paymentIntentId) {
        const [stub] = await db.select({ id: sales.id }).from(sales)
          .where(and(
            eq(sales.paymentIntentId, s.paymentIntentId),
            eq(sales.tenantId, tenantId),
            like(sales.id, 'stub_%'),
          ))
          .limit(1);
        if (stub) {
          await db.update(sales).set({
            tenantId, id: s.id, tableId: s.tableId, tableName: s.tableName,
            items: s.items,
            subtotal: String(s.subtotal), discount: String(s.discount ?? 0), discountAmount: String(s.discountAmount ?? 0),
            total: String(s.total), tip: String(s.tip ?? 0), totalWithTip: String(s.totalWithTip ?? 0),
            payments: s.payments ?? [], paymentMethod: s.paymentMethod ?? null, tipMethod: s.tipMethod ?? '',
            isFiado: s.isFiado ?? false, isDebtPayment: s.isDebtPayment ?? false,
            employeeId: s.employeeId ?? null, employeeName: s.employeeName ?? null,
            closedAt: s.closedAt,
            invoiceNif: s.invoiceNif ?? '', invoiceName: s.invoiceName ?? '',
            invoiceAddress: s.invoiceAddress ?? '', invoiceEmail: s.invoiceEmail ?? '',
            invoiceNumber: s.invoiceNumber ?? '', invoiceCreated: s.invoiceCreated ?? false,
            invoiceCreatedAt: s.invoiceCreatedAt ?? null,
            stripeConfirmed: true,
            ticketNumber,
          }).where(and(eq(sales.id, stub.id), eq(sales.tenantId, tenantId)));
          return apiOk({ upgradedStub: true, ticketNumber });
        }
      }

      await db.insert(sales).values({
        tenantId, id: s.id, tableId: s.tableId, tableName: s.tableName,
        items: s.items,
        subtotal: String(s.subtotal), discount: String(s.discount ?? 0), discountAmount: String(s.discountAmount ?? 0),
        total: String(s.total), tip: String(s.tip ?? 0), totalWithTip: String(s.totalWithTip ?? 0),
        payments: s.payments ?? [], paymentMethod: s.paymentMethod ?? null, tipMethod: s.tipMethod ?? '',
        isFiado: s.isFiado ?? false, isDebtPayment: s.isDebtPayment ?? false,
        employeeId: s.employeeId ?? null, employeeName: s.employeeName ?? null,
        closedAt: s.closedAt,
        invoiceNif: s.invoiceNif ?? '', invoiceName: s.invoiceName ?? '',
        invoiceAddress: s.invoiceAddress ?? '', invoiceEmail: s.invoiceEmail ?? '',
        invoiceNumber: s.invoiceNumber ?? '', invoiceCreated: s.invoiceCreated ?? false,
        invoiceCreatedAt: s.invoiceCreatedAt ?? null,
        paymentIntentId: s.paymentIntentId ?? '',
        ticketNumber,
      }).onConflictDoNothing();
      return apiOk({ ticketNumber });
    } catch (err) { return apiError(err); }
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireRole(['admin', 'camarero'])(req);
  if (!auth.authorized) return apiError(new Error(auth.error), auth.status);
  const tenantId = getTenantId(req);
  const employeeId = auth.employee?.id || 'unknown';

  const rl = await rateLimit(`sales-patch:${tenantId}:${employeeId}`, 30, 60_000);
  if (!rl.allowed) return apiError(new Error('Demasiadas actualizaciones, intenta de nuevo en unos segundos'), 429);

  return withIdempotency(req, '/api/sales', async () => {
    try {
      const db = getDb();
      const body = await req.json() as { saleId: string; payments: unknown };
      const { saleId, payments } = body;
      if (!saleId || !payments) {
        return apiBadRequest('saleId and payments required');
      }
      await db.update(sales).set({ payments }).where(and(
        eq(sales.id, saleId),
        eq(sales.tenantId, tenantId),
      ));
      return apiOk();
    } catch (err) { return apiError(err); }
  });
}
