import { esc, fmt12 } from '../format.js';
import { ic } from '../icons.js';
import { go } from '../nav.js';
import { can } from '../session.js';
import { todayKey, addDays, keyToDisplay, setAppointment, arriveAppointment, undoArrival, isInQueueToday, getPatients, watchPatients, watchQueue } from '../data.js';
import { handleArrival, toast, toastErr, guard, confirmDlg, modal, patientPicker } from '../ui.js';
import { backBar, callBtn, contactBtns } from './common.js';
import { apptCalendar, activeOnly, countText, dayTitle } from './calendar.js';
import { openBooking } from './booking.js';
import { sendReminder } from './messages.js';

const TYPE = { confirmed: 'مؤكد', scheduled: 'مجدول' };
const REC = { '': '', 1: 'كل شهر', 2: 'كل شهرين', 3: 'كل 3 أشهر' };
const ST = { booked: ['محجوز', ''], arrived: ['وصل', 'ok'], cancelled: ['ملغى', 'off'] };

export function renderAppointments(root) {
  let day = todayKey(), list;
  const allowNew = can('createAppointment');
  root.innerHTML = backBar('المواعيد') + `<div class="page">
    <div class="card" id="cal"></div>
    <div class="card daynav"><button class="iconbtn" id="prev" aria-label="اليوم السابق">${ic('chevR', 20)}</button>
      <div class="t"><b id="lbl"></b><small id="sub"></small></div>
      <button class="iconbtn" id="next" aria-label="اليوم التالي">${ic('chevL', 20)}</button></div>
    <div style="display:flex;gap:8px;margin-bottom:12px">
      <button class="btn ghost" id="today">اليوم</button>
      ${allowNew ? '<button class="btn" id="add" style="flex:1">+ حجز موعد</button>'
        : '<div class="banner" style="flex:1;margin:0">اكتملت حجوزات اليوم، أعطه موعداً آخر</div>'}
    </div>
    <div class="card" id="list"></div></div>`;
  root.querySelector('#back').onclick = () => (go(''));

  // اتصال وواتساب من ملف المريض. غير المسجّل: من رقم الموعد
  const contact = (a) => {
    const p = getPatients().find((x) => x.id === a.patientId);
    if (a.status === 'cancelled') return '';
    if (p) return contactBtns(p, a.date);
    return a.phone ? `<div class="acts">${callBtn(a.phone)}${can('whatsapp') ? `<button class="btn green" data-a="rem" data-id="${a.id}">واتساب تذكير</button>` : ''}</div>` : '';
  };
  const arrive = (p, a, done) => handleArrival(p, 'appointment', async (ok) => {
    if (!ok) return;
    const next = await arriveAppointment({ ...a, patientId: p.id, patientName: p.name, phone: p.whatsapp || p.phone || '' });
    done?.();
    if (next) toast(`حُجز موعده الدوري القادم: ${keyToDisplay(next.date)} الساعة ${fmt12(next.time)}${next.moved ? ' (وقته المعتاد محجوز)' : ''}`, 5000);
  });
  // وصل من حُجز له بالاسم فقط: يُربط الموعد بملفه، أو يُفتح له ملف
  const arriveNew = (a) => modal(`<h2>وصل ${esc(a.patientName)}</h2>
    <p class="muted">هذا الموعد بلا ملف. إذا كان مسجّلاً سابقاً ابحث عنه واختره، وإلا سجّل له ملفاً جديداً.</p>
    ${can('newPatients') ? '<button class="btn block" id="np" style="margin-bottom:12px">+ تسجيل ملف جديد</button>' : ''}<div id="pk"></div>`, (el, close) => {
    el.querySelector('#np')?.addEventListener('click', () => { close(); go('new-patient/' + a.id); });
    patientPicker(el.querySelector('#pk'), async (p) => {
      if (await confirmDlg(`الموعد يخص ${p.name} (ملف ${p.fileNo})؟`)) await arrive(p, a, close);
    }, { focus: false });
  });
  const draw = () => {
    root.querySelector('#lbl').textContent = dayTitle(day);
    root.querySelector('#sub').textContent = [day === todayKey() && 'اليوم', list && countText(activeOnly(list).length)].filter(Boolean).join(' · ');
    const box = root.querySelector('#list');
    if (!list?.length) { box.innerHTML = `<div class="muted">${list ? 'لا توجد مواعيد بهذا اليوم.' : list === null ? 'تعذر تحميل المواعيد. تأكد من الإنترنت.' : 'جارٍ التحميل…'}</div>`; return; }
    box.innerHTML = list.map((a) => {
      const [sl, sc] = ST[a.status] || ['', ''];
      return `<div class="row appt" role="group" aria-label="موعد ${esc(a.patientName)}"><b class="tm">${esc(fmt12(a.time))}</b>
        <div class="t">${a.patientId ? `<a href="#" data-go="patient/${a.patientId}">${esc(a.patientName)}</a>` : esc(a.patientName)}<small>${[a.phone && `<bdi dir="ltr">${esc(a.phone)}</bdi>`, TYPE[a.type], REC[a.recurrence], a.note && esc(a.note), a.reminderSentAt && 'تم التذكير'].filter(Boolean).join(' · ')}</small></div>
        <span class="badge ${sc}">${sl}</span>${contact(a)}
        ${a.status === 'booked' ? `<div class="acts">${day === todayKey() ? `<button class="btn green" data-a="arr" data-id="${a.id}">وصل</button>` : ''}
          <button class="btn ghost" data-a="cx" data-id="${a.id}">إلغاء</button></div>` : ''}
        ${a.status === 'arrived' && day === todayKey() ? `<div class="acts"><button class="btn ghost" data-a="un" data-id="${a.id}">تراجع عن «وصل»</button></div>` : ''}</div>`;
    }).join('');
    box.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => guard(b, async () => {
      const a = list.find((x) => x.id === b.dataset.id);
      if (b.dataset.a === 'rem') await sendReminder(a, a.phone);
      else if (b.dataset.a === 'cx') { if (await confirmDlg('إلغاء هذا الموعد؟')) await setAppointment(a.id, { status: 'cancelled' }); }
      else if (a.status !== (b.dataset.a === 'un' ? 'arrived' : 'booked')) return; // تغيّرت حالته من جهاز آخر
      else if (b.dataset.a === 'un') {
        if (!await confirmDlg(`${a.patientName} لم يصل؟ يرجع موعد الساعة ${fmt12(a.time)} محجوزاً.${a.nextId ? ' ويُلغى موعده الدوري الذي حُجز معه.' : ''}`)) return;
        await undoArrival(a);
        if (isInQueueToday(a.patientId)) toast('رجع محجوزاً. ما زال بالدور: أزِله من شاشة الدور إذا لم يصل.', 6000);
        else toast('رجع الموعد محجوزاً');
      } else if (!a.patientId) arriveNew(a);
      else {
        const p = getPatients().find((x) => x.id === a.patientId);
        if (!p) return toastErr('ملف المريض لم يُحمَّل بعد. أعد المحاولة.');
        await arrive(p, a);
      }
    })));
  };
  const cal = apptCalendar(root.querySelector('#cal'), { day, onChange: (d, l) => { day = d; list = l; draw(); } });
  root.querySelector('#next').onclick = () => cal.show(addDays(day, 1));
  root.querySelector('#prev').onclick = () => cal.show(addDays(day, -1));
  root.querySelector('#today').onclick = () => cal.show(todayKey());
  root.querySelector('#add')?.addEventListener('click', () => openBooking({ day, onDone: (d) => { if (root.querySelector('#cal')) cal.show(d); } }));
  const un = watchPatients(draw), uq = watchQueue(() => {}); // الدور: لمعرفة من انضاف إليه
  return () => { cal.off(); un(); uq(); };
}
