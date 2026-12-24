import {
  collection, doc, onSnapshot, query, where, runTransaction, addDoc, updateDoc, getDocs, setDoc, serverTimestamp, getDoc,
} from 'firebase/firestore';
import { db, auth } from './firebase.js';
import { audit, state } from './session.js';
import { todayKey, addDays } from './data.js';
import { renamed } from './ptypes.js';

const R = (n) => Math.round(Number(n) || 0);
const finRef = (pid) => doc(db, 'patients', pid, 'finance', 'balance');

/* ---------- الإجراءات (شغل الأسنان) ---------- */
export async function addProcedure({ patientId, teeth, type, notes, complication, agreedCost }) {
  const ref = await addDoc(collection(db, 'procedures'), {
    patientId, teeth, type, notes: notes || '', complication: complication || '', agreedCost: R(agreedCost), charged: 0, paid: 0,
    status: 'planned', createdAt: serverTimestamp(), createdBy: auth.currentUser.uid,
  });
  await audit('create', 'procedures', ref.id);
  return ref.id;
}

export function watchProcedures(patientId, fn) {
  return onSnapshot(query(collection(db, 'procedures'), where('patientId', '==', patientId)), (s) => {
    fn(s.docs.map((d) => ({ id: d.id, ...d.data(), type: renamed(d.data().type) })).sort((a, b) => (b.createdAt?.seconds ?? 9e9) - (a.createdAt?.seconds ?? 9e9)));
  }, () => fn([]));
}

// تغيير الرصيد بمعاملة واحدة مع علامة «عليه مبلغ»
async function adjustBalance(tx, patientId, finSnap, delta) {
  const nb = R((finSnap.exists() ? finSnap.data().balance : 0) + delta);
  tx.set(finRef(patientId), { balance: nb });
  tx.update(doc(db, 'patients', patientId), { owes: nb > 0 });
  return nb;
}

// المباشرة بالعمل: تُسجَّل الكلفة المتفق عليها كدين على المريض
export async function startProcedure(procId) {
  await runTransaction(db, async (tx) => {
    const pr = doc(db, 'procedures', procId);
    const p = await tx.get(pr);
    const d = p.data();
    const f = await tx.get(finRef(d.patientId));
    const extra = d.agreedCost - (d.charged || 0);
    tx.update(pr, { status: 'started', startedAt: serverTimestamp(), charged: d.agreedCost });
    if (extra !== 0) await adjustBalance(tx, d.patientId, f, extra);
  });
  await audit('start', 'procedures', procId);
}

export async function setSession(procId, n, session) {
  await updateDoc(doc(db, 'procedures', procId), { [`sessions.${n}`]: session });
  await audit('session', 'procedures', procId, null, session ? `${n}:${session.date}` : `${n}:-`);
}

export async function finishProcedure(procId) {
  await updateDoc(doc(db, 'procedures', procId), { status: 'done', finishedAt: serverTimestamp() });
  await audit('finish', 'procedures', procId);
}

// تغيير الكلفة (وتقسيطها اختيارياً): الفرق ينعكس على الدين
export async function changeCost(procId, newCost, installments = null) {
  const nc = R(newCost);
  await runTransaction(db, async (tx) => {
    const pr = doc(db, 'procedures', procId);
    const p = await tx.get(pr);
    const d = p.data();
    const f = await tx.get(finRef(d.patientId));
    const hist = [...(d.costHistory || []), { from: d.agreedCost, to: nc, at: new Date().toISOString() }];
    const patch = { agreedCost: nc, costHistory: hist, installments: installments || d.installments || null };
    if (d.charged > 0) { patch.charged = nc; await adjustBalance(tx, d.patientId, f, nc - d.charged); }
    tx.update(pr, patch);
  });
  await audit('changeCost', 'procedures', procId, null, nc);
}

