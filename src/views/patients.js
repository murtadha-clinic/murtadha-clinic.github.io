import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase.js';
import { can, isDoctor } from '../session.js';
import { go } from '../nav.js';
import { esc, fmtMoney } from '../format.js';
import { avatar, patientPicker } from '../ui.js';
import { getPatients, watchPatients, keyToDisplay } from '../data.js';
import { typeName } from '../ptypes.js';
import { ic } from '../icons.js';
import { backBar, knownRows } from './common.js';
import { ST, SESSIONS } from './work.js';

// بحث المرضى (الطبيب والاستقبال)
export function renderPatients(root) {
  const add = can('newPatients');
  root.innerHTML = backBar('المرضى', add ? `<button class="btn" id="addp">${ic('plus', 18)} مريض جديد</button>` : '') + `<div class="page"><div class="card"><div id="pk"></div></div></div>`;
  root.querySelector('#back').onclick = () => go('');
  if (add) root.querySelector('#addp').onclick = () => go('new-patient');
  return patientPicker(root.querySelector('#pk'), (p) => (go('patient/' + p.id)));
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
        <div class="t" style="flex:1"><h2 style="margin:0">${esc(p.name)}</h2>
          <div class="muted">${['ملف ' + p.fileNo, p.gender, age, p.area, p.landmark && 'قرب ' + p.landmark].filter(Boolean).map(esc).join(' · ')}</div>
          <div class="muted">${nums.length ? nums.map((n) => `<bdi dir="ltr">${esc(n)}</bdi>`).join(' · ') : p.phonePrivate ? 'الرقم عند الطبيب' : 'بلا رقم هاتف'}</div></div></div>
      ${p.owes ? `<div class="alertbar">${ic('wallet', 20)}<span>عليه دين${debt ? ': ' + fmtMoney(debt) : ''}</span></div>` : '<div class="card muted">لا يوجد عليه دين.</div>'}
      ${knownRows(p) ? `<div class="card"><h2>${ic('users', 20)}أشخاص معروفون لدينا</h2>${knownRows(p)}</div>` : ''}
      ${p.pendingWork ? `<div class="card"><h2>ما لم يُنجز</h2><div>${esc(p.pendingWork)}</div></div>` : ''}
      <div class="card"><h2>${ic('tooth', 20)}ماذا عملنا له</h2>${(p.workLog || []).map((x) => `<div class="row" style="align-items:flex-start">
        <div class="t"><b>${typeName(x.type)}</b><small>${[keyToDisplay(x.date), x.teeth, x.notes].filter(Boolean).map(esc).join(' · ')}</small>
          ${x.sessions.map((s) => `<small>${SESSIONS[s.n]}: ${esc(keyToDisplay(s.date))}${s.note ? ' · ' + esc(s.note) : ''}</small>`).join('')}</div>
        <span class="badge ${ST[x.status][1]}">${ST[x.status][0]}</span></div>`).join('') || '<div class="muted">لا يوجد عمل مسجّل.</div>'}</div></div>`);
    root.querySelector('#back').onclick = () => go('patients');
  };
  const u1 = watchPatients(draw);
  const u2 = can('showDebtAmount')
    ? onSnapshot(doc(db, 'patients', id, 'finance', 'balance'), (s) => { debt = s.data()?.balance || 0; draw(); }, () => {}) : () => {};
  draw();
  return () => { u1(); u2(); };
}
