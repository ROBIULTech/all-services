// Browser-side Firestore-compatible adapter backed by /api/db (Supabase PostgreSQL on server)

export class CompatTimestamp {
  seconds: number;
  nanoseconds: number;
  private _date: Date;

  constructor(seconds: number, nanoseconds = 0) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
    this._date = new Date(seconds * 1000 + Math.floor(nanoseconds / 1_000_000));
  }

  static now() {
    return CompatTimestamp.fromDate(new Date());
  }

  static fromDate(date: Date) {
    const ms = date.getTime();
    return new CompatTimestamp(Math.floor(ms / 1000), (ms % 1000) * 1_000_000);
  }

  static fromMillis(ms: number) {
    return CompatTimestamp.fromDate(new Date(ms));
  }

  toDate(): Date {
    return new Date(this._date.getTime());
  }

  toMillis(): number {
    return this._date.getTime();
  }

  valueOf(): number {
    return this._date.getTime();
  }

  toJSON(): string {
    return this._date.toISOString();
  }

  toString(): string {
    return this._date.toISOString();
  }
}

export { CompatTimestamp as Timestamp };

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function hydrateDocData(val: any): any {
  if (val === null || val === undefined) return val;
  if (typeof val === 'string' && ISO_DATE_REGEX.test(val)) {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) {
      return CompatTimestamp.fromDate(d);
    }
  }
  if (Array.isArray(val)) return val.map(hydrateDocData);
  if (typeof val === 'object') {
    if (
      typeof val.seconds === 'number' &&
      typeof val.nanoseconds === 'number' &&
      Object.keys(val).length <= 2
    ) {
      return new CompatTimestamp(val.seconds, val.nanoseconds);
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = hydrateDocData(v);
    }
    return out;
  }
  return val;
}

function serializeForApi(val: any): any {
  if (val === null || val === undefined) return val;
  if (val && typeof val === 'object' && val.__serverTimestamp === true) {
    return { __serverTimestamp: true };
  }
  if (val instanceof CompatTimestamp || typeof val?.toDate === 'function') {
    return val.toDate().toISOString();
  }
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (Array.isArray(val)) return val.map(serializeForApi);
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        out[k] = serializeForApi(v);
      }
    }
    return out;
  }
  return val;
}

function generateId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  const bytes = new Uint8Array(20);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 20; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < 20; i++) {
    id += chars[bytes[i] % chars.length];
  }
  return id;
}

