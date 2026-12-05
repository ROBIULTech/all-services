import { createClient, SupabaseClient } from "@supabase/supabase-js";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { initializeApp, getApps } from "firebase/app";
import {
  getFirestore,
  collection as fsCollection,
  doc as fsDoc,
  query as fsQuery,
  where as fsWhere,
  orderBy as fsOrderBy,
  limit as fsLimit,
  getDoc as fsGetDoc,
  getDocs as fsGetDocs,
  setDoc as fsSetDoc,
  addDoc as fsAddDoc,
  updateDoc as fsUpdateDoc,
  deleteDoc as fsDeleteDoc,
  writeBatch as fsWriteBatch,
  serverTimestamp as fsServerTimestamp,
  Firestore,
} from "firebase/firestore";

const TABLE_MAP: Record<string, string> = {
  users: "users",
  products: "products",
  orders: "orders",
  settings: "settings",
  trash: "trash",
  sessions: "sessions",
  login_history: "login_history",
  archived_users: "archived_users",
  subAdmins: "sub_admins",
  sub_admins: "sub_admins",
};

const TOP_LEVEL_COLUMNS: Record<string, Record<string, string>> = {
  users: {
    uid: "uid",
    email: "email",
    whatsapp: "whatsapp",
    role: "role",
    balance: "balance",
    createdAt: "created_at",
  },
  products: {
    category: "category",
    isActive: "is_active",
    displayOrder: "display_order",
  },
  orders: {
    uid: "uid",
    serviceId: "service_id",
    status: "status",
    createdAt: "created_at",
  },
  settings: {},
  trash: {
    type: "type",
    "data.uid": "data_uid",
    deletedAt: "deleted_at",
  },
  sessions: {
    uid: "uid",
    active: "active",
    createdAt: "created_at",
  },
  login_history: {
    uid: "uid",
    timestamp: "timestamp",
  },
  archived_users: {
    archivedAt: "archived_at",
  },
  sub_admins: {},
};

let cachedClient: SupabaseClient | null = null;
let cachedCredsKey = "";

export function isSupabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
}

export function getSupabaseClient(): SupabaseClient {
  const url = String(process.env.SUPABASE_URL || "").trim();
  const key = String(process.env.SUPABASE_SECRET_KEY || "").trim();
  if (!url || !key) {
    throw new Error(
      "Supabase is not configured. Please set SUPABASE_URL and SUPABASE_SECRET_KEY in environment variables."
    );
  }
  const credsKey = `${url}::${key.slice(0, 12)}`;
  if (!cachedClient || cachedCredsKey !== credsKey) {
    cachedClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    cachedCredsKey = credsKey;
  }
  return cachedClient;
}

function resolveTable(collectionName: string): string {
  const table = TABLE_MAP[String(collectionName || "").trim()];
  if (!table) {
    throw new Error(`Invalid collection name: ${collectionName}`);
  }
  return table;
}

function normalizeIsoTimestamp(v: any): string {
  if (!v) return new Date().toISOString();
  if (typeof v === "string") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
  }
  if (typeof v?.toDate === "function") return v.toDate().toISOString();
  if (typeof v === "object" && typeof v.seconds === "number") {
    return new Date(v.seconds * 1000).toISOString();
  }
  return new Date().toISOString();
}

export function resolveWritePayload(val: any): any {
  if (val === null || val === undefined) return val;
  if (val && typeof val === "object" && val.__serverTimestamp === true) {
    return new Date().toISOString();
  }
  if (val instanceof Date) return val.toISOString();
  if (typeof val?.toDate === "function") return val.toDate().toISOString();
  if (
    typeof val === "object" &&
    typeof val.seconds === "number" &&
    typeof val.nanoseconds === "number" &&
    Object.keys(val).length <= 2
  ) {
    return new Date(val.seconds * 1000).toISOString();
  }
  if (Array.isArray(val)) return val.map(resolveWritePayload);
  if (typeof val === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        out[k] = resolveWritePayload(v);
      }
    }
    return out;
  }
  return val;
}

