import { NextRequest } from 'next/server';
import { eq, sql, and } from 'drizzle-orm';
import { getDb } from '../../../lib/drizzle';
import { getTenantId } from '../../../lib/tenant';
import { products, categories, productStock, combos, comboSlots, comboSlotItems, productPriceRules, mealMenus, mealMenuCourses, mealMenuCourseItems, mealMenuSchedules } from '../../../db/schema';
import { apiOk, apiError, apiBadRequest, apiTooManyRequests } from '../../../lib/infrastructure/response';
import { requireRole } from '../../../lib/rbac';
import { withIdempotency } from '../../../lib/idempotency';
import { rateLimit, getClientIp } from '../../../lib/rate-limit';
import { IdBody } from '@/lib/schemas/api-schemas';
import { z } from 'zod';

export async function GET(req: NextRequest) {
  const rl = await rateLimit(`catalog:${getClientIp(req)}`, 120, 60_000);
  if (!rl.allowed) return apiTooManyRequests();
  try {
    const db = getDb();
    const tenantId = getTenantId(req);
    const { searchParams } = new URL(req.url);

    // Pagination params for products
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get('pageSize') || '50', 10)));
    const offset = (page - 1) * pageSize;

    const [{ count: productsTotal }] = await db
      .select({ count: sql<number>`count(*)` })
      .from(products)
      .where(eq(products.tenantId, tenantId));

    const [rows, catRows, stockRows, comboRows, slotRows, slotItemRows, priceRuleRows] = await Promise.all([
      db.select({
        id: products.id, name: products.name, category: products.category,
        price: sql<number>`${products.price}::float`,
        cost: sql<number>`${products.cost}::float`,
        ubicacion: products.ubicacion, course: products.course,
        image: products.image, allergens: products.allergens,
        description: products.description, featured: products.featured,
        active: products.active, showTpv: products.showTpv,
        showQr: products.showQr, agotado: products.agotado,
        carouselSort: products.carouselSort, type: products.type,
        inventariable: products.inventariable,
      }).from(products).where(eq(products.tenantId, tenantId)).limit(pageSize).offset(offset),
      db.select().from(categories).where(eq(categories.tenantId, tenantId)),
      db.select().from(productStock).where(eq(productStock.tenantId, tenantId)),
      db.select({
        id: combos.id, name: combos.name, description: combos.description,
        price: sql<number>`${combos.price}::float`, image: combos.image,
        active: combos.active, createdAt: combos.createdAt,
        discountPct: sql<number>`${combos.discountPct}::float`,
      }).from(combos).where(eq(combos.tenantId, tenantId)),
      db.select().from(comboSlots).where(eq(comboSlots.tenantId, tenantId)),
      db.select({
        id: comboSlotItems.id, slotId: comboSlotItems.slotId,
        productId: comboSlotItems.productId,
        surcharge: sql<number>`${comboSlotItems.surcharge}::float`,
        sortOrder: comboSlotItems.sortOrder,
        productName: sql<string>`p.name`,
        productPrice: sql<number>`p.price::float`,
      }).from(comboSlotItems)
        .leftJoin(sql`products p`, eq(comboSlotItems.productId, sql`p.id`))
        .where(eq(comboSlotItems.tenantId, tenantId)),
      db.select({
        id: productPriceRules.id, productId: productPriceRules.productId,
        name: productPriceRules.name, active: productPriceRules.active,
        days: productPriceRules.days, startTime: productPriceRules.startTime,
        endTime: productPriceRules.endTime, type: productPriceRules.type,
        value: sql<number>`${productPriceRules.value}::float`,
        createdAt: productPriceRules.createdAt,
      }).from(productPriceRules).where(eq(productPriceRules.tenantId, tenantId)),
    ]);

    const [mmRows, mmCourseRows, mmItemRows, mmSchedRows] = await Promise.all([
      db.select().from(mealMenus).where(eq(mealMenus.tenantId, tenantId)),
      db.select().from(mealMenuCourses).where(eq(mealMenuCourses.tenantId, tenantId)),
      db.select({
        id: mealMenuCourseItems.id, courseId: mealMenuCourseItems.courseId,
        productId: mealMenuCourseItems.productId,
        surcharge: sql<number>`${mealMenuCourseItems.surcharge}::float`,
        sortOrder: mealMenuCourseItems.sortOrder,
        productName: sql<string>`p.name`,
        productPrice: sql<number>`p.price::float`,
      }).from(mealMenuCourseItems)
        .leftJoin(sql`products p`, eq(mealMenuCourseItems.productId, sql`p.id`))
        .where(eq(mealMenuCourseItems.tenantId, tenantId)),
      db.select().from(mealMenuSchedules).where(eq(mealMenuSchedules.tenantId, tenantId)),
    ]);

    const stockByProduct: Record<string, Record<string, { stock: number; lowStock: number }>> = {};
    for (const s of stockRows) {
      if (!stockByProduct[s.productId]) stockByProduct[s.productId] = {};
      stockByProduct[s.productId][s.location] = { stock: s.stock, lowStock: s.lowStock };
    }
    const productsMapped = rows.map((p) => ({
      ...p, stockByLocation: stockByProduct[p.id] || {},
    }));

    const itemsBySlot: Record<string, typeof slotItemRows[number][]> = {};
    for (const item of slotItemRows) {
      if (!itemsBySlot[item.slotId]) itemsBySlot[item.slotId] = [];
      itemsBySlot[item.slotId].push(item);
    }
    const slotsByCombo: Record<string, (typeof slotRows[number] & { items: typeof slotItemRows[number][] })[]> = {};
    for (const s of slotRows) {
      if (!slotsByCombo[s.comboId]) slotsByCombo[s.comboId] = [];
      slotsByCombo[s.comboId].push({ ...s, items: itemsBySlot[s.id] || [] });
    }
    const combosMapped = comboRows.map((c) => ({
      ...c, active: !!c.active, slots: slotsByCombo[c.id] || [],
    }));

    const mmItemsByCourse: Record<string, typeof mmItemRows[number][]> = {};
    for (const item of mmItemRows) {
      if (!mmItemsByCourse[item.courseId]) mmItemsByCourse[item.courseId] = [];
      mmItemsByCourse[item.courseId].push(item);
    }
    const mmCoursesByMenu: Record<string, (typeof mmCourseRows[number] & { items: typeof mmItemRows[number][] })[]> = {};
    for (const c of mmCourseRows) {
      if (!mmCoursesByMenu[c.menuId]) mmCoursesByMenu[c.menuId] = [];
      mmCoursesByMenu[c.menuId].push({ ...c, items: mmItemsByCourse[c.id] || [] });
    }
    const mmSchedByMenu: Record<string, typeof mmSchedRows[number][]> = {};
    for (const s of mmSchedRows) {
      if (!mmSchedByMenu[s.menuId]) mmSchedByMenu[s.menuId] = [];
      mmSchedByMenu[s.menuId].push(s);
    }
    const mealMenusMapped = mmRows.map((m) => ({
      ...m, active: !!m.active, includesPan: !!m.includesPan,
      includesBebida: !!m.includesBebida, includesCafe: !!m.includesCafe,
      extras: typeof m.extras === 'string' ? JSON.parse(m.extras) : (m.extras || []),
      courses: mmCoursesByMenu[m.id] || [], schedules: mmSchedByMenu[m.id] || [],
    }));

    const priceRulesNormalized = priceRuleRows.map((r) => ({ ...r, active: !!r.active }));
    const totalPages = Math.ceil(productsTotal / pageSize);
    return apiOk({
      categories: catRows, products: productsMapped,
      combos: combosMapped, mealMenus: mealMenusMapped,
      priceRules: priceRulesNormalized,
      pagination: {
        page,
        pageSize,
        total: productsTotal,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      }
    });
  } catch (err) { return apiError(err); }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function optStr(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined
}

