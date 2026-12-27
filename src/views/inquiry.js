import { esc, fmtMoney, fmt12 } from '../format.js';
import { go } from '../nav.js';
import { can, isDoctor } from '../session.js';
import { todayKey, keyToDisplay, watchAppointments, watchQueue, watchPatients, getFinance, getPatients } from '../data.js';
import { modal, patientPicker, handleArrival } from '../ui.js';
import { backBar } from './common.js';

export function renderInquiry(root) {
  if (!can('inquiry')) { go(''); return; }
  root.innerHTML = backBar('الاستعلام', `<button class="btn" id="walk">+ بدون موعد</button>`) + `<div class="page">
    <div class="tiles" id="stats"></div><div style="height:16px"></div>
    <div class="card"><h2>حجوزات اليوم — ${keyToDisplay(todayKey())}</h2><div id="appts" class="muted">…</div></div>
    <div class="card"><h2>عليهم مبالغ</h2><div id="debts" class="muted">…</div></div></div>`;
  root.querySelector('#back').onclick = () => (go(''));

  let appts = [], q = [], bad = {};
  const stats = () => {
    const waiting = q.filter((x) => x.status === 'waiting').length;
    const booked = appts.filter((a) => a.status === 'booked').length;
    root.querySelector('#stats').innerHTML =
      [['حجوزات اليوم', appts.filter((a) => a.status !== 'cancelled').length], ['بانتظار الوصول', booked], ['ينتظرون الآن', waiting]].map(([t, n], i) => [t, (i < 2 ? bad.a : bad.q) ? '–' : n])
        .map(([t, n]) => `<div class="tile" style="min-height:90px"><span style="font-size:32px">${n}</span>${t}</div>`).join('');
    root.querySelector('#appts').innerHTML = appts.length
      ? appts.map((a) => `<div class="row"><b class="tm">${esc(fmt12(a.time))}</b><div class="t">${esc(a.patientName)}</div>
          <span class="badge ${a.status === 'arrived' ? 'ok' : a.status === 'cancelled' ? 'off' : ''}">${{ booked: 'محجوز', arrived: 'وصل', cancelled: 'ملغى' }[a.status]}</span></div>`).join('')
      : bad.a ? 'تعذر تحميل الحجوزات. تأكد من الإنترنت.' : 'لا حجوزات اليوم.';
  };
  const debts = async () => {
    const list = getPatients().filter((p) => p.owes);
    const box = root.querySelector('#debts');
    if (!list.length) { box.textContent = 'لا يوجد مدينون.'; return; }
    const showAmt = isDoctor() || can('showDebtAmount');
    const rows = await Promise.all(list.map(async (p) => ({ p, f: showAmt ? await getFinance(p.id) : null })));
    box.innerHTML = rows.map(({ p, f }) => `<div class="row"><div class="t">${esc(p.name)}<small>${esc(p.phone || p.whatsapp || '')}</small></div>
      <span class="badge off">${showAmt && f?.balance ? fmtMoney(f.balance) : 'عليه مبلغ'}</span></div>`).join('');
  };
  const u1 = watchAppointments(todayKey(), (l, b) => { appts = l; bad.a = b; stats(); });
  const u2 = watchQueue((l, b) => { q = l; bad.q = b; stats(); });
  const u3 = watchPatients(debts);

  root.querySelector('#walk').onclick = () => modal(`<h2>مراجع بدون موعد</h2><div id="pk"></div>
    <button class="btn ghost block" id="np">+ مريض جديد غير مسجّل</button>`, (el, close) => {
    patientPicker(el.querySelector('#pk'), (p) => handleArrival(p, 'walkin', () => close()));
    el.querySelector('#np').onclick = () => { close(); go('new-patient'); };
  });
  return () => { u1(); u2(); u3(); };
}
