import { esc, fmt12 } from '../format.js';
import { can } from '../session.js';
import { createAppointment, getPatients, upcoming, todayKey, okPhone, BAD_PHONE } from '../data.js';
import { needsNext, renamed } from '../ptypes.js';
import { modal, patientPicker, toast, time12, guard, confirmDlg, fieldErr } from '../ui.js';
import { apptCalendar, activeOnly, dayTitle } from './calendar.js';

let lastTime = '10:00';

// الساعة المقترحة: نصف ساعة بعد آخر موعد بذلك اليوم
export function suggestTime(times, def) {
  const last = times.filter(Boolean).sort().at(-1);
  if (!last) return def;
  const [h, m] = last.split(':').map(Number), t = Math.min(Math.ceil((h * 60 + m + 30) / 5) * 5, 23 * 60 + 55);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

// قبل كل حجز: هل الوقت محجوز، أو للمريض موعد آخر بنفس اليوم؟ true = احجز
export async function okTime(list, time, pid) {
  const own = pid && list?.find((a) => a.patientId === pid && a.status !== 'cancelled');
  if (own && !await confirmDlg(`${own.patientName} عنده موعد بنفس اليوم الساعة ${fmt12(own.time)}. حجز موعد ثانٍ؟`)) return false;
  const clash = list?.find((a) => a !== own && a.time === time && a.status === 'booked');
  return !clash || confirmDlg(`يوجد موعد آخر الساعة ${fmt12(time)} (${clash.patientName}). حجز على أي حال؟`);
}

// حجز موعد من التقويم. patient: موعد الجلسة القادمة لمريض محدد، وبدونه يُختار المريض من النافذة
export function openBooking({ patient = null, note = '', day = null, onDone }) {
  if (!can('createAppointment')) return;
  let picked = patient, cal, un = () => {};
  modal(`<h2>${patient ? 'موعد الجلسة القادمة — ' + esc(patient.name) : 'حجز موعد'}</h2>
    <div id="have"></div>
    ${patient ? '' : `<div id="pk"></div><div id="sel" class="muted"></div>
    <div class="grid2" id="man" style="margin-top:12px"><label class="f">الاسم (إذا غير مسجّل)<input id="nm"></label>
      <label class="f">الهاتف<input id="ph" dir="ltr" inputmode="tel"></label></div>`}
    <div class="card" id="cal"></div>
    <div class="f">الساعة<input id="tm" type="hidden" value="${lastTime}"></div>
    ${patient ? '' : `<label class="f">النوع<select id="ty"><option value="confirmed">مؤكد</option><option value="scheduled">مجدول (مراجعة دورية)</option></select></label>
    <label class="f" id="rc" hidden>التكرار<select id="rec"><option value="">بدون</option><option value="1">كل شهر</option><option value="2">كل شهرين</option><option value="3">كل 3 أشهر</option></select><small class="muted">الموعد القادم يُحجز تلقائياً عند الضغط على «وصل».</small></label>`}
    <label class="f">ملاحظة<input id="nt" value="${esc(note)}"></label>
    <div class="error" id="err"></div>
    <button class="btn block" id="ok">حفظ الموعد</button>
    ${patient ? '<button class="btn ghost block" id="no" style="margin-top:8px">بدون موعد</button>' : ''}`, (el, close) => {
    const $ = (id) => el.querySelector(id);
    let date = null, list, touched = false, suggested = null;
    const clock = () => { $('.time12')?.remove(); time12($('#tm')); $('.time12').addEventListener('change', () => (touched = true)); };
    clock();
    cal = apptCalendar($('#cal'), { day, book: true, onChange: (d, l) => {
      date = d; list = l;
      if (d && l && !touched && suggested !== d) { suggested = d; $('#tm').value = suggestTime(activeOnly(l).map((a) => a.time), lastTime); clock(); }
    } });
    // موعد قادم موجود: تنبيه حتى لا يُحجز له مرتين
    const have = (p) => upcoming(p.id, todayKey()).then((l) => {
      if (picked === p) $('#have').innerHTML = l.length ? `<div class="banner"><span>عنده موعد محجوز:${l.slice(0, 3).map((a) => `<br>${a.date === todayKey() ? 'اليوم' : dayTitle(a.date)} الساعة ${esc(fmt12(a.time))}`).join('')}</span></div>` : '';
    }, () => {});
    if (patient) have(patient);
    else {
      un = patientPicker($('#pk'), (p) => {
        // الاسم والرقم من ملفه حصراً: كتابتهما باليد كانت تربط الموعد بملف شخص آخر
        picked = p; have(p); $('#man').hidden = $('#pk').hidden = true;
        $('#sel').innerHTML = `<div class="row"><div class="t"><b>${esc(p.name)}</b><small>ملف ${p.fileNo} · <bdi dir="ltr">${esc(p.whatsapp || p.phone || '—')}</bdi></small></div><button type="button" class="btn ghost" id="other">تغيير المريض</button></div>`;
        $('#other').onclick = () => {
          picked = null; $('#sel').innerHTML = $('#have').innerHTML = $('#pk .results').innerHTML = $('#pk input').value = '';
          $('#man').hidden = $('#pk').hidden = false; $('#pk input').focus();
        };
      });
      $('#ty').onchange = (e) => ($('#rc').hidden = e.target.value !== 'scheduled');
    }
    $('#no')?.addEventListener('click', close);
    $('#ok').onclick = (e) => guard(e.currentTarget, async () => {
      const err = (t) => ($('#err').textContent = t);
      const name = picked ? picked.name : $('#nm').value.trim(), phone = picked ? picked.whatsapp || picked.phone || '' : $('#ph').value.trim(), time = $('#tm').value, type = $('#ty')?.value || 'confirmed';
      err('');
      if (!name) return fieldErr($('#nm'), 'اكتب اسم المريض أو اختره من البحث.');
      if (!picked && !okPhone(phone)) return fieldErr($('#ph'), BAD_PHONE);
      if (!date) return err('اختر يوم الموعد من التقويم.');
      if (list === undefined) return err('انتظر حتى تُحمَّل مواعيد اليوم.');
      const at = date;
      if (!await okTime(list, time, picked?.id)) return;
      await createAppointment({
        patientId: picked?.id ?? null, patientName: name, phone,
        date: at, time, type, recurrence: type === 'scheduled' ? $('#rec').value || null : null, note: $('#nt').value.trim(),
      });
      lastTime = time;
      close(); toast(`تم. الموعد ${dayTitle(at)} الساعة ${fmt12(time)}`, 5000); onDone?.(at);
    });
  }, () => { cal?.off(); un(); });
}

// بعد التسديد: الحشوات والتنظيف تحتاج جلسة قادمة. type: العمل المدفوع، وبدونه ما اشتُغل اليوم أو ما زال قيد العمل
export function offerNext(pid, type) {
  const p = getPatients().find((x) => x.id === pid), t = todayKey();
  const types = type ? [type] : (p?.workLog || []).filter((x) => x.status === 'started' || (x.status === 'done' && x.date === t) || x.sessions?.some((s) => s.date === t)).map((x) => x.type);
  const hit = types.find(needsNext);
  if (p && hit) openBooking({ patient: p, note: renamed(hit) });
}
