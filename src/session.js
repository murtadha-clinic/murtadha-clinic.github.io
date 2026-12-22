import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, sendPasswordResetEmail,
} from 'firebase/auth';
import { doc, onSnapshot, getDoc, writeBatch, setDoc, updateDoc, getDocs, collection, query, where, serverTimestamp, addDoc } from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, signOut as signOutSecondary } from 'firebase/auth';
import { auth, db, firebaseConfig } from './firebase.js';

export const DEFAULT_SETTINGS = {
  initialized: true,
  clinicName: '',
  doctorName: '',
  permissions: {
    createAppointment: true,   // إنشاء موعد جديد
    inquiry: true,             // الاستعلام
    newPatients: true,         // استقبال مرضى جدد
    showDebtAmount: false,     // إظهار مبلغ الدين (مخفي = «عليه مبلغ» فقط)
    recordPayments: false,     // تسجيل الدفعات
  },
};

// الحالة العامة
export const state = {
  status: 'loading', // loading | signedOut | needsSetup | ready | closed
  user: null,
  profile: null,
  settings: null,
  message: '',
};

const listeners = new Set();
export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = () => listeners.forEach((fn) => fn(state));

let unsubProfile = null;
let unsubSettings = null;

export function startSession() {
  onAuthStateChanged(auth, async (user) => {
    unsubProfile?.(); unsubSettings?.();
    unsubProfile = unsubSettings = null;
    state.user = user;
    state.profile = null;
    state.settings = null;

    if (!user) {
      state.status = 'signedOut';
      return emit();
    }
    state.status = 'loading';
    emit();

    unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      async (snap) => {
        if (!snap.exists()) {
          // حساب مسجل بالمصادقة بلا ملف: إما أول تشغيل أو حساب غير مصرّح
          const s = await getDoc(doc(db, 'settings', 'app')).catch(() => null);
          state.status = s && s.exists() ? 'closed' : 'needsSetup';
          state.message = state.status === 'closed' ? 'هذا الحساب غير مفعّل. راجع الطبيب.' : '';
          return emit();
        }
        state.profile = { id: snap.id, ...snap.data() };
        if (state.profile.active === false) {
          state.status = 'closed';
          state.message = 'تم إغلاق هذا الحساب من قبل الطبيب.';
          unsubSettings?.();
          await signOut(auth);
          return;
        }
        if (!unsubSettings) {
          unsubSettings = onSnapshot(doc(db, 'settings', 'app'), (s) => {
            state.settings = s.exists() ? s.data() : null;
            state.status = 'ready';
            emit();
          });
        }
      },
      () => { state.status = 'signedOut'; emit(); },
    );
  });
}

export async function login(email, password) {
  state.message = '';
  await signInWithEmailAndPassword(auth, email, password);
}

export const resetPassword = (email) => sendPasswordResetEmail(auth, email);

export async function logout() {
  state.message = '';
  await signOut(auth);
}

// أول تشغيل: إنشاء حساب الطبيب وتهيئة العيادة
export async function firstSetup({ email, password, doctorName, clinicName }) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', cred.user.uid), {
    role: 'doctor', name: doctorName, email, active: true, createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'settings', 'app'), { ...DEFAULT_SETTINGS, doctorName, clinicName });
  await batch.commit();
}

// بدء الجلسة بعد التهيئة (الحساب موجود بالمصادقة لكن ملفه لم يُقرأ بعد)
export async function completeSetupForCurrentUser({ doctorName, clinicName }) {
  const u = auth.currentUser;
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', u.uid), {
    role: 'doctor', name: doctorName, email: u.email, active: true, createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'settings', 'app'), { ...DEFAULT_SETTINGS, doctorName, clinicName });
  await batch.commit();
}

// ---- أدوات الطبيب ----
export const isDoctor = () => state.profile?.role === 'doctor';
export const can = (perm) => isDoctor() || state.settings?.permissions?.[perm] === true;

export async function audit(action, entity, entityId, before = null, after = null) {
  try {
    await addDoc(collection(db, 'auditLog'), {
      userId: auth.currentUser.uid, action, entity, entityId, before, after, at: serverTimestamp(),
    });
  } catch { /* السجل لا يوقف العملية */ }
}

export async function setPermission(key, value) {
  const before = state.settings.permissions[key];
  await updateDoc(doc(db, 'settings', 'app'), { [`permissions.${key}`]: value });
  await audit('setPermission', 'settings', key, before, value);
}

export async function listReceptionUsers() {
  const snap = await getDocs(query(collection(db, 'users'), where('role', '==', 'reception')));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// إنشاء حساب استقبال بدون إخراج الطبيب من جلسته (نسخة تطبيق ثانوية)
export async function createReceptionUser({ name, email, password }) {
  const secondary = initializeApp(firebaseConfig, 'secondary-' + Date.now());
  try {
    const sAuth = getAuth(secondary);
    const cred = await createUserWithEmailAndPassword(sAuth, email, password);
    await setDoc(doc(db, 'users', cred.user.uid), {
      role: 'reception', name, email, active: true, createdAt: serverTimestamp(),
    });
    await audit('createUser', 'users', cred.user.uid, null, { role: 'reception', email });
    await signOutSecondary(sAuth);
  } finally {
    await deleteApp(secondary);
  }
}

// «إغلاق الحساب وتسجيل الخروج»: يغلق كل حسابات الاستقبال فوراً، أو يعيد تفعيلها
export async function setReceptionActive(active) {
  const users = await listReceptionUsers();
  await Promise.all(users.map((u) => updateDoc(doc(db, 'users', u.id), { active })));
  await audit(active ? 'reopenReception' : 'closeReception', 'users', 'all-reception');
}
