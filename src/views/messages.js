import { esc, fmt12 } from '../format.js';
import { go } from '../nav.js';
import { state, isDoctor, can } from '../session.js';
import { todayKey, addDays, keyToDisplay, watchAppointments, setAppointment, getPrivatePhone, nextAppointment, watchPatients, getPatients } from '../data.js';
import { openChat, modal, guard, toast, toastErr, confirmDlg } from '../ui.js';
import { ic } from '../icons.js';
import { backBar, knownRows, callBtn, telHref, clinicLine } from './common.js';

export const DEFAULT_WA = {
  enabled: true, daysBefore: 1,
  template: 'تهديكم عيادة الدكتور {doctor} أطيب التحايا، وتبلغكم أن موعدكم يوم {date} الساعة {time}',
};

export const waSettings = () => ({ ...DEFAULT_WA, ...(state.settings?.whatsapp || {}) });

const told = (id) => setAppointment(id, { reminderSentAt: new Date().toISOString() });

export async function sendReminder(a, phone) {
  const text = waSettings().template.replace('{doctor}', state.settings?.doctorName || '').replace('{date}', keyToDisplay(a.date)).replace('{time}', fmt12(a.time));
  // واتساب لا يخبرنا هل أُرسلت الرسالة، فنسأل
  if (await openChat(phone, text) && await confirmDlg(`هل أرسلت التذكير إلى ${a.patientName}؟`)) await told(a.id);
}

// ضغطة «واتساب» (أو «اتصال» لرقم خاص) على مريض
export async function contactPatient(pid, call, from) {
  const p = getPatients().find((x) => x.id === pid);
  if (!p || !(call ? isDoctor() : can('whatsapp'))) return;
  const num = (call ? p.phone || p.whatsapp : p.whatsapp || p.phone) || (isDoctor() ? await getPrivatePhone(pid) : '');
  if (!num) return toastErr('لا يوجد رقم مسجّل. أضفه من «تعديل الملف».');
  if (call) { location.href = telHref(num); return; }
  modal(`<h2>واتساب: ${esc(p.name)}</h2>
    <div class="opts"><button class="btn block" id="w-call">${ic('phone', 18)} مكالمة واتساب</button>
      <small class="muted">تنفتح محادثته، ثم اضغط علامة الاتصال أعلاها.</small>
      <button class="btn block" id="w-rem" disabled>${ic('calendar', 18)} إرسال تذكير بالموعد</button>
      <small class="muted" id="w-note">جارٍ البحث عن موعده…</small>
      <button class="btn block" id="w-msg">${ic('pen', 18)} رسالة مخصصة</button>
      <div id="w-box" hidden><label class="f">نص الرسالة<textarea id="w-text" rows="4"></textarea></label>
        <div class="error" id="err"></div><button class="btn green block" id="w-send">إرسال</button></div></div>`, (el, close) => {
    const $ = (id) => el.querySelector(id);
    $('#w-call').onclick = () => { close(); openChat(num); };
    $('#w-msg').onclick = () => { $('#w-box').hidden = false; $('#w-text').focus(); };
    $('#w-send').onclick = () => {
      const text = $('#w-text').value.trim();
      if (!text) return ($('#err').textContent = 'اكتب الرسالة أولاً.');
      close(); openChat(num, text);
    };
    if (!waSettings().enabled) { $('#w-note').textContent = 'التذكيرات متوقفة من لوحة التحكم.'; return; }
    nextAppointment(pid, from).then((a) => {
      $('#w-note').textContent = a ? `موعده ${keyToDisplay(a.date)} الساعة ${fmt12(a.time)}${a.reminderSentAt ? ' · سبق تذكيره' : ''}` : 'لا يوجد موعد محجوز.';
      $('#w-rem').disabled = !a;
      $('#w-rem').onclick = () => { close(); sendReminder(a, num); };
    }, () => ($('#w-note').textContent = 'تعذر تحميل مواعيده. تأكد من الإنترنت.'));
  });
}