function buildRow(table: string, id: string, cleanData: Record<string, any>): Record<string, any> {
  if (table === "users") {
    return {
      id,
      uid: cleanData.uid || id,
      email: cleanData.email ?? null,
      whatsapp: cleanData.whatsapp ?? null,
      role: cleanData.role ?? "user",
      balance: Number(cleanData.balance ?? 0),
      created_at: normalizeIsoTimestamp(cleanData.createdAt),
      data: cleanData,
    };
  }
  if (table === "products") {
    return {
      id,
      category: cleanData.category ?? null,
      is_active: cleanData.isActive !== false,
      display_order: Number(cleanData.displayOrder ?? 0) || 0,
      data: cleanData,
    };
  }
  if (table === "orders") {
    return {
      id,
      uid: cleanData.uid ?? null,
      service_id: Number(cleanData.serviceId ?? 0) || null,
      status: cleanData.status ?? "pending",
      created_at: normalizeIsoTimestamp(cleanData.createdAt),
      data: cleanData,
    };
  }
  if (table === "trash") {
    return {
      id,
      type: cleanData.type ?? null,
      data_uid: cleanData.data?.uid ?? null,
      deleted_at: normalizeIsoTimestamp(cleanData.deletedAt),
      data: cleanData,
    };
  }
  if (table === "sessions") {
    return {
      id,
      uid: cleanData.uid ?? null,
      active: cleanData.active !== false,
      created_at: normalizeIsoTimestamp(cleanData.createdAt),
      data: cleanData,
    };
  }
  if (table === "login_history") {
    return {
      id,
      uid: cleanData.uid ?? null,
      timestamp: normalizeIsoTimestamp(cleanData.timestamp),
      data: cleanData,
    };
  }
  if (table === "archived_users") {
    return {
      id,
      archived_at: normalizeIsoTimestamp(cleanData.archivedAt),
      data: cleanData,
    };
  }
  return { id, data: cleanData };
}

function applyDotUpdates(existing: Record<string, any>, updates: Record<string, any>): Record<string, any> {
  const next = { ...existing };
  for (const [key, rawVal] of Object.entries(updates)) {
    const val = resolveWritePayload(rawVal);
    if (key.includes(".")) {
      const parts = key.split(".");
      let curr = next;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!curr[parts[i]] || typeof curr[parts[i]] !== "object") {
          curr[parts[i]] = {};
        } else {
          curr[parts[i]] = { ...curr[parts[i]] };
        }
        curr = curr[parts[i]];
      }
      curr[parts[parts.length - 1]] = val;
    } else {
      next[key] = val;
    }
  }
  return next;
}

export interface DbFilter {
  field: string;
  op: "==" | "!=" | "<" | "<=" | ">" | ">=" | "in";
  value: any;
}

export interface DbOrder {
  field: string;
  dir: "asc" | "desc";
}

let cachedFallbackDb: Firestore | null | undefined = undefined;
let warnedFallback = false;

function getFallbackFirestore(): Firestore | null {
  if (cachedFallbackDb !== undefined) return cachedFallbackDb;
  try {
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (!fs.existsSync(configPath)) {
      cachedFallbackDb = null;
      return null;
    }
    const cfg = JSON.parse(fs.readFileSync(configPath, "utf-8"));
    const existing = getApps().find((a) => a.name === "server-fallback");
    const app = existing || initializeApp(cfg, "server-fallback");
    cachedFallbackDb = cfg.firestoreDatabaseId
      ? getFirestore(app, cfg.firestoreDatabaseId)
      : getFirestore(app);
    return cachedFallbackDb;
  } catch (err: any) {
    console.error("[DB] Failed to initialize Firestore fallback:", err?.message || err);
    cachedFallbackDb = null;
    return null;
  }
}

function serializeFallbackRead(val: any): any {
  if (val === null || val === undefined) return val;
  if (typeof val?.toDate === "function") return val.toDate().toISOString();
  if (
    typeof val === "object" &&
    typeof val.seconds === "number" &&
    typeof val.nanoseconds === "number" &&
    Object.keys(val).length <= 2
  ) {
    return new Date(val.seconds * 1000).toISOString();
  }
  if (Array.isArray(val)) return val.map(serializeFallbackRead);
  if (typeof val === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) out[k] = serializeFallbackRead(v);
    }
    return out;
  }
  return val;
}