// تعديل عمل مسجّل (النوع، الأسنان، الملاحظات، الكلفة، الحالة). الدين يُعاد حسابه تلقائياً.
export async function updateProcedure(procId, { type, notes, complication, teeth, agreedCost, status }) {
  await runTransaction(db, async (tx) => {
    const pr = doc(db, 'procedures', procId);
    const p = await tx.get(pr);
    const d = p.data();
    const f = await tx.get(finRef(d.patientId));
    const cost = R(agreedCost), st = status || d.status;
    const wantCharged = st === 'planned' ? 0 : cost;
    const patch = { type, notes: notes || '', complication: complication || '', teeth, agreedCost: cost, status: st, charged: wantCharged, editedAt: serverTimestamp() };
    if (cost !== d.agreedCost) patch.costHistory = [...(d.costHistory || []), { from: d.agreedCost, to: cost, at: new Date().toISOString() }];
    if (st === 'planned') { patch.startedAt = null; patch.finishedAt = null; }
    else if (st === 'started') { patch.startedAt = d.startedAt || serverTimestamp(); patch.finishedAt = null; }
    else { patch.startedAt = d.startedAt || serverTimestamp(); patch.finishedAt = d.finishedAt || serverTimestamp(); }
    tx.update(pr, patch);
    const delta = wantCharged - (d.charged || 0);
    if (delta !== 0) await adjustBalance(tx, d.patientId, f, delta);
  });
  await audit('edit', 'procedures', procId);
}

// حذف آمن: لا يُمسح المستند، يُخفى فقط وتُسحب كلفته من دين المريض. ما دُفع يبقى مسجّلاً كرصيد.
export async function deleteProcedure(procId) {
  await runTransaction(db, async (tx) => {
    const pr = doc(db, 'procedures', procId);
    const p = await tx.get(pr);
    const d = p.data();
    if (d.deleted) return;
    const f = await tx.get(finRef(d.patientId));
    tx.update(pr, { deleted: true, deletedAt: serverTimestamp(), charged: 0 });
    if (d.charged) await adjustBalance(tx, d.patientId, f, -d.charged);
  });
  await audit('delete', 'procedures', procId);
}

export async function restoreProcedure(procId) {
  await runTransaction(db, async (tx) => {
    const pr = doc(db, 'procedures', procId);
    const p = await tx.get(pr);
    const d = p.data();
    if (!d.deleted) return;
    const f = await tx.get(finRef(d.patientId));
    const recharge = d.status === 'planned' ? 0 : d.agreedCost;
    tx.update(pr, { deleted: false, charged: recharge });
    if (recharge) await adjustBalance(tx, d.patientId, f, recharge);
  });
  await audit('restore', 'procedures', procId);
}

export const splitInstallments = (total, count, startKey = todayKey()) => {
  const base = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => ({
    amount: i === count - 1 ? total - base * (count - 1) : base,
    due: addDays(startKey, 30 * (i + 1)),
  }));
};

/* ---------- الدفعات (لا تُحذف ولا تُعدّل) ---------- */
export async function recordPayment({ patientId, procedureId = null, amount, method = 'cash', receiptNo = '', kind = 'work' }) {
  const amt = R(amount);
  if (!(amt > 0)) throw new Error('المبلغ غير صحيح');
  if (method === 'electronic' && !String(receiptNo).trim()) throw new Error('أدخل رقم الوصل للدفع الإلكتروني');
  const payRef = doc(collection(db, 'payments'));
  await runTransaction(db, async (tx) => {
    const f = await tx.get(finRef(patientId));
    let p = null;
    if (procedureId && kind === 'work') p = await tx.get(doc(db, 'procedures', procedureId));
    if (kind === 'work') await adjustBalance(tx, patientId, f, -amt);
    if (p) tx.update(p.ref, { paid: (p.data().paid || 0) + amt });
    tx.set(payRef, {
      patientId, procedureId, amount: amt, method, receiptNo: String(receiptNo || ''), kind,
      date: todayKey(), recordedBy: auth.currentUser.uid, createdAt: serverTimestamp(),
    });
  });
  await audit('payment', 'payments', payRef.id, null, amt);
  return payRef.id;
}

