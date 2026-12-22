import { isDoctor } from '../session.js';
import { go } from '../nav.js';
import { patientPicker } from '../ui.js';
import { ic } from '../icons.js';
import { backBar } from './common.js';

// قائمة المرضى (الطبيب)
export function renderPatients(root) {
  if (!isDoctor()) { go(''); return; }
  root.innerHTML = backBar('المرضى', `<button class="btn" id="addp">${ic('plus', 18)} مريض جديد</button>`) + `<div class="page"><div class="card"><div id="pk"></div></div></div>`;
  root.querySelector('#back').onclick = () => go('');
  root.querySelector('#addp').onclick = () => go('new-patient');
  return patientPicker(root.querySelector('#pk'), (p) => (go('patient/' + p.id)));
}