function toFallbackWritePayload(val: any): any {
  if (val === null || val === undefined) return val;
  if (val && typeof val === "object" && val.__serverTimestamp === true) {
    return fsServerTimestamp();
  }
  if (Array.isArray(val)) return val.map(toFallbackWritePayload);
  if (typeof val === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) out[k] = toFallbackWritePayload(v);
    }
    return out;
  }
  return val;
}

export interface DbExecOptions {
  allowSystemUserCreate?: boolean;
}

function isAllowedBootstrapUser(id: string, data: Record<string, any>): boolean {
  const email = String(data?.email || "").trim().toLowerCase();
  if (id === "admin-user-id" && email === "secure.node.admin@gmail.com") return true;
  if (id === "test-user-id" && email === "user@gmail.com") return true;
  return false;
}

async function executeFirestoreFallbackOp(body: any, options?: DbExecOptions): Promise<any> {
  const fdb = getFallbackFirestore();
  if (!fdb) {
    throw new Error(
      "Database is not configured. Please set SUPABASE_URL and SUPABASE_SECRET_KEY in environment variables."
    );
  }

  const op = String(body?.op || "").trim();

  if (op === "writeBatch") {
    const ops = Array.isArray(body?.ops) ? body.ops : [];
    for (const item of ops) {
      const colName = String(item?.collection || "").trim();
      resolveTable(colName);
      if (colName === "users") {
        const mappedOp = item.type === "set" ? "setDoc" : item.type === "update" ? "updateDoc" : "deleteDoc";
        await executeFirestoreFallbackOp(
          { op: mappedOp, collection: colName, id: item.id, data: item.data, merge: item.merge },
          options
        );
      }
    }
    const batch = fsWriteBatch(fdb);
    for (const item of ops) {
      const colName = String(item?.collection || "").trim();
      if (colName === "users") continue;
      const docId = String(item?.id || "").trim();
      const ref = fsDoc(fdb, colName, docId);
      if (item.type === "set") {
        batch.set(ref, toFallbackWritePayload(item.data || {}), { merge: Boolean(item.merge) });
      } else if (item.type === "update") {
        batch.update(ref, toFallbackWritePayload(item.data || {}));
      } else if (item.type === "delete") {
        batch.delete(ref);
      }
    }
    await batch.commit();
    return { ok: true };
  }

  const collectionName = String(body?.collection || "").trim();
  resolveTable(collectionName);
  const id = body?.id !== undefined && body?.id !== null ? String(body.id).trim() : "";

  if (op === "getDoc") {
    if (!id) throw new Error("Document ID is required");
    const snap = await fsGetDoc(fsDoc(fdb, collectionName, id));
    if (!snap.exists()) return { exists: false, id, data: null };
    return { exists: true, id: snap.id, data: serializeFallbackRead(snap.data()) };
  }

  if (op === "getDocs") {
    const constraints: any[] = [];
    const filters: DbFilter[] = Array.isArray(body?.filters) ? body.filters : [];
    for (const f of filters) {
      const field = String(f.field || "").trim();
      if (!/^[a-zA-Z0-9_.]+$/.test(field)) throw new Error(`Invalid filter field: ${field}`);
      constraints.push(fsWhere(field, f.op as any, f.value));
    }
    const orders: DbOrder[] = Array.isArray(body?.orders) ? body.orders : [];
    for (const o of orders) {
      const field = String(o.field || "").trim();
      if (!/^[a-zA-Z0-9_.]+$/.test(field)) throw new Error(`Invalid order field: ${field}`);
      constraints.push(fsOrderBy(field, o.dir === "desc" ? "desc" : "asc"));
    }
    const limitCount = Number(body?.limitCount || 0);
    if (limitCount > 0 && Number.isFinite(limitCount)) {
      constraints.push(fsLimit(Math.min(limitCount, 500)));
    }
    const q = constraints.length > 0
      ? fsQuery(fsCollection(fdb, collectionName), ...constraints)
      : fsCollection(fdb, collectionName);
    const snap = await fsGetDocs(q);
    return {
      docs: snap.docs.map((d) => ({ id: d.id, data: serializeFallbackRead(d.data()) })),
    };
  }

  if (op === "setDoc") {
    if (!id) throw new Error("Document ID is required");
    const isMerge = Boolean(body?.merge);
    if (collectionName === "users") {
      const existingSnap = await fsGetDoc(fsDoc(fdb, "users", id));
      const exists = existingSnap.exists();
      if (isMerge && !exists) {
        throw new Error("Invalid operation: User profile does not exist");
      }
      if (!isMerge && !exists && !options?.allowSystemUserCreate) {
        const incoming = body?.data || {};
        if (!isAllowedBootstrapUser(id, incoming)) {
          const trashSnap = await fsGetDoc(fsDoc(fdb, "trash", id));
          const isTrashUserRestore = trashSnap.exists() && trashSnap.data()?.type === "user";
          if (!isTrashUserRestore) {
            throw new Error("Unauthorized user creation: Registration requires WhatsApp and email verification");
          }
        }
      }
    }
    const payload = toFallbackWritePayload(body?.data || {});
    await fsSetDoc(fsDoc(fdb, collectionName, id), payload, { merge: isMerge });
    return { id, data: resolveWritePayload(body?.data || {}) };
  }

  if (op === "addDoc") {
    if (collectionName === "users") {
      throw new Error("Invalid operation: Direct user creation is not allowed");
    }
    const payload = toFallbackWritePayload(body?.data || {});
    const ref = await fsAddDoc(fsCollection(fdb, collectionName), payload);
    return { id: ref.id, data: resolveWritePayload(body?.data || {}) };
  }

  if (op === "updateDoc") {
    if (!id) throw new Error("Document ID is required");
    const payload = toFallbackWritePayload(body?.data || {});
    await fsUpdateDoc(fsDoc(fdb, collectionName, id), payload);
    return { id, data: resolveWritePayload(body?.data || {}) };
  }

  if (op === "deleteDoc") {
    if (!id) throw new Error("Document ID is required");
    await fsDeleteDoc(fsDoc(fdb, collectionName, id));
    return { ok: true };
  }

  throw new Error(`Unsupported db operation: ${op}`);
}

