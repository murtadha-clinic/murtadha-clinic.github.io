import { esc, fmtMoney, fmt12 } from '../format.js';
import { ic } from '../icons.js';
import { go } from '../nav.js';
import { state, isDoctor, can } from '../session.js';
import { watchQueue, decideQueue, getFinance, getPrivatePhone, watchDoctorReminders, watchAppointments, setAppointment, todayKey, keyToDisplay } from '../data.js';
import { sendReminder } from './messages.js';
import { toast, avatar, logoMark, guard } from '../ui.js';

// بطاقات الاستقبال. تظهر حسب الصلاحيات.
const RECEPTION_TILES = [
  { id: 'new-patient', icon: 'userPlus', title: 'مريض جديد', sub: 'تسجيل ملف وإضافته للدور', perm: 'newPatients' },
  { id: 'appointments', icon: 'calendar', title: 'المواعيد', sub: 'حجز ومراجعة المواعيد' },
  { id: 'patients', icon: 'users', title: 'سجل المراجعين', sub: 'كل المرضى، وما عُمل لهم' },
  { id: 'inquiry', icon: 'search', title: 'الاستعلام', sub: 'حجوزات اليوم والمدينون', perm: 'inquiry' },
  { id: 'queue', icon: 'queue', title: 'الجدول (الدور)', sub: 'المنتظرون حسب الأسبقية' },
  { id: 'messages', icon: 'phone', title: 'تذكير المواعيد', sub: 'الاتصال بمن لديه موعد' },
];

const DOCTOR_TILES = [
  { id: 'queue', icon: 'queue', title: 'الدور', sub: 'المنتظرون من الاستقبال' },
  { id: 'appointments', icon: 'calendar', title: 'المواعيد', sub: 'تقويم الحجوزات' },
  { id: 'patients', icon: 'users', title: 'سجل المراجعين', sub: 'كل المرضى وملفاتهم' },
  { id: 'inquiry', icon: 'search', title: 'الاستعلام', sub: 'حجوزات اليوم والمدينون' },
  { id: 'messages', icon: 'message', title: 'الرسائل', sub: 'تذكيرات واتساب' },
  { id: 'lab', icon: 'flask', title: 'المختبر', sub: 'تتبع التركيبات' },
  { id: 'accounts', icon: 'wallet', title: 'الحسابات', sub: 'الواردات والمصاريف والديون' },
  { id: 'reports', icon: 'chart', title: 'التقارير', sub: 'يومي، أسبوعي، شهري' },
  { id: 'control', icon: 'sliders', title: 'لوحة التحكم', sub: 'الصلاحيات والإعدادات' },
];

function backupDue() {
  const days = state.settings?.backupEveryDays || 7;
  const last = state.settings?.lastBackupAt ? new Date(state.settings.lastBackupAt) : null;
  return !last || (Date.now() - last.getTime()) / 86400000 >= days;
}

const greeting = () => (new Date().getHours() < 12 ? 'صباح الخير' : 'مساء الخير');

