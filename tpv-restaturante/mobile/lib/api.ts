import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_URL, TPV_API_KEY } from './config';
import type { Employee, Floor, Product, Category, ModifierGroup, Sale, GestoriaDocument, GestoriaPayroll, GestoriaTaxModel, GestoriaAuthorization, GestoriaOperationsResponse, Table, Order } from './types';
import { logError, logWarn, logInfo, logDebug, setCorrelationId } from './logger';

let _tenantId = 'default';
let _employeeId = '';
let _employeeRole = '';
let _deviceId = '';
let _sessionToken = '';
const TOKEN_KEY = 'tpv:session_token';
const EMP_ID_KEY = 'tpv:employee_id';
const EMP_ROLE_KEY = 'tpv:employee_role';
export function setTenantId(id: string) { _tenantId = id; }
export function getTenantId() { return _tenantId; }
export function setEmployeeSession(id: string, role: string) {
  _employeeId = id; _employeeRole = role;
  if (id) {
    void AsyncStorage.multiSet([[EMP_ID_KEY, id], [EMP_ROLE_KEY, role]]).catch(() => {});
  } else {
    void AsyncStorage.multiRemove([EMP_ID_KEY, EMP_ROLE_KEY]).catch(() => {});
  }
}
export function clearEmployeeSession() { setEmployeeSession('', ''); }
export function setDeviceId(id: string) { _deviceId = id; }
export function getDeviceId() { return _deviceId; }
export function getEmployeeId() { return _employeeId; }
export function getEmployeeRole() { return _employeeRole; }
export function setSessionToken(token: string) {
  _sessionToken = token;
  if (token) {
    void AsyncStorage.setItem(TOKEN_KEY, token).catch(() => {});
  } else {
    void AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
  }
}
export function getSessionToken() { return _sessionToken; }
export function hasSessionToken() { return !!_sessionToken; }

export async function loadStoredSession(): Promise<{ token: string; employeeId: string; employeeRole: string }> {
  try {
    const [[, token], [, employeeId], [, employeeRole]] = await AsyncStorage.multiGet([TOKEN_KEY, EMP_ID_KEY, EMP_ROLE_KEY]);
    if (token) { _sessionToken = token; }
    if (employeeId) { _employeeId = employeeId; }
    if (employeeRole) { _employeeRole = employeeRole; }
    return { token: token || '', employeeId: employeeId || '', employeeRole: employeeRole || '' };
  } catch {
    return { token: '', employeeId: '', employeeRole: '' };
  }
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_URL}/api${path}`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'x-tenant-id': _tenantId };
  if (TPV_API_KEY) headers['x-tpv-key'] = TPV_API_KEY;
  if (_sessionToken) headers['Authorization'] = `Bearer ${_sessionToken}`;
  if (_deviceId) headers['x-device-id'] = _deviceId;
  const { headers: customHeaders, ...requestOptions } = options;
  const mergedHeaders = new Headers(headers);
  if (customHeaders) {
    new Headers(customHeaders).forEach((value, key) => mergedHeaders.set(key, value));
  }
  const res = await fetch(url, {
    ...requestOptions,
    headers: mergedHeaders,
  });
  const corrId = res.headers.get('x-correlation-id'); if (corrId) setCorrelationId(corrId);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${options.method || 'GET'} ${url} → ${res.status}: ${body}`);
  }
  return res.json();
}

export async function verifyPin(pin: string): Promise<Employee & { loginTicket?: string }> {
  const pinHash = await sha256(pin);
  return apiFetch<Employee & { loginTicket?: string }>('/employees', {
    method: 'POST',
    body: JSON.stringify({ action: 'verify', pin, pinHash }),
  });
}

async function sha256(s: string): Promise<string> {
  const { digestStringAsync, CryptoDigestAlgorithm } = await import('expo-crypto');
  return digestStringAsync(CryptoDigestAlgorithm.SHA256, s);
}

let lastFloor: Floor | null = null;
let lastServerClock: Record<string, number> = {};
let localCounter = 0;

// Reloj vectorial propio del dispositivo móvil: parte del último reloj
// conocido del servidor e incrementa la ranura local. Sin esto el PATCH
// llegaría con {} y el server respondería 409 permanente (LWW del POS
// domina al reloj vacío).
function buildMobileClock(): Record<string, number> {
  localCounter += 1;
  const device = _deviceId || 'mobile';
  return { ...lastServerClock, [device]: (lastServerClock[device] || 0) + localCounter };
}