function optNum(v: unknown): number | undefined {
  return typeof v === 'number' ? v : undefined
}

function optBool(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined
}

function toSlotItems(v: unknown): Array<{ id: string; product_id?: string; surcharge?: number }> | undefined {
  if (v === undefined) return undefined
  const list: unknown[] = Array.isArray(v) ? v : []
  return list.flatMap((it) => isRecord(it) && typeof it.id === 'string'
    ? [{ id: it.id, product_id: optStr(it.product_id), surcharge: optNum(it.surcharge) }] : [])
}

function toSlots(v: unknown): Array<{
  id: string; name: string; minChoices?: number; maxChoices?: number;
  items?: Array<{ id: string; product_id?: string; surcharge?: number }>;
}> | undefined {
  if (v === undefined) return undefined
  const list: unknown[] = Array.isArray(v) ? v : []
  return list.flatMap((s) => isRecord(s) && typeof s.id === 'string' && typeof s.name === 'string'
    ? [{ id: s.id, name: s.name, minChoices: optNum(s.minChoices), maxChoices: optNum(s.maxChoices), items: s.items === undefined ? undefined : toSlotItems(s.items) }] : [])
}

function toCategories(v: unknown): Array<{
  id?: string; name?: string; sortOrder?: number; active?: boolean;
  printerZone?: string; showQr?: boolean;
}> | undefined {
  if (v === undefined) return undefined
  const list: unknown[] = Array.isArray(v) ? v : []
  return list.flatMap((c) => {
    if (typeof c === 'string') return [{ id: undefined, name: c, sortOrder: undefined, active: undefined, printerZone: undefined, showQr: undefined }]
    if (!isRecord(c)) return []
    return [{
      id: optStr(c.id), name: optStr(c.name), sortOrder: optNum(c.sortOrder),
      active: optBool(c.active), printerZone: optStr(c.printerZone), showQr: optBool(c.showQr),
    }]
  })
}

