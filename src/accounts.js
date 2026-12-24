import {
  collection, doc, getDocs, getDoc, query, where, addDoc, setDoc, updateDoc, runTransaction, serverTimestamp, onSnapshot,
} from 'firebase/firestore';
import { db, auth } from './firebase.js';
import { audit } from './session.js';
import { dateKey, addDays } from './data.js';
import { renamed } from './ptypes.js';
import { livePayments } from './finance.js';

export const CATEGORIES = {
  materials: 'مواد', rent: 'إيجار', electricity: 'كهرباء', water: 'ماء', gas: 'غاز', fuel: 'نفط',
  salary: 'راتب السكرتير', internet: 'إنترنت', generator: 'مولدة', other: 'أخرى',
};

/* ---------- فترات التقارير ---------- */
const parse = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export function rangeFor(kind, anchor) {
  const a = parse(anchor);
  if (kind === 'daily') return { from: anchor, to: anchor };
  if (kind === 'weekly') { // الأسبوع يبدأ السبت
    const off = (a.getDay() + 1) % 7;
    const from = addDays(anchor, -off);
    return { from, to: addDays(from, 6) };
  }
  const from = dateKey(new Date(a.getFullYear(), a.getMonth(), 1));
  return { from, to: dateKey(new Date(a.getFullYear(), a.getMonth() + 1, 0)) };
}
export function shiftAnchor(kind, anchor, dir) {
  if (kind === 'daily') return addDays(anchor, dir);
  if (kind === 'weekly') return addDays(anchor, 7 * dir);
  const a = parse(anchor);
  return dateKey(new Date(a.getFullYear(), a.getMonth() + dir, 1));
}

/* ---------- استعلامات بمدى تاريخ (حقل واحد فقط، فلا يحتاج فهارس) ---------- */
async function inRange(col, field, from, to) {
  const s = await getDocs(query(collection(db, col), where(field, '>=', from), where(field, '<=', to)));
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}
export const getPaymentsRange = async (f, t) => livePayments(await inRange('payments', 'date', f, t));
export const getExpensesRange = (f, t) => inRange('expenses', 'date', f, t);
export const getAppointmentsRange = (f, t) => inRange('appointments', 'date', f, t);
export const getQueueRange = (f, t) => inRange('queue', 'date', f, t);

export async function getLabRange(from, to) {
  // تاريخ حساب المختبر = تاريخ إرسال الطبعة، وإلا تاريخ إنشاء العمل
  const s = await getDocs(collection(db, 'labOrders'));
  return s.docs.map((d) => ({ id: d.id, ...d.data() })).filter((o) => {
    const k = o.stages?.sentAt || (o.createdAt?.toDate ? dateKey(o.createdAt.toDate()) : dateKey());
    o.accDate = k;
    return k >= from && k <= to;
  });
}
export async function getProceduresRange(from, to) {
  const a = new Date(...from.split('-').map((v, i) => (i === 1 ? v - 1 : +v)));
  const b = new Date(...to.split('-').map((v, i) => (i === 1 ? v - 1 : +v)), 23, 59, 59);
  const s = await getDocs(query(collection(db, 'procedures'), where('createdAt', '>=', a), where('createdAt', '<=', b)));
  return s.docs.map((d) => ({ id: d.id, ...d.data(), type: renamed(d.data().type) })).filter((x) => !x.deleted);
}

/* ---------- المصاريف ---------- */
export async function addExpense({ category, amount, date, note = '', label = '' }) {
  const ref = await addDoc(collection(db, 'expenses'), {
    category, label, amount: Math.round(Number(amount) || 0), date, note, auto: false,
    createdAt: serverTimestamp(), createdBy: auth.currentUser.uid,
  });
  await audit('create', 'expenses', ref.id, null, amount);
  return ref.id;
}
export async function deleteExpense(id) {
  // لا حذف فعلي: نُلغي المصروف بعلامة حتى يبقى الأثر
  await updateDoc(doc(db, 'expenses', id), { void: true });
  await audit('void', 'expenses', id);
}

/* ---------- الأتمتة: مصاريف ثابتة شهرية ---------- */
// recurring: [{id, category, label, amount, dayOfMonth, startYm}]
// تُنشأ المصاريف الفائتة بمعرّف ثابت rec-<id>-<yyyy-mm> فلا تتكرر أبداً
export async function runRecurring(recurring = []) {
  const today = dateKey();
  const [ty, tm] = today.split('-').map(Number);
  let created = 0;
  for (const r of recurring) {
    if (!r.amount || !r.startYm) continue;
    let [y, m] = r.startYm.split('-').map(Number);
    while (y < ty || (y === ty && m <= tm)) {
      const day = Math.min(r.dayOfMonth || 1, new Date(y, m, 0).getDate());
      const date = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (date <= today) {
        const ref = doc(db, 'expenses', `rec-${r.id}-${y}-${String(m).padStart(2, '0')}`);
        const made = await runTransaction(db, async (tx) => {
          if ((await tx.get(ref)).exists()) return false;
          tx.set(ref, { category: r.category, label: r.label || '', amount: r.amount, date, note: 'تلقائي', auto: true, createdAt: serverTimestamp() });
          return true;
        }).catch(() => false);
        if (made) created++;
      }
      m++; if (m > 12) { m = 1; y++; }
    }
  }
  return created;
}
