import {
  collection, doc, onSnapshot, query, where, runTransaction, addDoc, updateDoc, getDocs, setDoc, serverTimestamp, getDoc,
} from 'firebase/firestore';
import { db, auth } from './firebase.js';
import { audit, state } from './session.js';
import { todayKey, addDays, getFinance, loadFail } from './data.js';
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

// fn(list, failed)
export function watchProcedures(patientId, fn) {
  return onSnapshot(query(collection(db, 'procedures'), where('patientId', '==', patientId)), (s) => {
    fn(s.docs.map((d) => ({ id: d.id, ...d.data(), type: renamed(d.data().type) })).sort((a, b) => (b.createdAt?.seconds ?? 9e9) - (a.createdAt?.seconds ?? 9e9)));
  }, () => { fn([], true); loadFail(); });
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

// المتبقي على كل عمل. «تسديد» العام ينقص الدين ولا يُكتب على عمل معيّن (الاستقبال لا يصل للأعمال)،
// فنوزّع هنا ما سُدّد بهذه الطريقة على الأعمال، الأقدم أولاً. procs: الأحدث أولاً
export function leftByProc(procs, balance) {
  const due = procs.filter((x) => !x.deleted).reverse().map((x) => [x.id, Math.max(0, (x.charged || 0) - (x.paid || 0))]);
  let covered = balance == null ? 0 : Math.max(0, due.reduce((s, [, d]) => s + d, 0) - Math.max(0, balance));
  return Object.fromEntries(due.map(([id, d]) => { const c = Math.min(covered, d); covered -= c; return [id, d - c]; }));
}

// ما دُفع عن العمل، ومعه حصته من التسديد العام
export const paidOf = (x, left) => Math.max(x.paid || 0, left == null ? 0 : (x.charged || 0) - left);

/* ---------- الدفعات (لا تُحذف ولا تُعدّل، والغلط يُلغى بقيد عكسي) ---------- */
// بلا الدفعات الملغاة ولا قيود إلغائها
export const livePayments = (list) => {
  const gone = new Set(list.map((p) => p.reverses).filter(Boolean));
  return list.filter((p) => !p.reverses && !gone.has(p.id));
};

export async function reversePayment(p) {
  const rev = doc(db, 'payments', 'rev-' + p.id);
  // p.visits: الكشفيات التي نزل دينها بهذه الدفعة
  const visits = p.kind === 'consult' ? Object.entries(p.visits || { [visitId(p.patientId, p.date)]: 0 }) : [];
  const back = p.kind === 'consult' ? visits.reduce((s, [, n]) => s + n, 0) : p.amount;
  await runTransaction(db, async (tx) => {
    if ((await tx.get(rev)).exists()) throw new Error('هذه الدفعة ملغاة مسبقاً');
    const f = await tx.get(finRef(p.patientId));
    const pr = p.procedureId ? await tx.get(doc(db, 'procedures', p.procedureId)) : null;
    const vs = await Promise.all(visits.map(([id]) => tx.get(doc(db, 'visits', id))));
    if (back) await adjustBalance(tx, p.patientId, f, back);
    if (pr?.exists()) tx.update(doc(db, 'procedures', p.procedureId), { paid: (pr.data().paid || 0) - p.amount });
    vs.forEach((v, i) => { if (v.exists()) tx.update(doc(db, 'visits', visits[i][0]), { consultPaid: false, consultDebt: (v.data().consultDebt || 0) + visits[i][1],
      ...(visits[i][0] === visitId(p.patientId, p.date) && { consultAmount: Math.max(0, (v.data().consultAmount || 0) - p.amount) }) }); });
    // بتاريخ الدفعة نفسها حتى يتصحح وارد ذلك اليوم
    tx.set(rev, { patientId: p.patientId, procedureId: p.procedureId || null, amount: -p.amount, method: p.method, receiptNo: '', kind: p.kind,
      date: p.date, reverses: p.id, recordedBy: auth.currentUser.uid, createdAt: serverTimestamp() });
  });
  await audit('reversePayment', 'payments', p.id, p.amount, null);
}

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
  }, () => { fn([], true); loadFail(); });
}

// تاريخ آخر دفعة ('' إذا لم يدفع)
export async function lastPaymentDate(pid) {
  const s = await getDocs(query(collection(db, 'payments'), where('patientId', '==', pid)));
  return livePayments(s.docs.map((d) => ({ id: d.id, ...d.data() }))).reduce((m, p) => (p.date > m ? p.date : m), '');
}

/* ---------- الكشفية: زيارة اليوم ---------- */
export const visitId = (pid, day = todayKey()) => `${pid}_${day}`;
export function watchVisit(pid, fn) {
  return onSnapshot(doc(db, 'visits', visitId(pid)), (s) => fn(s.exists() ? { id: s.id, ...s.data() } : null), () => fn(null));
}
export const consultFee = () => Number(state.settings?.consultFee) || 5000;

