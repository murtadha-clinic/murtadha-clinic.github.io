import { esc } from '../format.js';
import { DEMO } from '../env.js';
import { ic } from '../icons.js';
import { state, login, firstSetup, completeSetupForCurrentUser, logout, resetPassword } from '../session.js';
import { auth } from '../firebase.js';
import { toast } from '../ui.js';

const AUTH_ERRORS = {
  'auth/invalid-credential': 'الإيميل أو كلمة المرور غير صحيحة.',
  'auth/invalid-email': 'صيغة الإيميل غير صحيحة.',
  'auth/user-disabled': 'هذا الحساب موقوف.',
  'auth/too-many-requests': 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.',
  'auth/network-request-failed': 'لا يوجد اتصال بالإنترنت.',
  'auth/weak-password': 'كلمة المرور ضعيفة (6 أحرف على الأقل).',
  'auth/email-already-in-use': 'هذا الإيميل مستخدم مسبقاً.',
  'permission-denied': 'لا توجد صلاحية. ربما العيادة مهيّأة مسبقاً.',
};
export const errText = (e) => AUTH_ERRORS[e.code] || 'حدث خطأ: ' + (e.message || e.code);

export function renderLoading(root) {
  root.innerHTML = `<div class="center"><div class="muted">جارٍ التحميل…</div></div>`;
}

export function renderNoConfig(root) {
  root.innerHTML = `<div class="center"><div class="card auth">
    <h1>إعداد Firebase مطلوب</h1>
    <p class="muted">لم تُضبط بيانات مشروع Firebase. انسخ <code dir="ltr">.env.example</code> إلى <code dir="ltr">.env.local</code> واملأ القيم، ثم أعد التشغيل. الخطوات الكاملة بملف <code dir="ltr">SETUP.md</code>.</p>
  </div></div>`;
}

export function renderLogin(root) {
  if (DEMO) return renderDemoLogin(root);
  root.innerHTML = `<div class="center"><form class="card auth" id="f">
    <div class="mark">${ic('tooth', 30)}</div><h1>عيادة الأسنان</h1><div class="sub">سجّل الدخول للمتابعة</div>
    ${state.message ? `<div class="banner">${esc(state.message)}</div>` : ''}
    <label class="f">الإيميل<input name="email" type="email" dir="ltr" autocomplete="username" required></label>
    <label class="f">كلمة المرور<input name="password" type="password" dir="ltr" autocomplete="current-password" required></label>
    <div class="error" id="err"></div>
    <button class="btn block" id="go">دخول</button>
    <p class="muted" style="text-align:center"><a href="#" id="forgot">نسيت كلمة السر؟</a></p>
    <p class="muted" style="text-align:center">أول مرة؟ <a href="#" id="first">تهيئة العيادة</a></p>
  </form></div>`;
  const f = root.querySelector('#f');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const go = root.querySelector('#go'); go.disabled = true;
    try { await login(f.querySelector('[name=email]').value.trim(), f.querySelector('[name=password]').value); }
    catch (err) { root.querySelector('#err').textContent = errText(err); go.disabled = false; }
  };
  root.querySelector('#forgot').onclick = async (e) => {
    e.preventDefault();
    const msg = root.querySelector('#err'), email = f.querySelector('[name=email]').value.trim();
    if (!email) { msg.textContent = 'اكتب إيميلك بالخانة أعلاه أولاً، ثم اضغط «نسيت كلمة السر؟».'; return; }
    // الرد نفسه سواء كان الإيميل مسجّلاً أو لا، حتى لا يُكشف من له حساب
    try { await resetPassword(email); } catch (err) { if (err.code !== 'auth/user-not-found') { msg.textContent = errText(err); return; } }
    msg.textContent = '';
    toast('إذا كان الإيميل مسجّلاً ستصلك رسالة لتعيين كلمة سر جديدة. راجع البريد غير المرغوب (Spam) أيضاً.', 8000);
  };
  root.querySelector('#first').onclick = (e) => { e.preventDefault(); renderSetup(root, true); };
}

// أول تشغيل: إنشاء حساب الطبيب. (إذا العيادة مهيّأة تمنعه قواعد Firestore)
export function renderSetup(root, withAccount = false) {
  const needAccount = withAccount || !auth.currentUser;
  root.innerHTML = `<div class="center"><form class="card auth" id="f">
    <div class="mark">${ic('tooth', 30)}</div><h1>تهيئة العيادة</h1>
    <p class="muted">هذا الحساب يصير حساب الطبيب (المدير). يحصل مرة واحدة فقط.</p>
    <label class="f">اسم الطبيب<input name="doctor" required></label>
    <label class="f">اسم العيادة<input name="clinic" required></label>
    ${needAccount ? `
    <label class="f">الإيميل (حقيقي، لأنه طريق استرجاع كلمة السر)<input name="email" type="email" dir="ltr" required></label>
    <label class="f">كلمة المرور<input name="password" type="password" dir="ltr" minlength="6" required></label>` : ''}
    <div class="error" id="err"></div>
    <button class="btn block" id="go">إنشاء حساب الطبيب</button>
    <button type="button" class="btn ghost block" id="back">رجوع</button>
  </form></div>`;
  const f = root.querySelector('#f');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const go = root.querySelector('#go'); go.disabled = true;
    try {
      const doctorName = f.querySelector('[name=doctor]').value.trim(), clinicName = f.querySelector('[name=clinic]').value.trim();
      if (needAccount) await firstSetup({ email: f.querySelector('[name=email]').value.trim(), password: f.querySelector('[name=password]').value, doctorName, clinicName });
      else await completeSetupForCurrentUser({ doctorName, clinicName });
    } catch (err) { root.querySelector('#err').textContent = errText(err); go.disabled = false; }
  };
  root.querySelector('#back').onclick = async () => { if (auth.currentUser) await logout(); else location.reload(); };
}

export function renderClosed(root) {
  root.innerHTML = `<div class="center"><div class="card auth">
    <h1>الحساب مغلق</h1>
    <p>${esc(state.message || 'هذا الحساب غير مفعّل.')}</p>
    <button class="btn block" id="b">رجوع لشاشة الدخول</button>
  </div></div>`;
  root.querySelector('#b').onclick = async () => { if (auth.currentUser) await logout(); state.status = 'signedOut'; location.reload(); };
}

function renderDemoLogin(root) {
  root.innerHTML = `<div class="center"><div class="card auth">
    <div class="mark">${ic('tooth', 30)}</div><h1>عيادة الأسنان</h1><div class="sub">نسخة تجريبية ببيانات وهمية. اختر الحساب لتجربته.</div>
    <button class="role" id="d"><span class="ico">${ic('pulse', 24)}</span><span><b>الطبيب</b><small>ملف المريض، الأسنان، الحسابات، التقارير، لوحة التحكم</small></span></button>
    <button class="role" id="r"><span class="ico">${ic('queue', 24)}</span><span><b>الاستقبال (السكرتير)</b><small>مريض جديد، المواعيد، الدور، الاستعلام، الرسائل</small></span></button>
    <p class="muted" style="text-align:center;margin:14px 0 0">البيانات محفوظة على جهازك فقط. <a href="#" id="reset">إعادة تعيين</a></p></div></div>`;
  root.querySelector('#d').onclick = () => login('doctor@demo.com', 'demo');
  root.querySelector('#r').onclick = () => login('reception@demo.com', 'demo');
  root.querySelector('#reset').onclick = (e) => { e.preventDefault(); try { localStorage.removeItem('dental-demo-v1'); } catch {} location.reload(); };
}