export async function executeSupabaseDbOp(body: any, options?: DbExecOptions): Promise<any> {
  if (!isSupabaseConfigured()) {
    if (!warnedFallback) {
      warnedFallback = true;
      console.warn(
        "[DB] SUPABASE_URL / SUPABASE_SECRET_KEY not set in environment; using Firestore fallback."
      );
    }
    return executeFirestoreFallbackOp(body, options);
  }

  const supabase = getSupabaseClient();
  const op = String(body?.op || "").trim();

  if (op === "writeBatch") {
    const ops = Array.isArray(body?.ops) ? body.ops : [];
    for (const item of ops) {
      await executeSupabaseDbOp(
        {
          op: item.type === "set" ? "setDoc" : item.type === "update" ? "updateDoc" : "deleteDoc",
          collection: item.collection,
          id: item.id,
          data: item.data,
          merge: item.merge,
        },
        options
      );
    }
    return { ok: true };
  }

  const collectionName = String(body?.collection || "").trim();
  const table = resolveTable(collectionName);
  const id = body?.id !== undefined && body?.id !== null ? String(body.id).trim() : "";

  if (op === "getDoc") {
    if (!id) throw new Error("Document ID is required");
    const { data, error } = await supabase.from(table).select("id, data").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return { exists: false, id, data: null };
    return { exists: true, id: data.id, data: data.data };
  }

  if (op === "getDocs") {
    let q: any = supabase.from(table).select("id, data");
    const filters: DbFilter[] = Array.isArray(body?.filters) ? body.filters : [];
    const colMap = TOP_LEVEL_COLUMNS[table] || {};

    for (const f of filters) {
      const field = String(f.field || "").trim();
      if (!/^[a-zA-Z0-9_.]+$/.test(field)) {
        throw new Error(`Invalid filter field: ${field}`);
      }
      const mappedCol = colMap[field];
      const targetCol = mappedCol
        ? mappedCol
        : field.includes(".")
          ? `data->${field.split(".").slice(0, -1).join("->")}->>${field.split(".").slice(-1)[0]}`
          : `data->>${field}`;

      const value = mappedCol ? f.value : typeof f.value === "boolean" || typeof f.value === "number" ? String(f.value) : f.value;
      if (f.op === "==") q = q.eq(targetCol, value);
      else if (f.op === "!=") q = q.neq(targetCol, value);
      else if (f.op === "<") q = q.lt(targetCol, value);
      else if (f.op === "<=") q = q.lte(targetCol, value);
      else if (f.op === ">") q = q.gt(targetCol, value);
      else if (f.op === ">=") q = q.gte(targetCol, value);
      else if (f.op === "in" && Array.isArray(f.value)) {
        q = q.in(targetCol, mappedCol ? f.value : f.value.map(String));
      }
    }

    const orders: DbOrder[] = Array.isArray(body?.orders) ? body.orders : [];
    for (const o of orders) {
      const field = String(o.field || "").trim();
      if (!/^[a-zA-Z0-9_.]+$/.test(field)) {
        throw new Error(`Invalid order field: ${field}`);
      }
      const targetCol = colMap[field] || `data->>${field}`;
      q = q.order(targetCol, { ascending: o.dir !== "desc" });
    }

    const limitCount = Number(body?.limitCount || 0);
    if (limitCount > 0 && Number.isFinite(limitCount)) {
      q = q.limit(Math.min(limitCount, 500));
    }

    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return {
      docs: (data || []).map((row: any) => ({ id: row.id, data: row.data })),
    };
  }

  if (op === "setDoc") {
    if (!id) throw new Error("Document ID is required");
    const cleanIncoming = resolveWritePayload(body?.data || {});
    const isMerge = Boolean(body?.merge);
    let finalData = cleanIncoming;

    if (table === "users") {
      const { data: existingRow } = await supabase.from("users").select("data").eq("id", id).maybeSingle();
      const hasExisting = Boolean(existingRow?.data && typeof existingRow.data === "object");

      if (isMerge) {
        if (!hasExisting) {
          throw new Error("Invalid operation: User profile does not exist");
        }
        finalData = { ...existingRow.data, ...cleanIncoming };
      } else if (!hasExisting && !options?.allowSystemUserCreate) {
        if (!isAllowedBootstrapUser(id, cleanIncoming)) {
          const { data: trashRow } = await supabase.from("trash").select("data").eq("id", id).maybeSingle();
          const isTrashUserRestore = trashRow?.data?.type === "user";
          if (!isTrashUserRestore) {
            throw new Error("Unauthorized user creation: Registration requires WhatsApp and email verification");
          }
        }
      }
    } else if (isMerge) {
      const { data: existingRow } = await supabase.from(table).select("data").eq("id", id).maybeSingle();
      if (existingRow?.data && typeof existingRow.data === "object") {
        finalData = { ...existingRow.data, ...cleanIncoming };
      }
    }

    const row = buildRow(table, id, finalData);
    const { error } = await supabase.from(table).upsert(row, { onConflict: "id" });
    if (error) throw new Error(error.message);
    return { id, data: finalData };
  }

  if (op === "addDoc") {
    if (table === "users") {
      throw new Error("Invalid operation: Direct user creation is not allowed");
    }
    const newId = crypto.randomBytes(12).toString("base64url");
    const cleanData = resolveWritePayload(body?.data || {});
    const row = buildRow(table, newId, cleanData);
    const { error } = await supabase.from(table).insert(row);
    if (error) throw new Error(error.message);
    return { id: newId, data: cleanData };
  }

  if (op === "updateDoc") {
    if (!id) throw new Error("Document ID is required");
    const { data: existingRow, error: readErr } = await supabase.from(table).select("data").eq("id", id).maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!existingRow) throw new Error(`Document ${collectionName}/${id} does not exist`);
    const nextData = applyDotUpdates(existingRow.data || {}, body?.data || {});
    const row = buildRow(table, id, nextData);
    const { error } = await supabase.from(table).upsert(row, { onConflict: "id" });
    if (error) throw new Error(error.message);
    return { id, data: nextData };
  }

  if (op === "deleteDoc") {
    if (!id) throw new Error("Document ID is required");
    const { error } = await supabase.from(table).delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true };
  }

  throw new Error(`Unsupported db operation: ${op}`);
}

