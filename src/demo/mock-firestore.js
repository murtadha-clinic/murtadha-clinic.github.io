// بديل firebase/firestore: قاعدة بيانات داخل الذاكرة مع اشتراكات لحظية، تُحفظ بـ localStorage إن أمكن
import { buildSeed } from './seed.js';
import { DEMO_KEY as KEY } from '../env.js';

export class Timestamp {
  constructor(ms) { this.ms = ms; this.seconds = Math.floor(ms / 1000); this.nanoseconds = 0; }
  toDate() { return new Date(this.ms); }
  toMillis() { return this.ms; }
}
const SERVER_TS = { __serverTs: true };
export const serverTimestamp = () => SERVER_TS;

const store = new Map(); // path -> data
const listeners = new Set();

/* ---------- نسخ وتطبيع القيم ---------- */
function norm(v) {
  if (v === SERVER_TS) return new Timestamp(Date.now());
  if (v instanceof Date) return new Timestamp(v.getTime());
  if (v instanceof Timestamp) return v;
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, norm(x)]));
  return v;
}
const clone = (v) => {
  if (v instanceof Timestamp) return new Timestamp(v.ms);
  if (Array.isArray(v)) return v.map(clone);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]));
  return v;
};

/* ---------- حفظ واسترجاع ---------- */
let saveT = null;
function persist() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify([...store], (k, v) => (v instanceof Timestamp ? { __ts: v.ms } : v)));
    } catch { /* التخزين غير متاح: نكمل بالذاكرة */ }
  }, 300);
}
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      JSON.parse(raw, (k, v) => (v && v.__ts ? new Timestamp(v.__ts) : v)).forEach(([p, d]) => store.set(p, d));
      if (store.size) return;
    }
  } catch { /* تجاهل */ }
  buildSeed().forEach(([p, d]) => store.set(p, norm(d)));
}
load();

export function _findUserByEmail(email) {
  for (const [p, d] of store) if (/^users\/[^/]+$/.test(p) && d.email === email) return { id: p.split('/')[1], ...d };
  return null;
}

/* ---------- مراجع ---------- */
const autoId = () => Math.random().toString(36).slice(2, 12);
const mkDoc = (path) => ({ kind: 'doc', path, id: path.split('/').pop() });
const mkCol = (path) => ({ kind: 'col', path });

export const initializeFirestore = () => ({ kind: 'db' });
export const persistentLocalCache = () => ({});
export const persistentMultipleTabManager = () => ({});

export function collection(parent, ...segs) {
  return mkCol(parent.kind === 'col' ? [parent.path, ...segs].join('/') : segs.join('/'));
}
export function doc(parent, ...segs) {
  if (parent.kind === 'col') return mkDoc(segs.length ? [parent.path, ...segs].join('/') : parent.path + '/' + autoId());
  return mkDoc(segs.join('/'));
}

/* ---------- استعلامات ---------- */
export const where = (field, op, value) => ({ t: 'where', field, op, value });
export const orderBy = (field, dir = 'asc') => ({ t: 'order', field, dir });
export const limit = (n) => ({ t: 'limit', n });
export const query = (col, ...cs) => ({ kind: 'query', path: col.path, cs });

const cmpVal = (v) => (v instanceof Timestamp ? v.ms : v instanceof Date ? v.getTime() : v);

function childrenOf(path) {
  const depth = path.split('/').length + 1;
  const out = [];
  for (const [p, d] of store) if (p.startsWith(path + '/') && p.split('/').length === depth) out.push([p, d]);
  return out;
}

