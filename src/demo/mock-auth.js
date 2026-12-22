// بديل firebase/auth: يطابق الإيميل مع مستندات users بالقاعدة الوهمية (بدون التحقق من كلمة المرور)
import { _findUserByEmail } from './mock-firestore.js';

class Auth { constructor() { this.currentUser = null; this.cbs = new Set(); } }
const err = (code) => Object.assign(new Error(code), { code });
const notify = (a) => a.cbs.forEach((cb) => cb(a.currentUser));

export function getAuth(app) { return (app._auth ||= new Auth()); }

export function onAuthStateChanged(auth, cb) {
  auth.cbs.add(cb);
  setTimeout(() => cb(auth.currentUser), 0);
  return () => auth.cbs.delete(cb);
}

export async function signInWithEmailAndPassword(auth, email) {
  const u = _findUserByEmail(email);
  if (!u) throw err('auth/invalid-credential');
  auth.currentUser = { uid: u.id, email };
  notify(auth);
  return { user: auth.currentUser };
}

export async function createUserWithEmailAndPassword(auth, email) {
  if (_findUserByEmail(email)) throw err('auth/email-already-in-use');
  auth.currentUser = { uid: 'u' + Math.random().toString(36).slice(2, 9), email };
  notify(auth);
  return { user: auth.currentUser };
}

export async function signOut(auth) { auth.currentUser = null; notify(auth); }
export async function sendPasswordResetEmail() {}
