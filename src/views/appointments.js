import { esc, fmt12 } from '../format.js';
import { ic } from '../icons.js';
import { go } from '../nav.js';
import { can } from '../session.js';
import {
  todayKey, addDays, keyToDisplay, watchAppointments, createAppointment, setAppointment, arriveAppointment, getPatients, watchPatients,
} from '../data.js';
import { modal, patientPicker, handleArrival, toast, toastErr, time12, guard, confirmDlg } from '../ui.js';
import { backBar } from './common.js';

const TYPE = { confirmed: 'مؤكد', scheduled: 'مجدول' };
const REC = { '': '', 1: 'كل شهر', 2: 'كل شهرين', 3: 'كل 3 أشهر' };
const ST = { booked: ['محجوز', ''], arrived: ['وصل', 'ok'], cancelled: ['ملغى', 'off'] };

export function renderAppointments(root) {
  let day = todayKey();
  let list = [];
  const allowNew = can('createAppointment');
  root.innerHTML = backBar('المواعيد') + `<div class="page">
    <div class="card daynav"><button class="iconbtn" id="prev" aria-label="اليوم السابق">${ic('chevR', 20)}</button>
      <label class="t daypick"><b id="lbl"></b> ${ic('calendar', 18)}<small class="muted" id="sub"></small><input type="date" id="pick" aria-label="الانتقال إلى تاريخ"></label>
      <button class="iconbtn" id="next" aria-label="اليوم التالي">${ic('chevL', 20)}</button></div>
    <div style="display:flex;gap:8px;margin-bottom:12px">
      <button class="btn ghost" id="today">اليوم</button>
      ${allowNew ? '<button class="btn" id="add" style="flex:1">+ حجز موعد</button>'
        : '<div class="banner" style="flex:1;margin:0">اكتملت حجوزات اليوم، أعطه موعداً آخر</div>'}
    </div>
    <div class="card" id="list"></div></div>`;
  root.querySelector('#back').onclick = () => (go(''));

  let off = null;
  const load = () => {
    off?.();
    root.querySelector('#lbl').textContent = keyToDisplay(day);
    root.querySelector('#sub').textContent = day === todayKey() ? 'اليوم' : '';
    root.querySelector('#pick').value = day;
    off = watchAppointments(day, (l) => { list = l; draw(); });
  };
  const draw = () => {
    const box = root.querySelector('#list');
    const active = list.filter((a) => a.status !== 'cancelled' || true);
    if (!active.length) { box.innerHTML = '<div class="muted">لا توجد مواعيد بهذا اليوم.</div>'; return; }
    box.innerHTML = active.map((a) => {
      const [sl, sc] = ST[a.status] || ['', ''];
      return `<div class="row"><b class="tm">${esc(fmt12(a.time))}</b>
        <div class="t">${esc(a.patientName)}<small>${esc(a.phone || '')} · ${TYPE[a.type] || ''}${a.recurrence ? ' · ' + REC[a.recurrence] : ''}${a.note ? ' · ' + esc(a.note) : ''}</small></div>
        <span class="badge ${sc}">${sl}</span>
        <div class="acts">${a.status === 'booked' && day === todayKey() && a.patientId ? `<button class="btn green" data-a="arr" data-id="${a.id}">وصل</button>` : ''}
        ${a.status === 'booked' ? `<button class="btn ghost" data-a="cx" data-id="${a.id}">إلغاء</button>` : ''}</div></div>`;
    }).join('');
    box.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => guard(b, async () => {
      const a = list.find((x) => x.id === b.dataset.id);
      if (b.dataset.a === 'cx') { if (await confirmDlg('إلغاء هذا الموعد؟')) await setAppointment(a.id, { status: 'cancelled' }); }
      else {
        const p = getPatients().find((x) => x.id === a.patientId);
        if (!p) return toastErr('ملف المريض لم يُحمَّل بعد. أعد المحاولة.');
        await handleArrival(p, 'appointment', async (ok) => {
          if (!ok) return;
          const next = await arriveAppointment(a);
          if (next) toast(`حُجز موعده الدوري القادم: ${keyToDisplay(next)} الساعة ${fmt12(a.time)}`, 5000);
        });
      }
    })));
  };
  const step = (n) => { day = addDays(day, n); load(); };
  root.querySelector('#next').onclick = () => step(1);
  root.querySelector('#prev').onclick = () => step(-1);
  root.querySelector('#today').onclick = () => { day = todayKey(); load(); };
  const pick = root.querySelector('#pick');
  pick.onclick = () => { try { pick.showPicker(); } catch { /* متصفح قديم: يفتحه بنفسه */ } };
  pick.onchange = () => { if (pick.value) { day = pick.value; load(); } };
  const un = watchPatients(() => {});
  load();

  root.querySelector('#add')?.addEventListener('click', () => {
    let picked = null;
    modal(`<h2>حجز موعد — ${keyToDisplay(day)}</h2>
      <div id="pk"></div><div id="sel" class="muted"></div>
      <div class="grid2" style="margin-top:12px">
        <label class="f">الاسم (إذا غير مسجّل)<input id="nm"></label>
        <label class="f">الهاتف<input id="ph" dir="ltr" inputmode="tel"></label></div>
      <div class="grid2">
        <div class="f">الساعة<input id="tm" type="hidden" value="10:00"></div>
        <label class="f">النوع<select id="ty"><option value="confirmed">مؤكد</option><option value="scheduled">مجدول (مراجعة دورية)</option></select></label></div>
      <label class="f" id="rc" hidden>التكرار<select id="rec"><option value="">بدون</option><option value="1">كل شهر</option><option value="2">كل شهرين</option><option value="3">كل 3 أشهر</option></select><small class="muted">الموعد القادم يُحجز تلقائياً عند الضغط على «وصل».</small></label>
      <label class="f">ملاحظة<input id="nt"></label>
      <div class="error" id="err"></div>
      <button class="btn block" id="ok">حفظ الموعد</button>`, (el, close) => {
      time12(el.querySelector('#tm'));
      patientPicker(el.querySelector('#pk'), (p) => {
        picked = p;
        el.querySelector('#sel').textContent = `تم اختيار ${p.name} — ملف ${p.fileNo}`;
        el.querySelector('#nm').value = p.name; el.querySelector('#ph').value = p.whatsapp || p.phone || '';
        el.querySelector('#pk .results').innerHTML = '';
      });
      el.querySelector('#ty').onchange = (e) => (el.querySelector('#rc').hidden = e.target.value !== 'scheduled');
      el.querySelector('#ok').onclick = (e) => guard(e.currentTarget, async () => {
        const name = el.querySelector('#nm').value.trim(), time = el.querySelector('#tm').value;
        if (!name || !time) return (el.querySelector('#err').textContent = 'الاسم والساعة مطلوبان.');
        const clash = list.find((a) => a.time === time && a.status === 'booked');
        if (clash && !await confirmDlg(`يوجد موعد آخر الساعة ${fmt12(time)} (${clash.patientName}). حجز على أي حال؟`)) return;
        await createAppointment({
          patientId: picked?.id ?? null, patientName: name, phone: el.querySelector('#ph').value.trim(),
          date: day, time, type: el.querySelector('#ty').value,
          recurrence: el.querySelector('#ty').value === 'scheduled' ? el.querySelector('#rec').value || null : null,
          note: el.querySelector('#nt').value.trim(),
        });
        toast('تم حجز الموعد'); close();
      });
    });
  });
  return () => { off?.(); un(); };
}
