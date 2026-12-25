import { esc, fmt12 } from '../format.js';
import { can } from '../session.js';
import { addDays, createAppointment, getPatients, nextAppointment, todayKey } from '../data.js';
import { needsNext, renamed } from '../ptypes.js';
import { modal, patientPicker, toast, time12, guard, confirmDlg } from '../ui.js';
import { apptCalendar, activeOnly, dayTitle } from './calendar.js';

let lastTime = '10:00';

// الساعة المقترحة: نصف ساعة بعد آخر موعد بذلك اليوم
export function suggestTime(times, def) {
  const last = times.filter(Boolean).sort().at(-1);
  if (!last) return def;
  const [h, m] = last.split(':').map(Number), t = Math.min(Math.ceil((h * 60 + m + 30) / 5) * 5, 23 * 60 + 55);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

// حجز موعد من التقويم. patient: موعد الجلسة القادمة لمريض محدد، وبدونه يُختار المريض من النافذة
export function openBooking({ patient = null, note = '', day = null, onDone }) {
  if (!can('createAppointment')) return;
  let picked = patient, cal, un = () => {};
  modal(`<h2>${patient ? 'موعد الجلسة القادمة — ' + esc(patient.name) : 'حجز موعد'}</h2>
    <div id="have"></div>
    ${patient ? '' : `<div id="pk"></div><div id="sel" class="muted"></div>
    <div class="grid2" style="margin-top:12px"><label class="f">الاسم (إذا غير مسجّل)<input id="nm"></label>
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
    const have = (p) => nextAppointment(p.id, addDays(todayKey(), 1)).then((a) => {
      if (picked === p) $('#have').innerHTML = a ? `<div class="banner">عنده موعد محجوز: ${dayTitle(a.date)} الساعة ${esc(fmt12(a.time))}</div>` : '';
    }, () => {});
    if (patient) have(patient);
    else {
      un = patientPicker($('#pk'), (p) => {
        picked = p; have(p);
        $('#sel').textContent = `تم اختيار ${p.name} — ملف ${p.fileNo}`;
        $('#nm').value = p.name; $('#ph').value = p.whatsapp || p.phone || '';
        $('#pk .results').innerHTML = '';
      });
      $('#ty').onchange = (e) => ($('#rc').hidden = e.target.value !== 'scheduled');
    }
    $('#no')?.addEventListener('click', close);
    $('#ok').onclick = (e) => guard(e.currentTarget, async () => {
      const err = (t) => ($('#err').textContent = t);
      const name = patient ? patient.name : $('#nm').value.trim(), time = $('#tm').value, type = $('#ty')?.value || 'confirmed';
      err('');
      if (!name) return err('اكتب اسم المريض أو اختره من البحث.');
      if (!date) return err('اختر يوم الموعد من التقويم.');
      if (list === undefined) return err('انتظر حتى تُحمَّل مواعيد اليوم.');
      const at = date, clash = list?.find((a) => a.time === time && a.status === 'booked');
      if (clash && !await confirmDlg(`يوجد موعد آخر الساعة ${fmt12(time)} (${clash.patientName}). حجز على أي حال؟`)) return;
      await createAppointment({
        patientId: picked?.id ?? null, patientName: name, phone: patient ? patient.whatsapp || patient.phone || '' : $('#ph').value.trim(),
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