async function callDbApi(payload: any): Promise<any> {
  const res = await fetch('/api/db', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Database API error (${res.status}): invalid server response`);
  }
  if (!res.ok || parsed?.success === false) {
    throw new Error(parsed?.error || `Database error (${res.status})`);
  }
  return parsed?.data ?? parsed;
}

// Local event emitter for instant intra-tab reactivity on mutations
type ListenerCb = () => void;
const collectionListeners = new Map<string, Set<ListenerCb>>();

function notifyCollection(collectionName: string) {
  const listeners = collectionListeners.get(collectionName);
  if (!listeners) return;
  listeners.forEach((cb) => {
    try {
      cb();
    } catch (_) {}
  });
}

export const supabaseCompatDb = { __isSupabaseCompatDb: true };

export function serverTimestamp() {
  return { __serverTimestamp: true };
}

export function collection(_db: any, name: string) {
  return { __type: 'collection' as const, name };
}

export function doc(dbOrCol: any, nameOrId?: string, maybeId?: string) {
  if (dbOrCol?.__type === 'collection') {
    return {
      __type: 'doc' as const,
      collection: dbOrCol.name,
      id: nameOrId ? String(nameOrId) : generateId(),
    };
  }
  return {
    __type: 'doc' as const,
    collection: String(nameOrId || ''),
    id: maybeId ? String(maybeId) : generateId(),
  };
}

export function where(field: string, op: '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in', value: any) {
  return { __constraint: 'where' as const, field, op, value };
}

export function orderBy(field: string, dir: 'asc' | 'desc' = 'asc') {
  return { __constraint: 'orderBy' as const, field, dir };
}

export function limit(count: number) {
  return { __constraint: 'limit' as const, count };
}

export function query(colRef: any, ...constraints: any[]) {
  const filters: any[] = [];
  const orders: any[] = [];
  let limitCount = 0;
  for (const c of constraints) {
    if (!c) continue;
    if (c.__constraint === 'where') filters.push({ field: c.field, op: c.op, value: c.value });
    else if (c.__constraint === 'orderBy') orders.push({ field: c.field, dir: c.dir });
    else if (c.__constraint === 'limit') limitCount = c.count;
  }
  return {
    __type: 'query' as const,
    collection: colRef.name,
    filters,
    orders,
    limitCount,
  };
}

export async function getDoc(docRef: any) {
  const res = await callDbApi({
    op: 'getDoc',
    collection: docRef.collection,
    id: docRef.id,
  });
  const hydrated = res.exists && res.data ? hydrateDocData(res.data) : undefined;
  return {
    id: docRef.id,
    ref: docRef,
    exists: () => Boolean(res.exists),
    data: () => hydrated,
  };
}

export async function getDocFromServer(docRef: any) {
  return getDoc(docRef);
}

export async function getDocs(qOrColRef: any) {
  const collectionName = qOrColRef.__type === 'collection' ? qOrColRef.name : qOrColRef.collection;
  const res = await callDbApi({
    op: 'getDocs',
    collection: collectionName,
    filters: qOrColRef.filters || [],
    orders: qOrColRef.orders || [],
    limitCount: qOrColRef.limitCount || 0,
  });
  const docs = (res.docs || []).map((d: any) => {
    const ref = { __type: 'doc' as const, collection: collectionName, id: d.id };
    const hydrated = hydrateDocData(d.data);
    return {
      id: d.id,
      ref,
      exists: () => true,
      data: () => hydrated,
    };
  });
  return {
    empty: docs.length === 0,
    size: docs.length,
    docs,
    forEach: (cb: (doc: any) => void) => docs.forEach(cb),
  };
}

export async function setDoc(docRef: any, data: any, options?: { merge?: boolean }) {
  await callDbApi({
    op: 'setDoc',
    collection: docRef.collection,
    id: docRef.id,
    data: serializeForApi(data),
    merge: Boolean(options?.merge),
  });
  notifyCollection(docRef.collection);
}

export async function addDoc(colRef: any, data: any) {
  const res = await callDbApi({
    op: 'addDoc',
    collection: colRef.name,
    data: serializeForApi(data),
  });
  notifyCollection(colRef.name);
  return {
    __type: 'doc' as const,
    collection: colRef.name,
    id: res.id,
  };
}

export async function updateDoc(docRef: any, data: any) {
  await callDbApi({
    op: 'updateDoc',
    collection: docRef.collection,
    id: docRef.id,
    data: serializeForApi(data),
  });
  notifyCollection(docRef.collection);
}

export async function deleteDoc(docRef: any) {
  await callDbApi({
    op: 'deleteDoc',
    collection: docRef.collection,
    id: docRef.id,
  });
  notifyCollection(docRef.collection);
}

export function writeBatch(_db: any) {
  const ops: any[] = [];
  const touchedCollections = new Set<string>();
  return {
    set(docRef: any, data: any, options?: { merge?: boolean }) {
      touchedCollections.add(docRef.collection);
      ops.push({
        type: 'set',
        collection: docRef.collection,
        id: docRef.id,
        data: serializeForApi(data),
        merge: Boolean(options?.merge),
      });
    },
    update(docRef: any, data: any) {
      touchedCollections.add(docRef.collection);
      ops.push({
        type: 'update',
        collection: docRef.collection,
        id: docRef.id,
        data: serializeForApi(data),
      });
    },
    delete(docRef: any) {
      touchedCollections.add(docRef.collection);
      ops.push({
        type: 'delete',
        collection: docRef.collection,
        id: docRef.id,
      });
    },
    async commit() {
      if (ops.length === 0) return;
      await callDbApi({ op: 'writeBatch', ops });
      touchedCollections.forEach((col) => notifyCollection(col));
    },
  };
}

export function onSnapshot(
  target: any,
  onNext: (snapshot: any) => void,
  onError?: (error: any) => void
) {
  let active = true;
  const collectionName = target.__type === 'doc' ? target.collection : target.collection || target.name;

  const fetchLatest = async () => {
    if (!active) return;
    try {
      const snap = target.__type === 'doc' ? await getDoc(target) : await getDocs(target);
      if (active) onNext(snap);
    } catch (err) {
      if (active && onError) onError(err);
    }
  };

  fetchLatest();
  const intervalId = setInterval(fetchLatest, 15000);

  let listeners = collectionListeners.get(collectionName);
  if (!listeners) {
    listeners = new Set();
    collectionListeners.set(collectionName, listeners);
  }
  listeners.add(fetchLatest);

  return () => {
    active = false;
    clearInterval(intervalId);
    listeners?.delete(fetchLatest);
  };
}