export function setLastFloor(floor: Floor | null) {
  lastFloor = floor ? JSON.parse(JSON.stringify(floor)) : null;
}

export function getLastFloor() {
  return lastFloor;
}

export function computeFloorDiff(last: Floor | null, next: Floor) {
  if (!last || !last.tables || !next || !next.tables) {
    return { isFullSync: true };
  }
  if (last.tables.length !== next.tables.length || 
      JSON.stringify(last.zones) !== JSON.stringify(next.zones) || 
      last.background !== next.background) {
    return { isFullSync: true };
  }

  const updatedTables: Table[] = [];
  const deletedTableIds: string[] = [];
  const lastTablesMap = new Map(last.tables.map(t => [t.id, t]));
  
  for (const t of next.tables) {
    const prev = lastTablesMap.get(t.id);
    if (!prev) {
      return { isFullSync: true };
    }
    if (prev.x !== t.x || prev.y !== t.y || prev.width !== t.width || prev.height !== t.height ||
        prev.radius !== t.radius || prev.shape !== t.shape || prev.rotation !== t.rotation ||
        prev.seats !== t.seats || prev.zone !== t.zone || prev.layer !== t.layer || prev.color !== t.color ||
        prev.name !== t.name || prev.type !== t.type) {
      return { isFullSync: true };
    }
    if (prev.status !== t.status ||
        prev.orderId !== t.orderId ||
        JSON.stringify(prev.orderIds) !== JSON.stringify(t.orderIds) ||
        JSON.stringify(prev.reserved) !== JSON.stringify(t.reserved) ||
        prev.isFiado !== t.isFiado) {
      updatedTables.push(t);
    }
  }

  const updatedOrders: Record<string, Order> = {};
  const deletedOrderIds: string[] = [];
  const lastOrders = last.orders || {};
  const nextOrders = next.orders || {};

  for (const [oid, o] of Object.entries(nextOrders)) {
    const prev = lastOrders[oid];
    if (!prev || JSON.stringify(prev) !== JSON.stringify(o)) {
      updatedOrders[oid] = o;
    }
  }
  for (const oid of Object.keys(lastOrders)) {
    if (!nextOrders[oid]) {
      deletedOrderIds.push(oid);
    }
  }

  return {
    isFullSync: false,
    updatedTables,
    deletedTableIds,
    updatedOrders,
    deletedOrderIds
  };
}

export async function fetchFloor(): Promise<Floor> {
  const floor = await apiFetch<Floor>('/floor');
  if (floor) {
    const { vectorClock, updatedAt } = floor;
    const normalized: Floor = { ...floor, vectorClock, updatedAt };
    setLastFloor(normalized);
    lastServerClock = vectorClock ?? {};
  }
  return floor;
}

export async function saveFloor(floor: Floor): Promise<{ ok: boolean }> {
  const diff = computeFloorDiff(lastFloor, floor);
  const now = Date.now();
  const clock = buildMobileClock();
  setLastFloor(floor);

  if (diff.isFullSync) {
    return apiFetch('/floor', {
      method: 'PUT',
      body: JSON.stringify({ ...floor, vectorClock: clock, updatedAt: now }),
    });
  } else {
    if ((diff.updatedTables || []).length === 0 && 
        (diff.deletedTableIds || []).length === 0 && 
        Object.keys(diff.updatedOrders || {}).length === 0 && 
        (diff.deletedOrderIds || []).length === 0) {
      return { ok: true };
    }
    return apiFetch('/floor', {
      method: 'PATCH',
      body: JSON.stringify({ ...diff, vectorClock: clock, updatedAt: now }),
    });
  }
}

export async function fetchCatalog(): Promise<{ categories: Category[]; products: Product[] }> {
  return apiFetch('/catalog');
}

export async function fetchModifiers(): Promise<{ groups: ModifierGroup[]; productModifiers: Record<string, string[]> }> {
  return apiFetch('/modifiers');
}

export async function fetchSettings(): Promise<Record<string, string>> {
  return apiFetch('/settings');
}

export async function fetchEmployees(): Promise<Employee[]> {
  return apiFetch('/employees');
}

export async function createPaymentIntent(amount: number, tableId: string, tableName: string, employeeName: string): Promise<{ clientSecret: string }> {
  return apiFetch('/stripe/payment-intent', {
    method: 'POST',
    body: JSON.stringify({ amount, tableId, tableName, employeeName }),
  });
}