function runQuery(target) {
  const path = target.path;
  let rows = childrenOf(path);
  let lim = Infinity;
  const orders = [];
  for (const c of target.cs || []) {
    if (c.t === 'where') {
      rows = rows.filter(([, d]) => {
        const a = cmpVal(d[c.field]), b = cmpVal(c.value);
        if (a === undefined || (a === null && c.op !== '==')) return false;
        return c.op === '==' ? a === b : c.op === '>=' ? a >= b : c.op === '<=' ? a <= b : c.op === '>' ? a > b : c.op === '<' ? a < b : c.op === '!=' ? a !== b : true;
      });
    } else if (c.t === 'order') orders.push(c);
    else if (c.t === 'limit') lim = c.n;
  }
  orders.forEach((o) => rows.sort(([, x], [, y]) => (cmpVal(x[o.field]) > cmpVal(y[o.field]) ? 1 : -1) * (o.dir === 'desc' ? -1 : 1)));
  return rows.slice(0, lim);
}

const docSnap = (path) => {
  const d = store.get(path);
  const ref = mkDoc(path);
  return { id: ref.id, ref, exists: () => d !== undefined, data: () => (d === undefined ? undefined : clone(d)) };
};
const colSnap = (target) => {
  const docs = runQuery(target).map(([p]) => docSnap(p));
  return { docs, size: docs.length, empty: !docs.length, forEach: (f) => docs.forEach(f) };
};
const snapshotOf = (t) => (t.kind === 'doc' ? docSnap(t.path) : colSnap(t));

/* ---------- قراءة ---------- */
export const getDoc = async (ref) => docSnap(ref.path);
export const getDocs = async (t) => colSnap(t);
export const getDocsFromServer = getDocs;
export const getDocFromServer = getDoc;

export function onSnapshot(target, ...args) {
  const [cb, errCb] = args.filter((x) => typeof x === 'function'); // الخيارات قبلها اختيارية
  const l = { target, cb };
  listeners.add(l);
  setTimeout(() => { if (listeners.has(l)) cb(snapshotOf(target)); }, 0);
  return () => listeners.delete(l);
}
function notify() {
  persist();
  setTimeout(() => listeners.forEach((l) => l.cb(snapshotOf(l.target))), 0);
}

/* ---------- كتابة ---------- */
function applyPatch(base, patch) {
  const out = clone(base);
  for (const [k, v] of Object.entries(patch)) {
    const parts = k.split('.');
    let o = out;
    parts.slice(0, -1).forEach((p) => { o[p] = o[p] && typeof o[p] === 'object' ? o[p] : {}; o = o[p]; });
    o[parts[parts.length - 1]] = norm(v);
  }
  return out;
}
const notFound = () => Object.assign(new Error('not-found'), { code: 'not-found' });

function doSet(ref, data, opts) {
  const cur = store.get(ref.path);
  store.set(ref.path, opts?.merge && cur ? applyPatch(cur, data) : norm(data));
}
function doUpdate(ref, data) {
  const cur = store.get(ref.path);
  if (cur === undefined) throw notFound();
  store.set(ref.path, applyPatch(cur, data));
}

export async function setDoc(ref, data, opts) { doSet(ref, data, opts); notify(); }
export async function updateDoc(ref, data) { doUpdate(ref, data); notify(); }
export async function addDoc(col, data) { const ref = doc(col); doSet(ref, data); notify(); return ref; }

export async function runTransaction(db, fn) {
  const ops = [];
  const tx = {
    get: async (ref) => docSnap(ref.path),
    set: (ref, data, opts) => (ops.push(() => doSet(ref, data, opts)), tx),
    update: (ref, data) => (ops.push(() => doUpdate(ref, data)), tx),
  };
  const res = await fn(tx);
  ops.forEach((o) => o());
  notify();
  return res;
}

export function writeBatch() {
  const ops = [];
  const b = {
    set: (ref, data, opts) => (ops.push(() => doSet(ref, data, opts)), b),
    update: (ref, data) => (ops.push(() => doUpdate(ref, data)), b),
    delete: (ref) => (ops.push(() => store.delete(ref.path)), b),
    commit: async () => { ops.forEach((o) => o()); notify(); },
  };
  return b;
}
export const _dump = () => JSON.stringify([...store]); // للفحص