// أي كشفية تُسدَّد؟ زيارة اليوم إذا حضر ولم يدفعها، وإلا الكشفيات السابقة المسجَّلة ديناً (الأقدم أولاً)
export async function consultDue(pid) {
  const mine = (c) => getDocs(query(collection(db, c), where('patientId', '==', pid)));
  const [vs, qs, fin] = await Promise.all([mine('visits'), mine('queue'), getFinance(pid)]);
  const all = vs.docs.map((d) => ({ id: d.id, ...d.data() }));
  const today = all.find((v) => v.id === visitId(pid));
  const here = qs.docs.some((d) => d.data().date === todayKey() && ['waiting', 'in', 'done'].includes(d.data().status));
  const old = all.filter((v) => v.id !== visitId(pid) && v.consultDebt > 0).sort((a, b) => a.date.localeCompare(b.date));
  const useOld = old.length > 0 && fin?.balance > 0 && !today?.consultDebt && (today?.consultPaid || !here);
  return useOld ? { old: true, ids: old.map((v) => v.id), debt: old.reduce((s, v) => s + v.consultDebt, 0) }
    : { old: false, ids: [visitId(pid)], debt: today?.consultDebt || 0, paid: !!today?.consultPaid };
}
// المبلغ المقترح للكشفية: الباقي منها إذا كانت ديناً
export const consultAsk = (due) => (due.debt ? Math.min(due.debt, consultFee()) : consultFee());
// ما سينزل ديناً عند «انتهى» (0 = مدفوعة أو مسجّلة)
export async function unpaidConsult(pid) {
  const v = (await getDoc(doc(db, 'visits', visitId(pid)))).data();
  return v?.consultPaid || v?.consultDebt ? 0 : consultFee();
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

// المبلغ الكلي الذي دفعه المريض يُقسَّم: كشفية + شغل، بمعاملة واحدة (الكل أو لا شيء).
// الكشفية المسجَّلة ديناً ينزل دينها عند تسديدها، وتبقى غير مسددة حتى يُدفع كل باقيها. كشفية اليوم لا تُدفع مرتين. ترجع consultDue التي سُدّدت
export async function receivePayment({ patientId, total, consult = 0, method = 'cash', receiptNo = '' }) {
  const t = R(total), c = R(consult), w = t - c;
  if (!(t > 0)) throw new Error('أدخل المبلغ');
  if (c > t) throw new Error('الكشفية أكبر من المبلغ المدفوع');
  if (method === 'electronic' && !String(receiptNo).trim()) throw new Error('أدخل رقم الوصل للدفع الإلكتروني');
  const due = c > 0 ? await consultDue(patientId) : null;
  const ref = { consult: doc(collection(db, 'payments')), work: doc(collection(db, 'payments')) };
  await runTransaction(db, async (tx) => {
    const f = await tx.get(finRef(patientId));
    const vs = due ? await Promise.all(due.ids.map((id) => tx.get(doc(db, 'visits', id)))) : [];
    if (due && !due.old && vs[0].exists() && vs[0].data().consultPaid) throw new Error('كشفية اليوم مسددة مسبقاً. اختر «بدون» لتسجيل المبلغ للشغل.');
    const owed = Math.max(0, f.exists() ? f.data().balance : 0);
    let rest = Math.min(c, owed);
    const visits = {};
    vs.forEach((v, i) => {
      const debt = v.exists() ? v.data().consultDebt || 0 : 0, used = Math.min(debt, rest);
      rest -= used;
      if (!due.old) {
        const left = Math.min(debt - used, owed - used); // دينه الكلي أقل من الباقي: سُدّد بدفعة عامة
        tx.set(doc(db, 'visits', due.ids[i]), { patientId, date: todayKey(), consultPaid: !left, consultAmount: (debt && v.data().consultAmount || 0) + c, consultDebt: left }, { merge: true });
      }
      else if (used) tx.update(doc(db, 'visits', due.ids[i]), { consultPaid: used === debt, consultDebt: debt - used });
      if (used || !due.old) visits[due.ids[i]] = used;
    });
    const off = w + Object.values(visits).reduce((s, n) => s + n, 0);
    if (off) await adjustBalance(tx, patientId, f, -off);
    const pay = (kind, amount, extra) => tx.set(ref[kind], { patientId, procedureId: null, amount, method, receiptNo: String(receiptNo || ''), kind, ...extra,
      date: todayKey(), recordedBy: auth.currentUser.uid, createdAt: serverTimestamp() });
    if (c > 0) pay('consult', c, { visits });
    if (w > 0) pay('work', w);
  });
  if (c > 0) await audit('payment', 'payments', ref.consult.id, null, c);
  if (w > 0) await audit('payment', 'payments', ref.work.id, null, w);
  return due;
}
export async function setPendingWork(pid, text) {
  await updateDoc(doc(db, 'patients', pid), { pendingWork: text });
}
export async function getPatientDebt(pid) {
  const s = await getDoc(finRef(pid));
  return s.exists() ? s.data().balance : 0;
}
