import { backBar } from './common.js';
const TITLES = {
  'new-patient': 'مريض جديد', appointments: 'المواعيد', inquiry: 'الاستعلام', queue: 'الدور',
  messages: 'الرسائل', patients: 'المرضى', lab: 'المختبر', accounts: 'الحسابات', reports: 'التقارير',
};

export function renderPlaceholder(root, id) {
  root.innerHTML = `
    ${backBar(TITLES[id] || id)}
    <div class="page"><div class="card"><h2>قيد التطوير</h2><div class="muted">هذه الشاشة تُبنى في مرحلة قادمة.</div></div></div>`;
  root.querySelector('#back').onclick = () => (go(''));
}