function toProducts(v: unknown): Array<{
  id: string; name: string; category: string; price: string | number; cost?: number;
  ubicacion?: string; course?: string; image?: string | null;
  allergens?: string[]; description?: string | null; featured?: boolean;
  active?: boolean; showTpv?: boolean; showQr?: boolean; agotado?: boolean;
  carouselSort?: number | null; type?: string; inventariable?: boolean;
  stockByLocation?: Record<string, { stock?: number; lowStock?: number }>;
}> | undefined {
  if (v === undefined) return undefined
  const list: unknown[] = Array.isArray(v) ? v : []
  return list.flatMap((p) => {
    if (!isRecord(p) || typeof p.id !== 'string' || typeof p.name !== 'string' || typeof p.category !== 'string') return []
    const allergens: string[] | undefined = Array.isArray(p.allergens)
      ? p.allergens.flatMap((a) => typeof a === 'string' ? [a] : []) : undefined
    let stockByLocation: Record<string, { stock?: number; lowStock?: number }> | undefined
    if (isRecord(p.stockByLocation)) {
      stockByLocation = {}
      for (const [loc, entry] of Object.entries(p.stockByLocation)) {
        if (isRecord(entry)) {
          stockByLocation[loc] = { stock: optNum(entry.stock), lowStock: optNum(entry.lowStock) }
        }
      }
    }
    return [{
      id: p.id, name: p.name, category: p.category,
      price: typeof p.price === 'number' ? p.price : String(p.price ?? '0'),
      cost: optNum(p.cost),
      ubicacion: optStr(p.ubicacion), course: optStr(p.course),
      image: p.image === null ? null : optStr(p.image),
      description: p.description === null ? null : optStr(p.description),
      featured: optBool(p.featured), active: optBool(p.active),
      showTpv: optBool(p.showTpv), showQr: optBool(p.showQr), agotado: optBool(p.agotado),
      carouselSort: p.carouselSort === null ? null : optNum(p.carouselSort),
      type: optStr(p.type), inventariable: optBool(p.inventariable),
      stockByLocation,
    }]
  })
}

function toCombos(v: unknown): Array<{
  id: string; name: string; description?: string; price: string | number;
  image?: string | null; active?: boolean; discountPct?: number;
  slots?: Array<{
    id: string; name: string; minChoices?: number; maxChoices?: number;
    items?: Array<{ id: string; product_id?: string; surcharge?: number }>;
  }>;
}> | undefined {
  if (v === undefined) return undefined
  const list: unknown[] = Array.isArray(v) ? v : []
  return list.flatMap((c) => {
    if (!isRecord(c) || typeof c.id !== 'string' || typeof c.name !== 'string') return []
    return [{
      id: c.id, name: c.name, description: optStr(c.description),
      price: typeof c.price === 'number' ? c.price : String(c.price ?? '0'),
      image: c.image === null ? null : optStr(c.image), active: optBool(c.active),
      discountPct: optNum(c.discountPct),
      slots: c.slots === undefined ? undefined : toSlots(c.slots),
    }]
  })
}