export function watchPayments(patientId, fn) {
  return onSnapshot(query(collection(db, 'payments'), where('patientId', '==', patientId)), (s) => {
    fn(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds ?? 9e9) - (a.createdAt?.seconds ?? 9e9)));
  }, () => fn([]));
}

// تاريخ آخر دفعة ('' إذا لم يدفع)
export async function lastPaymentDate(pid) {
  const s = await getDocs(query(collection(db, 'payments'), where('patientId', '==', pid)));
  return s.docs.reduce((m, d) => (d.data().date > m ? d.data().date : m), '');
}

/* ---------- الكشفية: زيارة اليوم ---------- */
export const visitId = (pid, day = todayKey()) => `${pid}_${day}`;
export function watchVisit(pid, fn) {
  return onSnapshot(doc(db, 'visits', visitId(pid)), (s) => fn(s.exists() ? { id: s.id, ...s.data() } : null), () => fn(null));
}
export const consultFee = () => Number(state.settings?.consultFee) || 5000;

// الكشفية: إذا كانت مسجَّلة ديناً (لم تُدفع بالزيارة) يُنزَّل الدين عند تسديدها
export async function recordConsult(pid, amount, method = 'cash', receiptNo = '') {
  const amt = R(amount);
  if (!(amt > 0)) throw new Error('المبلغ غير صحيح');
  if (method === 'electronic' && !String(receiptNo).trim()) throw new Error('أدخل رقم الوصل للدفع الإلكتروني');
  const payRef = doc(collection(db, 'payments'));
  const vRef = doc(db, 'visits', visitId(pid));
  await runTransaction(db, async (tx) => {
    const v = await tx.get(vRef);
    const f = await tx.get(finRef(pid));
    const debt = v.exists() && v.data().consultDebt ? v.data().consultDebt : 0;
    if (debt) await adjustBalance(tx, pid, f, -Math.min(debt, amt));
    tx.set(payRef, { patientId: pid, procedureId: null, amount: amt, method, receiptNo: String(receiptNo || ''), kind: 'consult',
      date: todayKey(), recordedBy: auth.currentUser.uid, createdAt: serverTimestamp() });
    tx.set(vRef, { patientId: pid, date: todayKey(), consultPaid: true, consultAmount: amt, consultDebt: 0 }, { merge: true });
  });
  await audit('payment', 'payments', payRef.id, null, amt);
}

// عند انتهاء الزيارة: كشفية غير مسددة تنزل بالدين (والتنبيه الأحمر يبقى)
export async function chargeUnpaidConsult(pid) {
  const fee = consultFee();
  const vRef = doc(db, 'visits', visitId(pid));
  await runTransaction(db, async (tx) => {
    const v = await tx.get(vRef);
    if (v.exists() && (v.data().consultPaid || v.data().consultDebt)) return;
    const f = await tx.get(finRef(pid));
    await adjustBalance(tx, pid, f, fee);
    tx.set(vRef, { patientId: pid, date: todayKey(), consultPaid: false, consultDebt: fee }, { merge: true });
  });
  await audit('consultDebt', 'visits', visitId(pid), null, fee);
}

// المبلغ الكلي الذي دفعه المريض يُقسَّم: كشفية + شغل
export async function receivePayment({ patientId, total, consult = 0, method = 'cash', receiptNo = '' }) {
  const t = R(total), c = R(consult);
  if (!(t > 0)) throw new Error('أدخل المبلغ');
  if (c > t) throw new Error('الكشفية أكبر من المبلغ المدفوع');
  if (c > 0) await recordConsult(patientId, c, method, receiptNo);
  if (t - c > 0) await recordPayment({ patientId, amount: t - c, method, receiptNo });
}
export async function setPendingWork(pid, text) {
  await updateDoc(doc(db, 'patients', pid), { pendingWork: text });
}
export async function getPatientDebt(pid) {
  const s = await getDoc(finRef(pid));
  return s.exists() ? s.data().balance : 0;
}
