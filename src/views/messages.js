import { esc } from '../format.js';
import { go } from '../nav.js';
import { state } from '../session.js';
import { todayKey, addDays, keyToDisplay, watchAppointments, setAppointment, waNumber } from '../data.js';
import { openLink } from '../ui.js';
import { ic } from '../icons.js';
import { backBar } from './common.js';

export const DEFAULT_WA = {
  enabled: true, daysBefore: 1,
  template: 'تهديكم عيادة الدكتور {doctor} أطيب التحايا، وتبلغكم أن موعدكم يوم {date} الساعة {time}',
};

export const waSettings = () => ({ ...DEFAULT_WA, ...(state.settings?.whatsapp || {}) });

export function renderMessages(root) {
  const wa = waSettings();
  root.innerHTML = backBar('الرسائل') + `<div class="page">
    ${wa.enabled ? '' : '<div class="banner">تذكيرات واتساب متوقفة من لوحة التحكم.</div>'}
    <div class="card"><label class="f">مواعيد يوم
      <select id="when">${[0, 1, 2, 3].map((n) => `<option value="${n}" ${n === +wa.daysBefore ? 'selected' : ''}>${['اليوم', 'غداً', 'بعد يومين', 'بعد 3 أيام'][n]}</option>`).join('')}</select></label>
      <div id="list" class="muted">…</div>
      <p class="muted">يفتح واتساب برسالة جاهزة، وتضغط إرسال. (الإرسال الآلي الكامل يحتاج واتساب بزنس المدفوع)</p></div></div>`;
  root.querySelector('#back').onclick = () => (go(''));

  let off = null;
  const load = () => {
    off?.();
    const date = addDays(todayKey(), Number(root.querySelector('#when').value));
    off = watchAppointments(date, (list) => {
      const rows = list.filter((a) => a.status === 'booked' && a.phone);
      root.querySelector('#list').innerHTML = rows.length ? rows.map((a) => `
        <div class="row"><b dir="ltr">${esc(a.time)}</b><div class="t">${esc(a.patientName)}<small dir="ltr">${esc(a.phone)}</small></div>
          ${a.reminderSentAt ? `<span class="badge ok">${ic('check', 14)} أُرسلت</span>` : ''}
          <button class="btn green" data-id="${a.id}" ${wa.enabled ? '' : 'disabled'}>واتساب</button></div>`).join('')
        : 'لا توجد مواعيد بهذا اليوم.';
      root.querySelectorAll('button[data-id]').forEach((b) => (b.onclick = () => {
        const a = rows.find((x) => x.id === b.dataset.id);
        const text = wa.template.replace('{doctor}', state.settings?.doctorName || '').replace('{date}', keyToDisplay(a.date)).replace('{time}', a.time);
        openLink(`https://wa.me/${waNumber(a.phone)}?text=${encodeURIComponent(text)}`, text);
        setAppointment(a.id, { reminderSentAt: new Date().toISOString() });
      }));
    });
  };
  root.querySelector('#when').onchange = load;
  load();
  return () => off?.();
}
