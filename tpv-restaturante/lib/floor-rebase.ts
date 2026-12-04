import { FloorPutBodySchema } from './schemas/floorSchema';

const MISSING = Symbol('missing');
type MaybeValue = unknown | typeof MISSING;
type MergeResult = { ok: true; value: MaybeValue } | { ok: false };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMissing(value: MaybeValue): value is typeof MISSING {
  return value === MISSING;
}

function deepEqual(a: MaybeValue, b: MaybeValue): boolean {
  if (a === b) return true;
  if (isMissing(a) || isMissing(b) || typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, index) => deepEqual(value, b[index]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keysA = Object.keys(a).sort();
    const keysB = Object.keys(b).sort();
    return keysA.length === keysB.length &&
      keysA.every((key, index) => key === keysB[index] && deepEqual(a[key], b[key]));
  }
  return a === b;
}

function mergeValue(base: MaybeValue, local: MaybeValue, remote: MaybeValue): MergeResult {
  if (deepEqual(local, base)) return { ok: true, value: remote };
  if (deepEqual(remote, base) || deepEqual(local, remote)) return { ok: true, value: local };

  const baseRecord = isRecord(base) ? base : {};
  if (!isMissing(local) && isRecord(local) && !isMissing(remote) && isRecord(remote) &&
      (isMissing(base) || isRecord(base))) {
    const merged: Record<string, unknown> = {};
    const keys = new Set([...Object.keys(baseRecord), ...Object.keys(local), ...Object.keys(remote)]);
    for (const key of keys) {
      const value = mergeValue(
        Object.prototype.hasOwnProperty.call(baseRecord, key) ? baseRecord[key] : MISSING,
        Object.prototype.hasOwnProperty.call(local, key) ? local[key] : MISSING,
        Object.prototype.hasOwnProperty.call(remote, key) ? remote[key] : MISSING,
      );
      if (!value.ok) return value;
      if (!isMissing(value.value)) merged[key] = value.value;
    }
    return { ok: true, value: merged };
  }

  return { ok: false };
}

function mapById(values: unknown[]): Map<string, Record<string, unknown>> | null {
  const result = new Map<string, Record<string, unknown>>();
  for (const value of values) {
    if (!isRecord(value) || (typeof value.id !== 'string' && typeof value.id !== 'number')) return null;
    const id = String(value.id);
    if (result.has(id)) return null;
    result.set(id, value);
  }
  return result;
}

function mergeEntityArrays(
  baseValues: unknown[],
  localValues: unknown[],
  remoteValues: unknown[],
  field: string,
): { ok: true; values: Record<string, unknown>[] } | { ok: false; reason: string } {
  const base = mapById(baseValues);
  const local = mapById(localValues);
  const remote = mapById(remoteValues);
  if (!base || !local || !remote) return { ok: false, reason: `${field}: identificadores inválidos o duplicados` };

  const ids = new Set([...remote.keys(), ...local.keys(), ...base.keys()]);
  const mergedById = new Map<string, Record<string, unknown>>();
  for (const id of ids) {
    const result = mergeValue(base.get(id) ?? MISSING, local.get(id) ?? MISSING, remote.get(id) ?? MISSING);
    if (!result.ok) return { ok: false, reason: `${field}.${id}: edición concurrente` };
    if (!isMissing(result.value)) {
      if (!isRecord(result.value)) return { ok: false, reason: `${field}.${id}: formato inválido` };
      mergedById.set(id, result.value);
    }
  }

  const orderedIds = [...remote.keys(), ...local.keys()].filter((id, index, all) =>
    all.indexOf(id) === index && mergedById.has(id));
  const values: Record<string, unknown>[] = [];
  for (const id of orderedIds) {
    const value = mergedById.get(id);
    if (value) values.push(value);
  }
  return { ok: true, values };
}

function mergeEntityRecords(
  baseValue: unknown,
  localValue: unknown,
  remoteValue: unknown,
): { ok: true; value: Record<string, Record<string, unknown>> } | { ok: false; reason: string } {
  if (!isRecord(baseValue) || !isRecord(localValue) || !isRecord(remoteValue)) {
    return { ok: false, reason: 'orders: formato inválido' };
  }

  const keys = new Set([...Object.keys(remoteValue), ...Object.keys(localValue), ...Object.keys(baseValue)]);
  const result: Record<string, Record<string, unknown>> = {};
  for (const key of keys) {
    const merged = mergeValue(
      Object.prototype.hasOwnProperty.call(baseValue, key) ? baseValue[key] : MISSING,
      Object.prototype.hasOwnProperty.call(localValue, key) ? localValue[key] : MISSING,
      Object.prototype.hasOwnProperty.call(remoteValue, key) ? remoteValue[key] : MISSING,
    );
    if (!merged.ok) return { ok: false, reason: `orders.${key}: edición concurrente` };
    if (!isMissing(merged.value)) {
      if (!isRecord(merged.value)) return { ok: false, reason: `orders.${key}: formato inválido` };
      result[key] = merged.value;
    }
  }
  return { ok: true, value: result };
}

export type FloorRebaseResult =
  | { ok: true; floor: Record<string, unknown> }
  | { ok: false; reason: string };

export function rebaseFloorSnapshot(baseValue: unknown, localValue: unknown, remoteValue: unknown): FloorRebaseResult {
  const base = FloorPutBodySchema.safeParse(baseValue);
  const local = FloorPutBodySchema.safeParse(localValue);
  const remote = FloorPutBodySchema.safeParse(remoteValue);
  if (!base.success || !local.success || !remote.success) {
    return { ok: false, reason: 'No se pudo validar la base, el cambio local o el piso del servidor' };
  }

  const tables = mergeEntityArrays(base.data.tables, local.data.tables, remote.data.tables, 'tables');
  if (!tables.ok) return tables;
  const orders = mergeEntityRecords(base.data.orders, local.data.orders, remote.data.orders);
  if (!orders.ok) return orders;

  const merged: Record<string, unknown> = {
    ...remote.data,
    tables: tables.values,
    orders: orders.value,
  };
  for (const key of ['zones', 'background'] as const) {
    const field = mergeValue(
      Object.prototype.hasOwnProperty.call(base.data, key) ? base.data[key] : MISSING,
      Object.prototype.hasOwnProperty.call(local.data, key) ? local.data[key] : MISSING,
      Object.prototype.hasOwnProperty.call(remote.data, key) ? remote.data[key] : MISSING,
    );
    if (!field.ok) return { ok: false, reason: `${key}: edición concurrente` };
    if (isMissing(field.value)) delete merged[key];
    else merged[key] = field.value;
  }
  return { ok: true, floor: merged };
}