export async function fetchTerminalConfig(): Promise<{ connectionToken: string; locationId: string }> {
  return apiFetch('/stripe/terminal-connection-token', {
    method: 'POST',
  });
}

export async function createTerminalPaymentIntent(amountCents: number, tableId: string, tableName: string, employeeName: string): Promise<{ clientSecret: string }> {
  return apiFetch('/stripe/terminal-payment-intent', {
    method: 'POST',
    body: JSON.stringify({ amount: amountCents, tableId, tableName, employeeName }),
  });
}

export async function addSale(sale: Record<string, unknown>): Promise<{ ok: boolean } | null> {
  // Cache immediately so it shows up in tickets right away (no race)
  try {
    const cached = await AsyncStorage.getItem('tpv:sales');
    const sales = cached ? JSON.parse(cached) : [];
    sales.push(sale);
    await AsyncStorage.setItem('tpv:sales', JSON.stringify(sales));
    logDebug('Sale cached locally', { saleId: sale.id, tableName: sale.tableName });
  } catch (e) {
    logError('Failed to cache sale locally', { error: e, saleId: sale.id });
  }
  // Try API POST
  try {
    const result = await apiFetch<{ ok: boolean }>('/sales', {
      method: 'POST',
      body: JSON.stringify(sale),
      headers: { 'x-idempotency-key': String(sale.id) },
    });
    logInfo('Sale successfully synced to server', { saleId: sale.id });
    return result;
  } catch (e) {
    logWarn('addSale API error, queuing for retry', { error: e, saleId: sale.id });
    // Queue for retry
    try {
      const pending = JSON.parse(await AsyncStorage.getItem('tpv:sales_pending') || '[]');
      pending.push({ sale, timestamp: Date.now() });
      await AsyncStorage.setItem('tpv:sales_pending', JSON.stringify(pending));
      logInfo('Sale queued for retry', { saleId: sale.id, pendingCount: pending.length });
    } catch (e) {
      logError('Failed to queue sale for retry', { error: e, saleId: sale.id });
    }
    setTimeout(() => processPendingSales(), 5000);
    return null;
  }
}

export async function processPendingSales(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem('tpv:sales_pending');
    if (!raw) return;
    const pending = JSON.parse(raw);
    if (pending.length === 0) return;
    
    logInfo('Processing pending sales', { count: pending.length });
    
    const remaining: typeof pending = [];
    for (const item of pending) {
      try {
        await apiFetch<{ ok: boolean }>('/sales', {
          method: 'POST',
          body: JSON.stringify(item.sale),
          headers: { 'x-idempotency-key': String(item.sale.id) },
        });
        logDebug('Pending sale synced successfully', { saleId: item.sale.id });
      } catch (e) {
        logWarn('Failed to sync pending sale, keeping in queue', { error: e, saleId: item.sale.id });
        remaining.push(item);
      }
    }
    await AsyncStorage.setItem('tpv:sales_pending', JSON.stringify(remaining));
    
    if (remaining.length > 0) {
      logWarn('Some sales could not be synced', { remainingCount: remaining.length });
    } else {
      logInfo('All pending sales synced successfully');
    }
  } catch (e) {
    logError('Error processing pending sales', { error: e });
  }
}

export async function syncCachedSales(): Promise<void> {
  try {
    const cached = await AsyncStorage.getItem('tpv:sales');
    if (!cached) return;
    const local: Sale[] = JSON.parse(cached);
    if (local.length === 0) return;
    const data = await apiFetch<Sale[]>('/sales');
    const serverIds = new Set(data.map(s => s.id));
    const unsynced = local.filter(s => !serverIds.has(s.id));
    if (unsynced.length === 0) return;
    logInfo('Syncing cached sales to server', { count: unsynced.length });
    const syncedIds = new Set<string>();
    for (const sale of unsynced) {
      try {
        await apiFetch<{ ok: boolean }>('/sales', {
          method: 'POST',
          body: JSON.stringify(sale),
          headers: { 'x-idempotency-key': String(sale.id) },
        });
        syncedIds.add(sale.id);
        logDebug('Cached sale synced', { saleId: sale.id });
      } catch (e) {
        logWarn('Failed to sync cached sale', { error: e, saleId: sale.id });
      }
    }
    if (syncedIds.size > 0) {
      const remaining = local.filter(s => !syncedIds.has(s.id));
      await AsyncStorage.setItem('tpv:sales', JSON.stringify(remaining));
      logInfo('Synced sales removed from local cache', { synced: syncedIds.size, remaining: remaining.length });
    }
  } catch (e) {
    logError('Error syncing cached sales', { error: e });
  }
}

