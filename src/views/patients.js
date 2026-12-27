import { can, isDoctor } from '../session.js';
import { go, back } from '../nav.js';
import { esc, fmtMoney } from '../format.js';
import { avatar, patientPicker } from '../ui.js';
import { getPatients, watchPatients, watchFinance, keyToDisplay, normAr } from '../data.js';
import { typeName } from '../ptypes.js';
import { ic } from '../icons.js';
import { backBar, knownRows, contactBtns, clinicLine, bookBtn } from './common.js';
import { ST, SESSIONS } from './work.js';

// سجل المراجعين (الطبيب والاستقبال): بحث، ثم الكل حسب الأبجدية
export function renderPatients(root) {
  const add = can('newPatients');
  root.innerHTML = backBar('سجل المراجعين', add ? `<button class="btn" id="addp">${ic('plus', 18)} مريض جديد</button>` : '') + `<div class="page"><div class="card"><div id="pk"></div><div class="muted">الاسم الأحمر: عليه دين.</div>${clinicLine()}</div><div id="reg"></div></div>`;
  root.querySelector('#back').onclick = () => go('');
  if (add) root.querySelector('#addp').onclick = () => go('new-patient');
  const reg = root.querySelector('#reg');
  const u1 = patientPicker(root.querySelector('#pk'), (p) => go('patient/' + p.id), { focus: false, acts: contactBtns });
  const search = root.querySelector('#pk input');
  search.addEventListener('input', () => (reg.hidden = !!search.value.trim()));
  const u2 = watchPatients((list) => {
    const groups = {}, years = {};
    list.map((p) => [normAr(p.name), p]).sort((a, b) => a[0].localeCompare(b[0], 'ar')).forEach(([n, p]) => {
      (groups[n[0] || '؟'] ||= []).push(p);
      const y = (p.createdAt?.toDate ? p.createdAt.toDate() : new Date()).getFullYear();
      years[y] = (years[y] || 0) + 1;
    });
    const letters = Object.keys(groups);
    reg.innerHTML = `<div class="card"><div class="row"><div class="t"><b>عدد المراجعين المسجّلين</b></div><b style="font-size:22px">${list.length}</b></div>
        ${Object.entries(years).reverse().map(([y, n]) => `<div class="row"><div class="t">الجدد سنة ${y}</div><b>${n}</b></div>`).join('')}</div>
      <div class="letters">${letters.map((l, i) => `<button type="button" data-l="${i}">${esc(l)}</button>`).join('')}</div>
      ${letters.map((l, i) => `<div class="card reg" id="l${i}"><h2>${esc(l)}</h2>${groups[l].map((p) => `<div class="row"><button type="button" class="open" data-go="patient/${p.id}">
        <span class="t"><span class="${p.owes ? 'owes' : ''}">${esc(p.name)}</span><small>ملف ${p.fileNo} · <bdi dir="ltr">${esc(p.phone || p.whatsapp || '—')}</bdi>${p.area ? ' · ' + esc(p.area) : ''}${p.owes ? ' · عليه دين' : ''}</small></span>${ic('chevL', 18)}</button>${contactBtns(p)}</div>`).join('')}</div>`).join('')}`;
    reg.querySelectorAll('[data-l]').forEach((b) => (b.onclick = () => reg.querySelector('#l' + b.dataset.l).scrollIntoView({ behavior: 'smooth' })));
  });
  return () => { u1(); u2(); };
}

// ملف المريض عند الاستقبال: ما عُمل له والدين فقط. بلا كلف ولا دفعات ولا كمبلكيشن ولا تاريخ طبي
export function renderPatientInfo(root, id) {
  let debt = null;
  const draw = () => {
    const p = getPatients().find((x) => x.id === id);
    const nums = [...new Set([p?.whatsapp, p?.phone].filter(Boolean))];
    const age = p?.birthYear ? new Date().getFullYear() - p.birthYear + ' سنة' : '';
    root.innerHTML = backBar(p?.name || 'ملف المريض') + (!p ? '<div class="page muted">جارٍ التحميل…</div>' : `<div class="page">
      <div class="card" style="display:flex;gap:14px;align-items:center">${avatar(p, 64)}
        <div class="t" style="flex:1;min-width:0"><h2 style="margin:0">${esc(p.name)}</h2>
          <div class="muted">${['ملف ' + p.fileNo, p.gender, age, p.area, p.landmark && 'قرب ' + p.landmark, p.job && 'الوظيفة: ' + p.job].filter(Boolean).map(esc).join(' · ')}</div>
          <div class="muted">${nums.length ? nums.map((n) => `<bdi dir="ltr">${esc(n)}</bdi>`).join(' · ') : p.phonePrivate ? 'الرقم عند الطبيب' : 'بلا رقم هاتف'}</div>${contactBtns(p)}<div class="acts">${bookBtn(id)}</div></div></div>
      ${p.owes ? `<div class="alertbar">${ic('wallet', 20)}<span>عليه دين${debt ? ': ' + fmtMoney(debt) : ''}</span></div>` : '<div class="card muted">لا يوجد عليه دين.</div>'}
      ${knownRows(p) ? `<div class="card"><h2>${ic('users', 20)}أشخاص معروفون لدينا</h2>${knownRows(p)}</div>` : ''}
      ${p.pendingWork ? `<div class="card"><h2>ما لم يُنجز</h2><div>${esc(p.pendingWork)}</div></div>` : ''}
      <div class="card"><h2>${ic('tooth', 20)}ماذا عملنا له</h2>${(p.workLog || []).map((x) => `<div class="row" style="align-items:flex-start">
        <div class="t"><b>${typeName(x.type)}</b><small>${[keyToDisplay(x.date), x.teeth, x.notes].filter(Boolean).map(esc).join(' · ')}</small>
          ${x.sessions.map((s) => `<small>${SESSIONS[s.n]}: ${esc(keyToDisplay(s.date))}${s.note ? ' · ' + esc(s.note) : ''}</small>`).join('')}</div>
        <span class="badge ${ST[x.status][1]}">${ST[x.status][0]}</span></div>`).join('') || '<div class="muted">لا يوجد عمل مسجّل.</div>'}</div></div>`);
    root.querySelector('#back').onclick = () => back('patients');
  };
  const u1 = watchPatients(draw);
  const u2 = can('showDebtAmount')
    ? watchFinance(id, (f) => { debt = f?.balance; draw(); }) : () => {};
  draw();
  return () => { u1(); u2(); };
}
