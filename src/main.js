import './style.css';
import { configured } from './firebase.js';
import { state, subscribe, startSession, can, isDoctor } from './session.js';
import { resetData, todayKey, getPatients } from './data.js';
import { currentPath, startNav, watchLeave } from './nav.js';
import { mountShell } from './shell.js';
import { renderLogin, renderSetup, renderClosed, renderNoConfig, renderLoading } from './views/auth.js';
import { renderHome } from './views/home.js';
import { renderControl } from './views/control.js';
import { renderPlaceholder } from './views/placeholder.js';
import { renderNewPatient } from './views/newpatient.js';
import { renderQueue } from './views/queue.js';
import { renderAppointments } from './views/appointments.js';
import { renderInquiry } from './views/inquiry.js';
import { renderMessages, contactPatient } from './views/messages.js';
import { openBooking } from './views/booking.js';
import { renderPatients } from './views/patients.js';
import { renderPatientFile } from './views/patientfile.js';
import { renderWork } from './views/work.js';
import { renderMedical } from './views/medical.js';
import { renderLab } from './views/labview.js';
import { renderAccounts } from './views/accounts.js';
import { renderReports } from './views/reports.js';
import { runRecurring } from './accounts.js';
import { backfillWorkLog } from './worklog.js';
import { purgeExpired } from './trash.js';
import { closeAll, toastErr, guard, fieldErr } from './ui.js';
import { errText } from './format.js';

const root = document.getElementById('app');
let cleanup = null;

// المسارات: كل مسار يرجع (اختيارياً) دالة تنظيف للاشتراكات
const ROUTES = {
  '': renderHome,
  control: renderControl,
  queue: renderQueue,
  appointments: renderAppointments,
  inquiry: renderInquiry,
  messages: renderMessages,
  patients: renderPatients,
  lab: renderLab,
  accounts: renderAccounts,
  reports: renderReports,
};

function route(view) {
  const [name, arg] = currentPath().split('/');
  if (name === 'new-patient') return renderNewPatient(view, arg);
  if (name === 'patient' && arg) return renderPatientFile(view, arg);
  if (name === 'work' && arg) return renderWork(view, arg);
  if (name === 'medical' && arg) return renderMedical(view, arg);
  const fn = ROUTES[name || ''];
  return fn ? fn(view) : renderPlaceholder(view, name);
}

let ranRecurring = false, ranBackfill = false, purgedDay = '';
let lastSig = '';
// شاشات فيها إدخال جارٍ أو تبويب مفتوح: لا تُعاد رسمها عند تغيّر الإعدادات فقط
const STICKY = new Set(['work', 'accounts', 'new-patient', 'control', 'medical']);
function render() {
  if (configured && state.status === 'ready' && cleanup) {
    const path = currentPath();
    if (STICKY.has(path.split('/')[0]) && path + '|' + state.profile?.role === lastSig) { mountShell(root); return; }
  }
  cleanup?.(); cleanup = null;
  if (!configured) return renderNoConfig(root);
  if (state.status !== 'ready') { resetData(); closeAll(); watchLeave(); netBar(''); lastSig = ''; }
  switch (state.status) {
    case 'loading': return renderLoading(root);
    case 'signedOut': return renderLogin(root);
    case 'needsSetup': return renderSetup(root);
    case 'closed': return renderClosed(root);
    case 'ready': {
      const path = currentPath();
      const sig = path + '|' + state.profile?.role;
      lastSig = sig;
      if (!ranRecurring && isDoctor() && state.settings?.recurringExpenses?.length) {
        ranRecurring = true;
        runRecurring(state.settings.recurringExpenses).catch(() => {});
      }
      if (!ranBackfill && isDoctor() && state.settings && !state.settings.workLogReady) {
        ranBackfill = true;
        backfillWorkLog().catch(() => {});
      }
      if (isDoctor() && purgedDay !== todayKey()) {
        purgedDay = todayKey();
        purgeExpired().catch(() => {}); // بلا إنترنت: عند الفتح القادم
      }
      const r = route(mountShell(root));
      cleanup = typeof r === 'function' ? r : null;
      return;
    }
  }
}

document.addEventListener('click', (e) => {
  const pid = e.target.closest?.('[data-book]')?.dataset.book;
  if (pid) return openBooking({ patient: getPatients().find((p) => p.id === pid) });
  const b = e.target.closest?.('[data-chat],[data-call]');
  if (b) guard(b, () => contactPatient(b.dataset.chat || b.dataset.call, !!b.dataset.call, b.dataset.from));
});

// عجلة الماوس فوق حقل رقم تغيّر المبلغ بلا قصد: نترك الحقل فتتحرك الصفحة فقط
document.addEventListener('wheel', (e) => { if (e.target.type === 'number' && e.target === document.activeElement) e.target.blur(); }, { passive: true });

// رسائل المتصفح الافتراضية بلغة الجهاز: نعرضها بالعربية بجانب أول حقل خاطئ
document.addEventListener('invalid', (e) => {
  e.preventDefault();
  const i = e.target, v = i.validity;
  if (i.form?.querySelector(':invalid') !== i) return;
  fieldErr(i, v.valueMissing ? 'هذا الحقل مطلوب.' : v.typeMismatch ? 'صيغة الإيميل غير صحيحة.' : v.tooShort ? `أقل عدد هو ${i.minLength} أحرف.`
    : v.rangeUnderflow || v.rangeOverflow ? `اكتب رقماً من ${i.min} إلى ${i.max}.` : 'القيمة غير صحيحة.');
}, true);

// شريط: لا إنترنت، أو قائمة تعذر تحميلها (حتى لا تبدو فارغة)
function netBar(msg, retry) {
  document.querySelector('.netbar')?.remove();
  if (!msg) return;
  const b = document.createElement('div');
  b.className = 'netbar'; b.setAttribute('role', 'alert'); b.innerHTML = '<span></span>';
  b.firstChild.textContent = msg;
  if (retry) { const r = document.createElement('button'); r.className = 'btn'; r.textContent = 'إعادة المحاولة'; r.onclick = () => location.reload(); b.append(r); }
  document.body.prepend(b);
}
let failed = false;
const offline = () => netBar(failed ? 'تعذر تحميل بعض البيانات، والمعروض ناقص.' : navigator.onLine === false ? 'لا يوجد إنترنت. المعروض قد يكون قديماً أو ناقصاً.' : '', failed);
window.addEventListener('loadfail', () => { failed = true; offline(); });
window.addEventListener('online', offline); window.addEventListener('offline', offline);

// التطبيق مفتوح من أمس: شاشات «اليوم» تنتقل لليوم الجديد وحدها
let shownDay = todayKey();
const newDay = () => {
  if (todayKey() === shownDay || document.querySelector('.overlay') || !['', 'queue', 'appointments', 'inquiry', 'messages'].includes(currentPath())) return;
  shownDay = todayKey(); render();
};
setInterval(newDay, 60000);
document.addEventListener('visibilitychange', newDay);

// شبكة أمان: أي عملية فشلت ولم تُعالَج بمكانها لا تمر بصمت
window.addEventListener('unhandledrejection', (e) => toastErr(errText(e.reason)));

if (configured) {
  subscribe(render);
  startSession();
}
startNav(render);
window.addEventListener('pathset', () => { lastSig = currentPath() + '|' + state.profile?.role; }); // وإلا أُعيد رسم الشاشة عند أول تغيّر بالإعدادات
render();
offline();