export async function fetchSales(): Promise<Sale[]> {
  try {
    const data = await apiFetch<Sale[]>('/sales');
    processPendingSales();
    syncCachedSales();
    const cached = await AsyncStorage.getItem('tpv:sales');
    const local = cached ? JSON.parse(cached) : [];
    const ids = new Set(data.map(s => s.id));
    const merged = [...data, ...local.filter((s: Sale) => !ids.has(s.id))]
      .sort((a, b) => (b.closedAt || 0) - (a.closedAt || 0));
    await AsyncStorage.setItem('tpv:sales', JSON.stringify(merged));
    logInfo('Sales fetched and merged with cache', { serverCount: data.length, localCount: local.length, mergedCount: merged.length });
    return merged;
  } catch (e) {
    logWarn('Failed to fetch sales from server, using cache', { error: e });
    const cached = await AsyncStorage.getItem('tpv:sales');
    const local = cached ? JSON.parse(cached) : [];
    logInfo('Returning cached sales', { count: local.length });
    return local;
  }
}

export async function fetchGestoriaOperations(): Promise<GestoriaOperationsResponse> {
  return apiFetch<GestoriaOperationsResponse>('/gestoria?action=operations');
}

export async function fetchGestoriaSettings(): Promise<Record<string, string>> {
  return apiFetch('/gestoria?action=settings');
}

export async function saveGestoriaSettings(settings: Record<string, string>): Promise<{ ok: boolean }> {
  return apiFetch('/gestoria', { method: 'PUT', body: JSON.stringify({ action: 'settings', settings }) });
}

export async function fetchGestoriaDocuments(type: string): Promise<GestoriaDocument[]> {
  return apiFetch(`/gestoria?action=documents&type=${type}`);
}

export async function saveGestoriaDocument(doc: Record<string, unknown>): Promise<{ ok: boolean }> {
  return apiFetch('/gestoria', { method: 'POST', body: JSON.stringify({ action: 'document', document: doc }) });
}

export async function deleteGestoriaDocument(id: string): Promise<{ ok: boolean }> {
  return apiFetch('/gestoria', { method: 'DELETE', body: JSON.stringify({ action: 'document', id }) });
}

export async function confirmGestoriaDocument(id: string): Promise<{ ok: boolean }> {
  return apiFetch('/gestoria', { method: 'PUT', body: JSON.stringify({ action: 'confirm', id }) });
}

export async function fetchGestoriaPayrolls(): Promise<GestoriaPayroll[]> {
  return apiFetch('/gestoria?action=payrolls');
}

export async function saveGestoriaPayroll(payroll: Record<string, unknown>): Promise<{ ok: boolean }> {
  return apiFetch('/gestoria', { method: 'POST', body: JSON.stringify({ action: 'payroll', payroll }) });
}

export async function deleteGestoriaPayroll(id: string): Promise<{ ok: boolean }> {
  return apiFetch('/gestoria', { method: 'DELETE', body: JSON.stringify({ action: 'payroll', id }) });
}

export async function fetchGestoriaTaxModels(): Promise<GestoriaTaxModel[]> {
  return apiFetch('/gestoria?action=taxmodels');
}

export async function calculateGestoriaTaxModel(modelCode: string, year: number, quarter: number): Promise<{ data: Record<string, unknown> }> {
  return apiFetch('/gestoria', { method: 'POST', body: JSON.stringify({ action: 'calculate', modelCode, year, quarter }) });
}

export async function updateTaxModelStatus(id: string, status: string): Promise<{ ok: boolean }> {
  return apiFetch('/gestoria', { method: 'PUT', body: JSON.stringify({ action: 'status', id, status }) });
}

export async function fetchGestoriaAuthorization(): Promise<GestoriaAuthorization | null> {
  return apiFetch('/gestoria?action=authorization');
}

export async function saveGestoriaAuthorization(data: Record<string, unknown>): Promise<{ ok: boolean }> {
  return apiFetch('/gestoria', { method: 'PUT', body: JSON.stringify({ action: 'authorization', ...data }) });
}

export async function fetchRealtimeToken(): Promise<{ token: string }> {
  return apiFetch<{ token: string }>('/realtime/token');
}