export async function PUT(req: NextRequest) {
  const auth = await requireRole(['admin'])(req);
  if (!auth.authorized) return apiError(new Error(auth.error), auth.status);
  return withIdempotency(req, '/api/catalog', async () => {
    try {
      const db = getDb();
    const parsed = z.object({}).passthrough().safeParse(await req.json());
    if (!parsed.success) return apiBadRequest(parsed.error.message);
    const body = parsed.data;
    const catData = toCategories(body.categories);
    const prodData = toProducts(body.products);
    const comboData = toCombos(body.combos);
    const tenantId = getTenantId(req);

    await db.transaction(async (tx) => {
      await tx.delete(comboSlotItems).where(eq(comboSlotItems.tenantId, tenantId));
      await tx.delete(comboSlots).where(eq(comboSlots.tenantId, tenantId));
      await tx.delete(combos).where(eq(combos.tenantId, tenantId));
      await tx.delete(productStock).where(eq(productStock.tenantId, tenantId));
      await tx.delete(categories).where(eq(categories.tenantId, tenantId));

      if (catData) {
        for (let i = 0; i < catData.length; i++) {
          const cat = catData[i];
          const name = typeof cat === 'string' ? cat : (cat.name ?? '');
          const sortOrder = cat.sortOrder ?? i;
          const active = cat.active ?? true;
          const printerZone = cat.printerZone ?? '';
          const showQr = cat.showQr ?? true;
          const catId = cat.id || 'cat_' + Date.now() + '_' + i;
          await tx.insert(categories).values({
            tenantId, id: catId, name, sortOrder,
            active, printerZone, showQr,
          });
        }
      }

      if (prodData) {
        for (const p of prodData) {
          await tx.insert(products).values({
            tenantId, id: p.id, name: p.name, category: p.category,
            price: String(p.price), cost: String(p.cost ?? 0), ubicacion: p.ubicacion ?? 'Bar',
            course: p.course ?? '', image: p.image ?? null,
            allergens: p.allergens ?? [], description: p.description ?? null,
            featured: p.featured ?? false, active: p.active ?? true,
            showTpv: p.showTpv ?? true, showQr: p.showQr ?? true,
            agotado: p.agotado ?? false, carouselSort: p.carouselSort ?? null,
            type: p.type ?? '', inventariable: p.inventariable ?? false,
          }).onConflictDoUpdate({
            target: [products.id, products.tenantId],
            set: {
              name: sql`EXCLUDED.name`, category: sql`EXCLUDED.category`,
              price: sql`EXCLUDED.price`, cost: sql`EXCLUDED.cost`, ubicacion: sql`EXCLUDED.ubicacion`,
              course: sql`EXCLUDED.course`, image: sql`EXCLUDED.image`,
              allergens: sql`EXCLUDED.allergens`, description: sql`EXCLUDED.description`,
              featured: sql`EXCLUDED.featured`, active: sql`EXCLUDED.active`,
              showTpv: sql`EXCLUDED.show_tpv`, showQr: sql`EXCLUDED.show_qr`,
              agotado: sql`EXCLUDED.agotado`, carouselSort: sql`EXCLUDED.carousel_sort`,
              type: sql`EXCLUDED.type`, inventariable: sql`EXCLUDED.inventariable`,
            },
          });

          const sbl = p.stockByLocation || {};
          for (const [loc, entry] of Object.entries(sbl)) {
            await tx.insert(productStock).values({
              tenantId, productId: p.id, location: loc,
              stock: entry.stock ?? 0, lowStock: entry.lowStock ?? 5,
            }).onConflictDoUpdate({
              target: [productStock.tenantId, productStock.location, productStock.productId],
              set: {
                tenantId: sql`EXCLUDED.tenant_id`,
                stock: sql`EXCLUDED.stock`, lowStock: sql`EXCLUDED.low_stock`,
              },
            });
          }
        }
      }

      if (comboData) {
        for (const c of comboData) {
          await tx.insert(combos).values({
            tenantId, id: c.id, name: c.name, description: c.description || '',
            price: String(c.price), image: c.image || null, active: c.active ?? true,
            createdAt: Date.now(), discountPct: String(c.discountPct ?? 0),
          });
          if (c.slots) {
            for (let si = 0; si < c.slots.length; si++) {
              const slot = c.slots[si];
              await tx.insert(comboSlots).values({
                tenantId, id: slot.id, comboId: c.id, name: slot.name,
                minChoices: slot.minChoices ?? 1, maxChoices: slot.maxChoices ?? 1,
                sortOrder: si,
              });
              if (slot.items) {
                for (let ii = 0; ii < slot.items.length; ii++) {
                  const item = slot.items[ii];
                  await tx.insert(comboSlotItems).values({
                    tenantId, id: item.id, slotId: slot.id, productId: item.product_id ?? '',
                    surcharge: String(item.surcharge ?? 0), sortOrder: ii,
                  });
                }
              }
            }
          }
        }
      }
    });

      return apiOk();
    } catch (err) { return apiError(err); }
  });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireRole(['admin'])(req);
  if (!auth.authorized) return apiError(new Error(auth.error), auth.status);
  return withIdempotency(req, '/api/catalog', async () => {
    try {
      const db = getDb();
    const parsed = z.object({ action: z.string().min(1) }).passthrough().safeParse(await req.json());
    if (!parsed.success) return apiBadRequest(parsed.error.message);
    const body = parsed.data;
    const action = typeof body.action === 'string' ? body.action : '';
    const data: unknown = body.data;
    const tenantId = getTenantId(req);

    if (action === 'reorder-categories') {
      const list: unknown[] = Array.isArray(data) ? data : [];
      const items = list.flatMap((item) => isRecord(item) && typeof item.id === 'string' ? [{ id: item.id, sortOrder: optNum(item.sortOrder) }] : []);
      for (const cat of items) {
        await db.update(categories)
          .set({ sortOrder: cat.sortOrder ?? 0 })
          .where(and(eq(categories.id, cat.id), eq(categories.tenantId, tenantId)));
      }
      return apiOk();
    }

    if (action === 'toggle-product' || action === 'update-product') {
      const d = isRecord(data) ? data : {};
      const id = optStr(d.id);
      const field = optStr(d.field);
      const value: unknown = d.value;
      type ProductSet = {
        name?: string; price?: string; description?: string;
        showTpv?: boolean; showQr?: boolean; agotado?: boolean;
        cost?: string;
        course?: string; ubicacion?: string; carouselSort?: number;
      };
      const fieldMap: Record<string, ProductSet> = {
        name: { name: String(value ?? '') },
        price: { price: String(value ?? '0') },
        cost: { cost: String(value ?? '0') },
        description: { description: String(value ?? '') },
        showTpv: { showTpv: Boolean(value) },
        showQr: { showQr: Boolean(value) },
        agotado: { agotado: Boolean(value) },
        course: { course: String(value ?? '') },
        ubicacion: { ubicacion: String(value ?? 'Bar') },
        carouselSort: { carouselSort: Number(value ?? 0) },
        sortOrder: { carouselSort: Number(value ?? 0) },
      };
      const setValues = field !== undefined && field in fieldMap ? fieldMap[field] : undefined;
      if (!setValues || !id) return apiBadRequest('Campo no permitido');
      await db.update(products)
        .set(setValues)
        .where(and(eq(products.id, id), eq(products.tenantId, tenantId)));
      return apiOk();
    }

    if (action === 'toggle-category') {
      const d = isRecord(data) ? data : {};
      const id = optStr(d.id);
      const field = optStr(d.field);
      const value: unknown = d.value;
      const fieldMap: Record<string, Partial<{ name: string; showQr: boolean; sortOrder: number }>> = {
        name: { name: String(value ?? '') },
        showQr: { showQr: Boolean(value) },
        sortOrder: { sortOrder: Number(value ?? 0) },
      };
      const setValues = field !== undefined && field in fieldMap ? fieldMap[field] : undefined;
      if (!setValues || !id) return apiBadRequest('Campo no permitido');
      await db.update(categories)
        .set(setValues)
        .where(and(eq(categories.id, id), eq(categories.tenantId, tenantId)));
      return apiOk();
    }

    if (action === 'delete-product') {
      const d = isRecord(data) ? data : {};
      const id = optStr(d.id) ?? '';
      await db.delete(products)
        .where(and(eq(products.id, id), eq(products.tenantId, tenantId)));
      return apiOk();
    }

    if (action === 'reorder-carousel') {
      const list: unknown[] = Array.isArray(data) ? data : [];
      const items = list.flatMap((item) => isRecord(item) && typeof item.id === 'string'
          ? [{ id: item.id, carouselSort: item.carouselSort === null ? null : optNum(item.carouselSort) }] : []);
      for (const item of items) {
        await db.update(products)
          .set({ carouselSort: item.carouselSort ?? null })
          .where(and(eq(products.id, item.id), eq(products.tenantId, tenantId)));
      }
      return apiOk();
    }

    return apiBadRequest('Acción desconocida');
    } catch (err) { return apiError(err); }
  });
}