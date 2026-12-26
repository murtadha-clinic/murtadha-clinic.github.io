import './style.css';
import { configured } from './firebase.js';
import { state, subscribe, startSession, can, isDoctor } from './session.js';
import { resetData, todayKey, getPatients } from './data.js';
import { currentPath, startNav } from './nav.js';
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
import { closeAll, toastErr, guard } from './ui.js';
import { errText } from './format.js';

const root = document.getElementById('app');
let cleanup = null;

// المسارات: كل مسار يرجع (اختيارياً) دالة تنظيف للاشتراكات
const ROUTES = {
  '': renderHome,
  control: renderControl,
  'new-patient': renderNewPatient,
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
  if (state.status !== 'ready') { resetData(); closeAll(); lastSig = ''; }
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
render();
