import {
  collection, doc, onSnapshot, query, where, runTransaction, writeBatch, addDoc, updateDoc, getDoc, getDocs, setDoc, serverTimestamp,
} from 'firebase/firestore';
import { db, auth } from './firebase.js';
import { audit } from './session.js';

/* ---------- تواريخ (المفتاح الداخلي yyyy-mm-dd، والعرض dd/mm/yyyy) ---------- */
const pad = (n) => String(n).padStart(2, '0');
export const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const keyToDisplay = (k) => { const [y, m, d] = k.split('-'); return `${d}/${m}/${y}`; };
export const addDays = (key, n) => { const [y, m, d] = key.split('-').map(Number); return dateKey(new Date(y, m - 1, d + n)); };
export const todayKey = () => dateKey();

// "25/11/2026" → "2026-11-25" أو null
export function parseDisplayDate(s) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s).trim());
  if (!m) return null;
  const [d, mo, y] = [+m[1], +m[2], +m[3]];
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

/* ---------- نصوص وهواتف ---------- */
export function normAr(s) {
  return String(s || '').toLowerCase()
    .replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ').trim();
}
const digits = (s) => String(s || '').replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 0x660).replace(/\D/g, '');

// رقم عراقي → صيغة دولية لرابط wa.me
export function waNumber(raw) {
  let d = digits(raw);
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '964' + d.slice(1);
  return d;
}

/* ---------- مخزن المرضى (يُحمَّل مرة ويُحدَّث لحظياً) ---------- */
let patients = [];
let pUnsub = null;
const pListeners = new Set();

export function watchPatients(fn) {
  pListeners.add(fn);
  if (!pUnsub) {
    pUnsub = onSnapshot(collection(db, 'patients'), (s) => {
      patients = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      pListeners.forEach((f) => f(patients));
    }, () => {});
  } else fn(patients);
  return () => pListeners.delete(fn);
}
export const getPatients = () => patients;

export function searchPatients(term, list = patients) {
  const t = normAr(term);
  const num = digits(term);
  if (!t && !num) return [];
  const toks = t.split(' ').filter(Boolean);
  return list
    .filter((p) => {
      const name = normAr(p.name);
      if (toks.length && toks.every((k) => name.includes(k))) return true;
      if (t && name.replace(/ /g, '').includes(t.replace(/ /g, ''))) return true; // «عبد الله» = «عبدالله»
      if (num.length >= 3 && (digits(p.phone).includes(num) || digits(p.whatsapp).includes(num))) return true;
      return num && String(p.fileNo) === num;
    })
    .slice(0, 30);
}

