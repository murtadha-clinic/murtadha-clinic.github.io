import { esc, fmt12 } from '../format.js';
import { go } from '../nav.js';
import { state, isDoctor } from '../session.js';
import { todayKey, addDays, keyToDisplay, watchAppointments, setAppointment, waNumber, getPrivatePhone, watchPatients, getPatients } from '../data.js';
import { openLink, toast } from '../ui.js';
import { ic } from '../icons.js';
import { backBar, knownRows } from './common.js';

export const DEFAULT_WA = {
  enabled: true, daysBefore: 1,
  template: 'تهديكم عيادة الدكتور {doctor} أطيب التحايا، وتبلغكم أن موعدكم يوم {date} الساعة {time}',
};

export const waSettings = () => ({ ...DEFAULT_WA, ...(state.settings?.whatsapp || {}) });

export function sendReminder(a, phone) {
  const text = waSettings().template.replace('{doctor}', state.settings?.doctorName || '').replace('{date}', keyToDisplay(a.date)).replace('{time}', fmt12(a.time));
  openLink(`https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`, text);
  setAppointment(a.id, { reminderSentAt: new Date().toISOString() });
}

export function renderMessages(root) {
  const wa = waSettings();
  root.innerHTML = backBar('الرسائل') + `<div class="page">
    ${wa.enabled ? '' : '<div class="banner">تذكيرات واتساب متوقفة من لوحة التحكم.</div>'}
    <div class="card"><label class="f">مواعيد يوم
      <select id="when">${[0, 1, 2, 3].map((n) => `<option value="${n}" ${n === +wa.daysBefore ? 'selected' : ''}>${['اليوم', 'غداً', 'بعد يومين', 'بعد 3 أيام'][n]}</option>`).join('')}</select></label>
      <div id="list" class="muted">…</div>
      <p class="muted">يفتح واتساب برسالة جاهزة، وتضغط إرسال. (الإرسال الآلي الكامل يحتاج واتساب بزنس المدفوع)</p></div></div>`;
  root.querySelector('#back').onclick = () => (go(''));

  const noPhone = (a) => {
    const p = getPatients().find((x) => x.id === a.patientId);
    const known = knownRows(p);
    return `<small>${!isDoctor() && (p?.phonePrivate || !known) ? 'الرقم عند الطبيب' : 'لا يوجد رقم مسجّل'}${known ? ' — معروفون لدينا:' : ''}</small>${known}`;
  };
  let off = null;
  const load = () => {
    off?.();
    const date = addDays(todayKey(), Number(root.querySelector('#when').value));
    off = watchAppointments(date, async (list) => {
      const rows = list.filter((a) => a.status === 'booked' && (a.phone || a.patientId));
      // المريض بلا رقم ظاهر: الطبيب يرى رقمه الخاص، والاستقبال يرى الاسم فقط ويبلّغ الطبيب
      const phones = {};
      await Promise.all(rows.map(async (a) => { phones[a.id] = a.phone || (isDoctor() ? await getPrivatePhone(a.patientId).catch(() => '') : ''); }));
      if (!root.querySelector('#list') || date !== addDays(todayKey(), Number(root.querySelector('#when').value))) return;
      root.querySelector('#list').innerHTML = rows.length ? rows.map((a) => `
        <div class="row"><b class="tm">${esc(fmt12(a.time))}</b><div class="t">${esc(a.patientName)}${phones[a.id] ? `<small dir="ltr">${esc(phones[a.id])}</small>` : noPhone(a)}</div>
          ${a.reminderSentAt ? `<span class="badge ok">${ic('check', 14)} أُرسلت</span>` : ''}
          ${phones[a.id] ? `<button class="btn green" data-id="${a.id}" ${wa.enabled ? '' : 'disabled'}>واتساب</button>`
            : isDoctor() ? `<button class="btn ghost" data-go="patient/${a.patientId}">فتح الملف</button>`
            : a.reminderSentAt ? '' : a.doctorNotify ? '<span class="badge warn">أُبلغ الطبيب</span>'
            : `<button class="btn" data-tell="${a.id}">بلّغ الطبيب</button>`}</div>`).join('')
        : 'لا توجد مواعيد بهذا اليوم.';
      root.querySelectorAll('button[data-id]').forEach((b) => (b.onclick = () => {
        const a = rows.find((x) => x.id === b.dataset.id);
        sendReminder(a, phones[a.id]);
      }));
      root.querySelectorAll('button[data-tell]').forEach((b) => (b.onclick = async () => {
        b.disabled = true;
        try { await setAppointment(b.dataset.tell, { doctorNotify: true }); toast('أُبلغ الطبيب ليذكّر المريض'); }
        catch { b.disabled = false; toast('تعذر الإبلاغ، أعد المحاولة'); }
      }));
    });
  };
  root.querySelector('#when').onchange = load;
  const un = watchPatients(load);
  load();
  return () => { off?.(); un(); };
}
