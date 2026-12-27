import { esc, fmtMoney } from '../format.js';
import { go } from '../nav.js';
import { isDoctor, can } from '../session.js';
import { chargeUnpaidConsult, unpaidConsult } from '../finance.js';
import { openReceive } from './receive.js';
import { offerNext } from './booking.js';
import { watchQueue, watchPatients, setQueueStatus, setQueuePriority, decideQueue, getPatients, getFinance } from '../data.js';
import { avatar, modal, patientPicker, handleArrival, guard, confirmDlg } from '../ui.js';
import { backBar, fmtArrival } from './common.js';

const STATUS = {
  waiting: ['ينتظر', ''], in: ['عند الطبيب', 'ok'], blocked: ['بانتظار موافقة الطبيب', 'warn'],
  declined: ['اعتذار الطبيب', 'off'], done: ['انتهى', ''],
};

export function renderQueue(root) {
  const doctor = isDoctor();
  root.innerHTML = backBar(doctor ? 'الدور' : 'الجدول (الدور)', `<button class="btn" id="add">+ بدون موعد</button>`) +
    `<div class="page"><div id="list"></div></div>`;
  root.querySelector('#back').onclick = () => (go(''));

  let q = [], failed = false;
  const debts = {}; // ديون من ينتظر موافقة الطبيب. null = تعذر التحميل
  const draw = () => {
    const pats = Object.fromEntries(getPatients().map((p) => [p.id, p]));
    const live = q.filter((x) => x.status !== 'removed');
    const rank = { in: 0, blocked: 1, waiting: 2, declined: 3, done: 4 };
    live.sort((a, b) => (rank[a.status] - rank[b.status]) || (b.priority - a.priority) ||
      ((a.arrivedAt?.seconds ?? 0) - (b.arrivedAt?.seconds ?? 0)));
    const box = root.querySelector('#list');
    if (!live.length) { box.innerHTML = `<div class="card muted">${failed ? 'تعذر تحميل الدور. تأكد من الإنترنت.' : 'لا يوجد أحد بالدور اليوم.'}</div>`; return; }
    let n = 0;
    box.innerHTML = '<div class="card">' + live.map((x) => {
      const [label, cls] = STATUS[x.status] || [x.status, ''];
      if (x.status === 'waiting') n++;
      const acts = [];
      if (doctor) {
        if (x.status === 'waiting') acts.push(`<button class="btn" data-a="enter" data-id="${x.id}" data-p="${x.patientId}">ادخله للطبيب</button>`);
        if (x.status === 'in') acts.push(`<button class="btn ghost" data-a="open" data-p="${x.patientId}">فتح الملف</button><button class="btn green" data-a="done" data-id="${x.id}" data-p="${x.patientId}">انتهى</button>`);
        if (x.status === 'blocked') acts.push(`<button class="btn green" data-a="ok" data-id="${x.id}">موافق</button><button class="btn red" data-a="no" data-id="${x.id}">اعتذار</button>`);
      }
      if (x.status === 'waiting') acts.push(`<button class="btn ghost" data-a="prio" data-id="${x.id}" data-v="${x.priority ? 0 : 1}">${x.priority ? 'إلغاء الطارئ' : 'تعيين كطارئ'}</button>`);
      if (can('recordPayments') && ['waiting', 'in', 'done'].includes(x.status)) acts.push(`<button class="btn ghost" data-a="pay" data-p="${x.patientId}">تسديد</button>`);
      if (['waiting', 'declined'].includes(x.status)) acts.push(`<button class="btn ghost" data-a="rm" data-id="${x.id}">إزالة</button>`);
      return `<div class="row qrow" role="group" aria-label="${esc(x.patientName)}">
        ${avatar(pats[x.patientId] || { name: x.patientName }, 44)}
        <div class="t">${esc(x.patientName)} ${x.priority && x.status === 'waiting' ? '<span class="badge off">طارئ</span>' : ''}
          <small>${x.status === 'waiting' ? `رقم ${n} · ` : ''}وصل ${fmtArrival(x)} ${x.chiefComplaint ? '· ' + esc(x.chiefComplaint) : ''}</small>
          ${x.status === 'blocked' && doctor ? `<small>${debts[x.id] === undefined ? 'جارٍ تحميل دينه…' : debts[x.id] ? 'عليه ' + fmtMoney(debts[x.id].balance) : 'تعذر تحميل مبلغ دينه'} · <a href="#" data-go="patient/${x.patientId}">فتح الملف ومراجعة الدفعات</a></small>` : ''}
          ${x.status === 'declined' && !doctor ? '<small style="color:var(--bad)">اطلب منه تسديد المتبقي أولاً</small>' : ''}
        </div>
        <span class="badge ${cls}">${label}</span>
        <div class="acts">${acts.join('')}</div></div>`;
    }).join('') + '</div>';
    const x_name = (pid) => live.find((l) => l.patientId === pid)?.patientName || '';
    box.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => guard(b, async () => {
      const { a, id, p, v } = b.dataset;
      if (a === 'enter') { await setQueueStatus(id, 'in'); go('patient/' + p); }
      else if (a === 'open') go('patient/' + p);
      else if (a === 'done') {
        const fee = await unpaidConsult(p);
        if (fee && !await confirmDlg(`${x_name(p)} لم يسدد الكشفية. عند الإنهاء ينزل ${fmtMoney(fee)} ديناً عليه. إنهاء الزيارة؟`)) return;
        await chargeUnpaidConsult(p); await setQueueStatus(id, 'done');
      } // الكشفية أولاً: إن فشلت لا تنتهي الزيارة بلا تسجيلها
      else if (a === 'pay') await openReceive({ patient: pats[p] || { id: p, name: x_name(p) }, onDone: () => offerNext(p) });
      else if (a === 'ok') await decideQueue(id, true);
      else if (a === 'no') await decideQueue(id, false);
      else if (a === 'prio') await setQueuePriority(id, Number(v));
      else if (a === 'rm' && await confirmDlg(`إزالة ${live.find((l) => l.id === id)?.patientName || ''} من الدور؟`)) await setQueueStatus(id, 'removed');
    })));
  };
  const u1 = watchQueue((l, bad) => {
    q = l; failed = bad; draw();
    if (doctor) l.filter((x) => x.status === 'blocked' && !debts[x.id]).forEach((x) => getFinance(x.patientId).then((f) => { debts[x.id] = f; draw(); }));
  });
  const u2 = watchPatients(draw);

  root.querySelector('#add').onclick = () => modal(`<h2>مراجع بدون موعد</h2><div id="pk"></div>
    <button class="btn ghost block" id="np">+ مريض جديد غير مسجّل</button>`, (el, close) => {
    patientPicker(el.querySelector('#pk'), (p) => handleArrival(p, 'walkin', () => close()));
    el.querySelector('#np').onclick = () => { close(); go('new-patient'); };
  });
  return () => { u1(); u2(); };
}