/* ---------- بحث يتحمل الخطأ الإملائي ---------- */
// عدد الأخطاء بين كلمتين (حرف خطأ أو ناقص أو زائد أو حرفان متبادلان)
function typos(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
// يقبل أيضاً كلمة لم تكتمل كتابتها
const typing = (q, w) => Math.min(typos(q, w), w.length > q.length ? typos(q, w.slice(0, q.length)) : 9);
const localNum = (s) => waNumber(s).replace(/^964/, '');

// «هل تقصد؟»: القريبون من البحث وليسوا ضمن نتائجه المطابقة
export function nearPatients(term) {
  const exact = new Set(searchPatients(term).map((p) => p.id));
  const toks = normAr(term).split(' ').filter(Boolean);
  const num = localNum(term);
  if (!toks.length) return [];
  return patients.filter((p) => !exact.has(p.id)).map((p) => {
    if (num.length >= 7) {
      const e = Math.min(...[p.phone, p.whatsapp].filter(Boolean).map((x) => typing(num, localNum(x))), 9);
      return { p, e: e <= (num.length >= 9 ? 2 : 1) ? e : 9 };
    }
    const words = normAr(p.name).split(' ');
    return { p, e: toks.reduce((sum, q) => {
      const e = Math.min(...words.map((w) => typing(q, w)));
      return sum + (e <= (q.length < 3 ? 0 : q.length < 6 ? 1 : 2) ? e : 9);
    }, 0) };
  }).filter((x) => x.e < 9).sort((a, b) => a.e - b.e).slice(0, 10).map((x) => x.p);
}

// قبل إنشاء ملف: مسجّلون قد يكونون نفس الشخص (رقم مطابق أو بخطأ واحد، أو أول ثلاثة أسماء بخطأ واحد)
export function likelyDuplicates(name, nums) {
  const t = normAr(name).split(' ').filter(Boolean);
  const ph = nums.map(localNum).filter((x) => x.length >= 7);
  return patients.filter((p) => {
    if (ph.some((x) => [p.phone, p.whatsapp].some((y) => y && typos(x, localNum(y)) <= 1))) return true;
    const n = normAr(p.name).split(' ');
    const k = Math.min(3, t.length, n.length);
    return k > 0 && t.slice(0, k).reduce((sum, x, i) => sum + typos(x, n[i]), 0) <= 1;
  }).slice(0, 5);
}

/* ---------- مخزن دور اليوم ---------- */
let queue = [];
let qUnsub = null;
let qDay = null;
const qListeners = new Set();

export function watchQueue(fn) {
  qListeners.add(fn);
  const day = todayKey();
  if (!qUnsub || qDay !== day) {
    qUnsub?.();
    qDay = day;
    qUnsub = onSnapshot(query(collection(db, 'queue'), where('date', '==', day)), (s) => {
      queue = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
      qListeners.forEach((f) => f(queue));
    }, () => {});
  } else fn(queue);
  return () => qListeners.delete(fn);
}

export function resetData() {
  pUnsub?.(); qUnsub?.();
  pUnsub = qUnsub = null; patients = []; queue = []; qDay = null;
  pListeners.clear(); qListeners.clear();
}

/* ---------- المرضى ---------- */
// رقم ملف تلقائي متسلسل عبر معاملة، ومعرّف المستند = رقم الملف
export async function createPatient(data, medical = null) {
  const counter = doc(db, 'counters', 'patients');
  const id = await runTransaction(db, async (tx) => {
    const snap = await tx.get(counter);
    const next = (snap.exists() ? snap.data().next : 0) + 1;
    tx.set(counter, { next });
    tx.set(doc(db, 'patients', String(next)), {
      ...data, fileNo: next, owes: false, chronicAlert: !!data.chronicAlert,
      createdAt: serverTimestamp(), createdBy: auth.currentUser.uid,
    });
    // التاريخ الطبي الحساس بمستند خاص بالطبيب (الاستقبال يكتبه فقط ولا يقرؤه)
    if (medical) tx.set(doc(db, 'patients', String(next), 'private', 'medical'), { ...medical, notes: '', updatedAt: serverTimestamp() });
    return String(next);
  });
  await audit('create', 'patients', id);
  return { id, ...data, fileNo: Number(id), owes: false };
}

// رقم يعطيه المريض للطبيب فقط: بمستند private لا يقرؤه الاستقبال
const contactRef = (pid) => doc(db, 'patients', pid, 'private', 'contact');
export async function getPrivatePhone(pid) {
  const s = await getDoc(contactRef(pid));
  return s.exists() ? s.data().phone : '';
}

// تعديل ملف المريض (الطبيب). الاسم والهاتف منسوخان بمستندات أخرى فتُحدَّث معه، حتى لا يبقى رقم قديم ظاهراً للاستقبال
export async function updatePatient(old, patch, privatePhone) {
  const linked = await Promise.all(['appointments', 'queue', 'labOrders'].map((c) => getDocs(query(collection(db, c), where('patientId', '==', old.id)))));
  const batch = writeBatch(db);
  batch.update(doc(db, 'patients', old.id), patch);
  batch.set(contactRef(old.id), { phone: privatePhone });
  const oldPhones = ['', old.whatsapp, old.phone];
  linked.forEach((s, i) => s.docs.forEach((d) => {
    const up = { patientName: patch.name };
    if (i === 0 && oldPhones.includes(d.data().phone ?? '')) up.phone = patch.whatsapp || patch.phone;
    batch.update(d.ref, up);
  }));
  await batch.commit();
  await audit('update', 'patients', old.id);
}

export async function getFinance(patientId) {
  try {
    const s = await getDoc(doc(db, 'patients', patientId, 'finance', 'balance'));
    return s.exists() ? s.data() : { balance: 0 };
  } catch { return null; } // لا صلاحية
}

// دين سابق (الطبيب): يحدّد الرصيد ويحدّث علامة «عليه مبلغ»
export async function setOpeningDebt(patientId, amount) {
  const before = await getFinance(patientId);
  const v = Math.max(0, Math.round(Number(amount) || 0));
  await setDoc(doc(db, 'patients', patientId, 'finance', 'balance'), { balance: v });
  await updateDoc(doc(db, 'patients', patientId), { owes: v > 0 });
  await audit('setOpeningDebt', 'patients', patientId, before?.balance ?? null, v);
}

// آخر اتصال بالمدين: { date, note }
export const setDebtCall = (pid, debtCall) => updateDoc(doc(db, 'patients', pid), { debtCall });

/* ---------- الدور ---------- */
export const isInQueueToday = (pid) => queue.some((q) => q.patientId === pid && ['waiting', 'in', 'blocked'].includes(q.status));

export async function addToQueue(patient, kind = 'walkin', { requestApproval = false, chiefComplaint } = {}) {
  const day = todayKey();
  const ref = await addDoc(collection(db, 'queue'), {
    patientId: patient.id, patientName: patient.name, fileNo: patient.fileNo ?? null,
    date: day, arrivedAt: serverTimestamp(), priority: 0,
    status: requestApproval ? 'blocked' : 'waiting',
    needsDoctorApproval: requestApproval, kind,
    chiefComplaint: chiefComplaint ?? patient.chiefComplaint ?? '',
    createdBy: auth.currentUser.uid,
  });
  return ref.id;
}
export const setQueueStatus = (id, status, extra = {}) => updateDoc(doc(db, 'queue', id), { status, ...extra });
export const setQueuePriority = (id, priority) => updateDoc(doc(db, 'queue', id), { priority });

export async function decideQueue(id, approve) {
  await updateDoc(doc(db, 'queue', id), {
    status: approve ? 'waiting' : 'declined', approvedBy: approve ? auth.currentUser.uid : null,
    decidedAt: serverTimestamp(),
  });
  await audit(approve ? 'approveEntry' : 'declineEntry', 'queue', id);
}

/* ---------- المواعيد ---------- */
export async function createAppointment(a) {
  const ref = await addDoc(collection(db, 'appointments'), {
    ...a, status: 'booked', createdAt: serverTimestamp(), createdBy: auth.currentUser.uid,
  });
  return ref.id;
}
export const setAppointment = (id, patch) => updateDoc(doc(db, 'appointments', id), patch);

export function watchAppointments(date, fn) {
  return onSnapshot(query(collection(db, 'appointments'), where('date', '==', date)), (s) => {
    fn(s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.time || '').localeCompare(b.time || '')));
  }, () => fn([]));
}
// تذكيرات طلب الاستقبال من الطبيب إرسالها (مريض رقمه عند الطبيب فقط)
export function watchDoctorReminders(fn) {
  return onSnapshot(query(collection(db, 'appointments'), where('doctorNotify', '==', true)), (s) => {
    fn(s.docs.map((d) => ({ id: d.id, ...d.data() })).filter((a) => a.status === 'booked' && !a.reminderSentAt && a.date >= todayKey()));
  }, () => fn([]));
}
export async function getAppointments(date) {
  const s = await getDocs(query(collection(db, 'appointments'), where('date', '==', date)));
  return s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
}