// قوس الأسنان: زخرفة خافتة بالخلفية الداكنة
const ARCH = `<svg class="arch" viewBox="0 0 360 200" fill="none" stroke="#fff" stroke-width="1.6" aria-hidden="true">
  ${Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI * (0.08 + (i / 12) * 0.84);
    const x = 180 + Math.cos(a) * 150, y = 20 + Math.sin(a) * 150;
    const r = i === 0 || i === 12 ? 15 : i < 3 || i > 9 ? 13 : 9;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}"/>`;
  }).join('')}</svg>`;

export function renderHome(root) {
  const doctor = isDoctor();
  const tiles = (doctor ? DOCTOR_TILES : RECEPTION_TILES).filter((t) => !t.perm || can(t.perm));
  const name = (state.profile?.name || '').replace(/^د\.\s*/, '');
  root.innerHTML = `
    <section class="hero">${ARCH}${state.settings?.clinicLogo ? `<span class="herologo">${logoMark(52, state.settings)}</span>` : ''}
      <div class="hi">${greeting()}${name ? '، ' + (doctor ? 'د. ' : '') + esc(name) : ''}</div>
      <div class="dt">${keyToDisplay(todayKey())}</div>
      <div class="stats">
        <button type="button" class="stat" data-go="queue"><b id="s-wait">–</b><span>ينتظرون الآن</span></button>
        <button type="button" class="stat" data-go="appointments"><b id="s-appt">–</b><span>مواعيد اليوم</span></button>
        <button type="button" class="stat" id="s-3" data-go="queue"><b id="s-third">–</b><span>${doctor ? 'بانتظار موافقتك' : 'عند الطبيب'}</span></button>
      </div>
    </section>
    <div class="wrap">
      ${doctor && backupDue() ? `<div class="banner">${ic('clock', 20)}<span>حان وقت النسخة الاحتياطية. <a href="#" data-go="control">افتح لوحة التحكم</a></span></div>` : ''}
      ${doctor ? `<div class="card"><h2>${ic('bell', 20)}الإشعارات</h2><div id="notes" class="muted">لا توجد إشعارات حالياً.</div></div>` : ''}
      <div class="sect">${doctor ? 'الأقسام' : 'ماذا تريد أن تفعل؟'}</div>
      <div class="tiles">
        ${tiles.map((t) => `<button class="tile" data-id="${t.id}"><span class="ico">${ic(t.icon, 22)}</span><span><b>${esc(t.title)}</b><small>${esc(t.sub)}</small></span></button>`).join('')}
      </div>
    </div>`;
  root.querySelectorAll('.tile').forEach((b) => (b.onclick = () => go(b.dataset.id)));

  const set = (id, v) => { const el = root.querySelector(id); if (el) el.textContent = v; };
  const offAppt = watchAppointments(todayKey(), (l, bad) => set('#s-appt', bad ? '–' : l.filter((a) => a.status !== 'cancelled').length));
  let seen = new Set(), rems = [], reqs = [], turn = 0;
  const offR = doctor ? watchDoctorReminders((l) => { rems = l; notes(); }) : () => {};
  const offQ = watchQueue((q, bad) => {
    if (bad) { set('#s-wait', '–'); set('#s-third', '–'); return; }
    set('#s-wait', q.filter((x) => x.status === 'waiting').length);
    reqs = q.filter((x) => x.status === 'blocked');
    set('#s-third', doctor ? reqs.length : q.filter((x) => x.status === 'in').length);
    if (doctor) root.querySelector('#s-3')?.classList.toggle('hot', reqs.length > 0);
    notes();
  });
  async function notes() {
    const my = ++turn;
    const box = root.querySelector('#notes');
    if (!doctor || !box) return;
    if (!reqs.length && !rems.length) { box.textContent = 'لا توجد إشعارات حالياً.'; seen = new Set(); return; }
    const [fin, phones] = await Promise.all([
      Promise.all(reqs.map((r) => getFinance(r.patientId))),
      Promise.all(rems.map((a) => (a.phone ? a.phone : getPrivatePhone(a.patientId).catch(() => '')))),
    ]);
    if (my !== turn || !root.querySelector('#notes')) return;
    const list = rems;
    box.className = '';
    box.innerHTML = reqs.map((r, i) => `<div class="row" role="group" aria-label="${esc(r.patientName)}">
      ${avatar({ name: r.patientName }, 42)}
      <div class="t">الاستقبال يطلب الإذن بإضافة <b>${esc(r.patientName)}</b> للجدول
        <small>${fin[i] ? 'عليه ' + fmtMoney(fin[i].balance) : 'تعذر تحميل مبلغ دينه'} · <a href="#" data-go="patient/${r.patientId}">فتح الملف ومراجعة الدفعات</a></small></div>
      <div class="acts"><button class="btn green" data-a="ok" data-id="${r.id}">موافق</button>
      <button class="btn red" data-a="no" data-id="${r.id}">اعتذار</button></div></div>`).join('') + list.map((a, i) => `<div class="row" role="group" aria-label="${esc(a.patientName)}">
      ${avatar({ name: a.patientName }, 42)}
      <div class="t">ذكّر <b>${esc(a.patientName)}</b> بموعده
        <small>${keyToDisplay(a.date)} الساعة ${esc(fmt12(a.time))} · ${phones[i] ? `<bdi dir="ltr">${esc(phones[i])}</bdi>` : 'لا يوجد رقم مسجّل'}</small></div>
      <div class="acts">${phones[i] ? `<button class="btn green" data-rem="${i}">واتساب</button>` : `<button class="btn ghost" data-go="patient/${a.patientId}">فتح الملف</button>`}
      <button class="btn ghost" data-told="${i}">بلّغته</button></div></div>`).join('');
    box.querySelectorAll('[data-rem]').forEach((b) => (b.onclick = () => sendReminder(list[b.dataset.rem], phones[b.dataset.rem])));
    box.querySelectorAll('[data-told]').forEach((b) => (b.onclick = () => guard(b, () => setAppointment(list[b.dataset.told].id, { reminderSentAt: new Date().toISOString() }))));
    box.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => guard(b, async () => {
      await decideQueue(b.dataset.id, b.dataset.a === 'ok');
      toast(b.dataset.a === 'ok' ? 'تمت الموافقة' : 'تم الاعتذار، يُبلَّغ المراجع بالتسديد');
    })));
    const ids = [...reqs, ...list].map((r) => r.id);
    if (ids.some((x) => !seen.has(x))) navigator.vibrate?.(200);
    seen = new Set(ids);
  }
  return () => { offAppt(); offQ(); offR(); };
}
