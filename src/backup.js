import { collection, getDocs, doc, setDoc, updateDoc, writeBatch, getDoc, query, orderBy, limit } from 'firebase/firestore';
import { db } from './firebase.js';
import { audit } from './session.js';

// مجموعات المستوى الأعلى + المستندات الفرعية للمريض
const TOP = ['patients', 'queue', 'appointments', 'visits', 'procedures', 'payments', 'consents', 'media', 'labOrders', 'expenses', 'counters', 'users', 'settings'];
const SUB = ['finance', 'private'];

// يحوّل Timestamp إلى كائن قابل للتسلسل ثم يعيده عند الاسترجاع
const enc = (v) => JSON.parse(JSON.stringify(v, function (k, val) {
  const raw = this[k];
  return raw && typeof raw.toDate === 'function' ? { __ts: raw.toDate().toISOString() } : val;
}));

export async function exportAll() {
  const out = { version: 1, exportedAt: new Date().toISOString(), docs: [] };
  for (const name of TOP) {
    const s = await getDocs(collection(db, name));
    for (const d of s.docs) {
      out.docs.push({ path: `${name}/${d.id}`, data: enc(d.data()) });
      if (name === 'patients') {
        for (const sub of SUB) {
          const ss = await getDocs(collection(db, 'patients', d.id, sub));
          ss.docs.forEach((x) => out.docs.push({ path: `patients/${d.id}/${sub}/${x.id}`, data: enc(x.data()) }));
        }
      }
    }
  }
  await updateDoc(doc(db, 'settings', 'app'), { lastBackupAt: out.exportedAt });
  await audit('backup', 'system', 'export');
  return out;
}

export function downloadJson(obj, filename) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const dec = (v) => {
  if (v && typeof v === 'object') {
    if (v.__ts) return new Date(v.__ts);
    if (Array.isArray(v)) return v.map(dec);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)]));
  }
  return v;
};

// استرجاع: يكتب كل مستند. المستندات المحمية (دفعات/إقرارات موجودة) تُتخطّى وتُعدّ.
export async function importAll(json, { onProgress } = {}) {
  if (!json?.docs || json.version !== 1) throw new Error('ملف نسخة احتياطية غير صالح');
  let ok = 0, skipped = 0;
  for (let i = 0; i < json.docs.length; i++) {
    const { path, data } = json.docs[i];
    try { await setDoc(doc(db, ...path.split('/')), dec(data)); ok++; }
    catch (e) { if (e.code !== 'permission-denied') throw e; skipped++; }
    if (i % 25 === 0) onProgress?.(i, json.docs.length);
  }
  await audit('restore', 'system', 'import', null, { ok, skipped });
  return { ok, skipped };
}

export async function getAuditLog(n = 60) {
  const s = await getDocs(query(collection(db, 'auditLog'), orderBy('at', 'desc'), limit(n)));
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}