// Firestore-compatible server API for server.ts
export const serverDb = { __isSupabaseServerDb: true };

export class ServerTimestamp {
  seconds: number;
  nanoseconds: number;
  private _date: Date;
  constructor(date: Date = new Date()) {
    this._date = date;
    this.seconds = Math.floor(date.getTime() / 1000);
    this.nanoseconds = (date.getTime() % 1000) * 1_000_000;
  }
  static now() {
    return new ServerTimestamp(new Date());
  }
  static fromDate(d: Date) {
    return new ServerTimestamp(d);
  }
  toDate() {
    return new Date(this._date.getTime());
  }
  toMillis() {
    return this._date.getTime();
  }
  toJSON() {
    return this._date.toISOString();
  }
}

export function serverTimestamp() {
  return { __serverTimestamp: true };
}

export function collection(_db: any, name: string) {
  return { __type: "collection", name };
}

export function doc(dbOrCol: any, nameOrId?: string, maybeId?: string) {
  if (dbOrCol?.__type === "collection") {
    return {
      __type: "doc",
      collection: dbOrCol.name,
      id: nameOrId || crypto.randomBytes(12).toString("base64url"),
    };
  }
  return {
    __type: "doc",
    collection: String(nameOrId || ""),
    id: maybeId ? String(maybeId) : crypto.randomBytes(12).toString("base64url"),
  };
}

