import { collection, doc, addDoc, updateDoc, onSnapshot, query, where, serverTimestamp } from 'firebase/firestore';
import { db, auth } from './firebase.js';
import { audit } from './session.js';
import { todayKey, dateKey, loadFail } from './data.js';

export const LAB_TYPES = ['طقم أسنان', 'تاج', 'جسر', 'ابلاينس', 'فينير', 'جهاز تقويم', 'حاشي/إصلاح طقم'];
export const isLabType = (type) => LAB_TYPES.some((t) => String(type).includes(t.split('/')[0]));

// مراحل العمل المخبري: سُلّمت الطبعة → تم التجهيز (الاستلام) → تم التلبيس
export const STAGES = [
  ['sentAt', 'سُلّمت الطبعة للمختبر'],
  ['receivedAt', 'تم التجهيز (استلام من المختبر)'],
  ['fittedAt', 'تم التلبيس للمريض'],
];

// تاريخ حساب كلفة المختبر بكل الشاشات: إرسال الطبعة، وإلا تاريخ إنشاء العمل
export const labDate = (o) => o.stages?.sentAt || dateKey(o.createdAt?.toDate?.() || new Date());

// المراحل بالتسلسل وليست بالمستقبل. ترجع نص الخطأ أو ''
export function stageError(o, key, date) {
  const i = STAGES.findIndex(([k]) => k === key), at = (list) => list.map(([k]) => o.stages?.[k]).filter(Boolean);
  if (date > todayKey()) return 'التاريخ بالمستقبل. اكتب تاريخ اليوم أو قبله.';
  if (at(STAGES.slice(0, i)).some((d) => d > date)) return 'التاريخ قبل المرحلة السابقة. راجع تواريخ المراحل.';
  if (at(STAGES.slice(i + 1)).some((d) => d < date)) return 'التاريخ بعد المرحلة التالية. راجع تواريخ المراحل.';
  return '';
}

export async function createLabOrder({ patientId, patientName, procedureId = null, workType, labName = '', cost = 0, notes = '', teeth = [] }) {
  const ref = await addDoc(collection(db, 'labOrders'), {
    patientId, patientName, procedureId, workType, labName, cost: Math.round(Number(cost) || 0), notes, teeth,
    stages: { sentAt: null, receivedAt: null, fittedAt: null }, createdAt: serverTimestamp(), createdBy: auth.currentUser.uid,
  });
  await audit('create', 'labOrders', ref.id);
  return ref.id;
}

export async function setStage(orderId, key, date = todayKey()) {
  await updateDoc(doc(db, 'labOrders', orderId), { [`stages.${key}`]: date });
  await audit('stage', 'labOrders', orderId, null, `${key}:${date}`);
}
export const clearStage = (orderId, key) => updateDoc(doc(db, 'labOrders', orderId), { [`stages.${key}`]: null });
export const updateLabOrder = (id, patch) => updateDoc(doc(db, 'labOrders', id), patch);

const sortNew = (a, b) => (b.createdAt?.seconds ?? 9e9) - (a.createdAt?.seconds ?? 9e9);
export function watchLabOrders(fn, patientId = null) {
  const base = collection(db, 'labOrders');
  return onSnapshot(patientId ? query(base, where('patientId', '==', patientId)) : base, (s) => {
    fn(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort(sortNew));
  }, () => { fn([], true); loadFail(); });
}

export const stageOf = (o) => (o.stages?.fittedAt ? 3 : o.stages?.receivedAt ? 2 : o.stages?.sentAt ? 1 : 0);