export function renderMessages(root) {
  const wa = waSettings();
  root.innerHTML = backBar(isDoctor() ? 'الرسائل' : 'تذكير المواعيد') + `<div class="page">
    ${wa.enabled || !can('whatsapp') ? '' : '<div class="banner">تذكيرات واتساب متوقفة من لوحة التحكم.</div>'}
    <div class="card"><label class="f">مواعيد يوم
      <select id="when">${[0, 1, 2, 3].map((n) => `<option value="${n}" ${n === +wa.daysBefore ? 'selected' : ''}>${['اليوم', 'غداً', 'بعد يومين', 'بعد 3 أيام'][n]}</option>`).join('')}</select></label>
      <div id="list" class="muted">…</div>
      ${isDoctor() ? '<p class="muted">يفتح واتساب الأعمال برسالة جاهزة، وتضغط إرسال.</p>' : `<p class="muted">اتصل بالمريض وذكّره بموعده، ثم اضغط «ذكّرته».${can('whatsapp') ? ' أو اضغط «واتساب» لإرسال رسالة جاهزة.' : ''}</p>${clinicLine()}`}</div></div>`;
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
    off = watchAppointments(date, async (list, failed) => {
      const rows = list.filter((a) => a.status === 'booked' && (a.phone || a.patientId));
      // المريض بلا رقم ظاهر: الطبيب يرى رقمه الخاص، والاستقبال يرى الاسم فقط ويبلّغ الطبيب
      const phones = {};
      await Promise.all(rows.map(async (a) => { phones[a.id] = a.phone || (isDoctor() ? await getPrivatePhone(a.patientId).catch(() => '') : ''); }));
      const when = root.querySelector('#when'); // null = انتقل لشاشة أخرى أثناء التحميل
      if (failed) { root.querySelector('#list').textContent = 'تعذر تحميل المواعيد. تأكد من الإنترنت.'; return; }
      if (!when || date !== addDays(todayKey(), Number(when.value))) return;
      root.querySelector('#list').innerHTML = rows.length ? rows.map((a) => `
        <div class="row" role="group" aria-label="تذكير ${esc(a.patientName)}"><b class="tm">${esc(fmt12(a.time))}</b><div class="t">${esc(a.patientName)}${phones[a.id] ? `<small dir="ltr">${esc(phones[a.id])}</small>` : noPhone(a)}</div>
          ${a.reminderSentAt ? `<span class="badge ok">${ic('check', 14)} تم التذكير</span>` : ''}
          ${phones[a.id] && !isDoctor() ? `<div class="acts">${callBtn(phones[a.id])}${can('whatsapp') ? `<button class="btn green" data-id="${a.id}" ${wa.enabled ? '' : 'disabled'}>واتساب</button>` : ''}${a.reminderSentAt ? '' : `<button class="btn ghost" data-told="${a.id}">ذكّرته</button>`}</div>`
            : phones[a.id] ? `<button class="btn green" data-id="${a.id}" ${wa.enabled ? '' : 'disabled'}>واتساب</button>`
            : isDoctor() ? `<button class="btn ghost" data-go="patient/${a.patientId}">فتح الملف</button>`
            : a.reminderSentAt ? '' : a.doctorNotify ? '<span class="badge warn">أُبلغ الطبيب</span>'
            : `<button class="btn" data-tell="${a.id}">بلّغ الطبيب</button>`}</div>`).join('')
        : 'لا توجد مواعيد بهذا اليوم.';
      root.querySelectorAll('button[data-id]').forEach((b) => (b.onclick = () => {
        const a = rows.find((x) => x.id === b.dataset.id);
        sendReminder(a, phones[a.id]);
      }));
      root.querySelectorAll('button[data-told]').forEach((b) => (b.onclick = () => guard(b, () => told(b.dataset.told))));
      root.querySelectorAll('button[data-tell]').forEach((b) => (b.onclick = async () => {
        b.disabled = true;
        try { await setAppointment(b.dataset.tell, { doctorNotify: true }); toast('أُبلغ الطبيب ليذكّر المريض'); }
        catch { b.disabled = false; toastErr('تعذر الإبلاغ، أعد المحاولة'); }
      }));
    });
  };
  root.querySelector('#when').onchange = load;
  const un = watchPatients(load);
  load();
  return () => { off?.(); un(); };
}