export function where(field: string, op: DbFilter["op"], value: any) {
  return { __constraint: "where", field, op, value };
}

export function orderBy(field: string, dir: "asc" | "desc" = "asc") {
  return { __constraint: "orderBy", field, dir };
}

export function limit(count: number) {
  return { __constraint: "limit", count };
}

export function query(colRef: any, ...constraints: any[]) {
  const filters: DbFilter[] = [];
  const orders: DbOrder[] = [];
  let limitCount = 0;
  for (const c of constraints) {
    if (!c) continue;
    if (c.__constraint === "where") filters.push({ field: c.field, op: c.op, value: c.value });
    else if (c.__constraint === "orderBy") orders.push({ field: c.field, dir: c.dir });
    else if (c.__constraint === "limit") limitCount = c.count;
  }
  return { __type: "query", collection: colRef.name, filters, orders, limitCount };
}

export async function getDoc(docRef: any) {
  const res = await executeSupabaseDbOp({
    op: "getDoc",
    collection: docRef.collection,
    id: docRef.id,
  });
  return {
    id: docRef.id,
    ref: docRef,
    exists: () => Boolean(res.exists),
    data: () => res.data,
  };
}

export async function getDocs(qOrColRef: any) {
  const collectionName = qOrColRef.__type === "collection" ? qOrColRef.name : qOrColRef.collection;
  const res = await executeSupabaseDbOp({
    op: "getDocs",
    collection: collectionName,
    filters: qOrColRef.filters || [],
    orders: qOrColRef.orders || [],
    limitCount: qOrColRef.limitCount || 0,
  });
  const docs = (res.docs || []).map((d: any) => {
    const ref = { __type: "doc", collection: collectionName, id: d.id };
    return {
      id: d.id,
      ref,
      exists: () => true,
      data: () => d.data,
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
  await executeSupabaseDbOp({
    op: "setDoc",
    collection: docRef.collection,
    id: docRef.id,
    data,
    merge: Boolean(options?.merge),
  });
}

export async function addDoc(colRef: any, data: any) {
  const res = await executeSupabaseDbOp({
    op: "addDoc",
    collection: colRef.name,
    data,
  });
  return {
    id: res.id,
    collection: colRef.name,
    __type: "doc",
  };
}

export async function updateDoc(docRef: any, data: any) {
  await executeSupabaseDbOp({
    op: "updateDoc",
    collection: docRef.collection,
    id: docRef.id,
    data,
  });
}

export async function deleteDoc(docRef: any) {
  await executeSupabaseDbOp({
    op: "deleteDoc",
    collection: docRef.collection,
    id: docRef.id,
  });
}
