// حذف سجل مريض (الطبيب): يختفي فوراً، ويبقى قابلاً للاستعادة TRASH_DAYS يوماً، ثم يُمسح نهائياً.
// القواعد تمنع حذف مستند المريض ودفعاته وإقراراته: يبقى رقم الملف محجوزاً، والمبالغ بلا اسم، والإقرار الموقّع محفوظاً.
import { collection, doc, getDocs, getDocsFromServer, getDocFromServer, query, where, writeBatch, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase.js';
import { audit } from './session.js';
import { todayKey, getFinance } from './data.js';
import { stageOf } from './lab.js';

export const TRASH_DAYS = 14;
const DAY = 86400000;
const pRef = (pid) => doc(db, 'patients', pid);
const mine = (pid, col, read = getDocsFromServer) => read(query(collection(db, col), where('patientId', '==', pid)));

export const daysLeft = (p) => Math.max(0, Math.ceil(TRASH_DAYS - (Date.now() - (p.deletedAt?.toMillis?.() ?? Date.now())) / DAY));

// ما يجب أن يعرفه الطبيب قبل الحذف. balance: null = تعذر التأكد
export async function deleteSummary(pid) {
  const [fin, appts, queue, labs] = await Promise.all([getFinance(pid), ...['appointments', 'queue', 'labOrders'].map((c) => mine(pid, c, getDocs))]);
  return {
    balance: fin && fin.balance,
    appts: appts.docs.map((d) => d.data()).filter((a) => a.status === 'booked' && a.date >= todayKey()).map((a) => a.date).sort(),
    inQueue: queue.docs.some((d) => d.data().date === todayKey() && ['waiting', 'in', 'blocked'].includes(d.data().status)),
    labs: labs.docs.filter((d) => stageOf(d.data()) < 3).length,
  };
}

// المستندات التي تظهر باسم المريض عند الاستقبال تُعلَّم معه بنفس الدفعة
async function mark(pid, trashed) {
  const linked = await Promise.all(['appointments', 'queue', 'labOrders'].map((c) => mine(pid, c)));
  const batch = writeBatch(db);
  batch.update(pRef(pid), { trashed, deletedAt: trashed ? serverTimestamp() : null });
  linked.forEach((s) => s.docs.forEach((d) => batch.update(d.ref, { trashed })));
  await batch.commit();
}
export async function trashPatient(pid) { await mark(pid, true); await audit('trash', 'patients', pid); }
export async function restorePatient(pid) {
  if ((await getDocFromServer(pRef(pid))).data()?.purged) throw new Error('هذا السجل حُذف نهائياً');
  await mark(pid, false); await audit('restore', 'patients', pid);
}

// ما يبقى من كل مستند للحسابات والتقارير: بلا اسم ولا هاتف ولا ملاحظة
const KEEP = {
  appointments: ['patientId', 'date', 'status'],
  queue: ['patientId', 'date', 'status', 'kind'],
  labOrders: ['patientId', 'workType', 'cost', 'stages', 'createdAt'],
  procedures: ['patientId', 'type', 'teeth', 'status', 'agreedCost', 'charged', 'paid', 'createdAt', 'deleted'],
};

export async function purgePatient(pid) {
  const p = (await getDocFromServer(pRef(pid))).data();
  if (!p?.trashed || p.purged) return; // استُعيد من جهاز آخر
  const cols = Object.keys(KEEP);
  const [kept, gone] = await Promise.all([
    Promise.all(cols.map((c) => mine(pid, c))),
    Promise.all([...['media', 'visits'].map((c) => mine(pid, c)), ...['private', 'finance'].map((s) => getDocsFromServer(collection(db, 'patients', pid, s)))]),
  ]);
  // shortcut: دفعة واحدة (الكل أو لا شيء) حدّها 500 مستند، تُقسَّم إذا وصل مريض واحد لهذا العدد
  const batch = writeBatch(db);
  gone.forEach((s) => s.docs.forEach((d) => batch.delete(d.ref)));
  kept.forEach((s, i) => s.docs.forEach((d) => {
    const x = d.data();
    if (cols[i] === 'appointments' && x.status === 'booked' && x.date >= todayKey()) return batch.delete(d.ref);
    batch.set(d.ref, { ...Object.fromEntries(KEEP[cols[i]].filter((k) => x[k] !== undefined).map((k) => [k, x[k]])), trashed: true });
  }));
  batch.set(pRef(pid), { fileNo: p.fileNo, owes: false, trashed: true, purged: true });
  await batch.commit();
  await audit('purge', 'patients', pid);
}

// عند فتح الطبيب للتطبيق. العمر يُحسب بوقت السيرفر: ساعة جهاز غلط لا تمسح مريضاً قبل موعده
export async function purgeExpired() {
  const old = await getDocsFromServer(query(collection(db, 'patients'), where('deletedAt', '<=', new Date(Date.now() - TRASH_DAYS * DAY))));
  for (const { id, ref } of old.docs) {
    await updateDoc(ref, { checkedAt: serverTimestamp() });
    const p = (await getDocFromServer(ref)).data();
    if (p.trashed && p.deletedAt && p.checkedAt.toMillis() - p.deletedAt.toMillis() >= TRASH_DAYS * DAY) await purgePatient(id);
  }
}
