import { esc } from './format.js';
import { ic } from './icons.js';
import { state, isDoctor, can, logout } from './session.js';
import { go, currentPath } from './nav.js';
import { avatar, modal, logoMark } from './ui.js';

// عناصر التنقّل: شريط جانبي على الحاسبة، وشريط سفلي على الموبايل
const ITEMS = {
  home: { label: 'الرئيسية', icon: 'home', path: '', match: [''] },
  queue: { label: 'الدور', icon: 'queue', path: 'queue', match: ['queue'] },
  patients: { label: 'سجل المراجعين', icon: 'users', path: 'patients', match: ['patients', 'patient', 'work', 'medical'] },
  appointments: { label: 'المواعيد', icon: 'calendar', path: 'appointments', match: ['appointments'] },
  inquiry: { label: 'الاستعلام', icon: 'search', path: 'inquiry', match: ['inquiry'], perm: 'inquiry' },
  messages: { get label() { return isDoctor() ? 'الرسائل' : 'تذكير المواعيد'; }, get icon() { return isDoctor() ? 'message' : 'phone'; }, path: 'messages', match: ['messages'] },
  lab: { label: 'المختبر', icon: 'flask', path: 'lab', match: ['lab'] },
  accounts: { label: 'الحسابات', icon: 'wallet', path: 'accounts', match: ['accounts'] },
  reports: { label: 'التقارير', icon: 'chart', path: 'reports', match: ['reports'] },
  control: { label: 'لوحة التحكم', icon: 'sliders', path: 'control', match: ['control'] },
  newPatient: { label: 'مريض جديد', icon: 'userPlus', path: 'new-patient', match: ['new-patient'], perm: 'newPatients' },
};

const layout = () => {
  const doctor = isDoctor();
  const ok = (k) => !ITEMS[k].perm || can(ITEMS[k].perm);
  const pick = (ks) => ks.filter(ok);
  return doctor
    ? { rail: pick(['home', 'queue', 'appointments', 'patients', 'inquiry', 'messages', 'lab', 'accounts', 'reports', 'control']),
        tabs: ['home', 'queue', 'patients', 'appointments'], more: pick(['inquiry', 'messages', 'lab', 'accounts', 'reports', 'control']), cta: null }
    : { rail: pick(['home', 'queue', 'appointments', 'patients', 'inquiry', 'messages']),
        tabs: ['home', 'queue', ...(ok('newPatient') ? ['newPatient'] : []), 'appointments'], more: pick(['patients', 'inquiry', 'messages']), cta: ok('newPatient') ? 'newPatient' : null };
};

const activeKey = () => {
  const seg = currentPath().split('/')[0];
  if (seg === 'new-patient' && isDoctor()) return 'patients';
  return Object.keys(ITEMS).find((k) => ITEMS[k].match.includes(seg)) || null;
};

function openMore(keys) {
  const rowCss = 'width:100%;background:none;border:0;border-bottom:1px solid var(--line);cursor:pointer;text-align:start;font-size:16px;color:inherit';
  modal(`<h2>المزيد</h2><div class="card" style="padding:4px 16px">${keys.map((k) =>
    `<button class="row" data-k="${k}" style="${rowCss}">
      <span style="display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:var(--brand-50);color:var(--brand)">${ic(ITEMS[k].icon, 20)}</span>
      <span class="t">${ITEMS[k].label}</span>${ic('chevL', 18)}</button>`).join('')}
    <button class="row" id="lo" style="${rowCss};border-bottom:0;color:var(--bad)">
      <span style="display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:var(--bad-bg);color:var(--bad)">${ic('logout', 20)}</span>
      <span class="t">تسجيل الخروج</span></button></div>`, (el, close) => {
    el.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { close(); go(ITEMS[b.dataset.k].path); }));
    el.querySelector('#lo').onclick = () => { close(); logout(); };
  });
}

// يبني الهيكل مرة واحدة ويحدّث العناصر والتفعيل عند كل تغيير. يرجع عنصر المحتوى.
export function mountShell(root) {
  let shell = root.querySelector('#shell');
  if (!shell) {
    root.innerHTML = `<div class="shell" id="shell"><aside class="rail"></aside><main id="view"></main><nav class="tabbar"></nav></div>`;
    shell = root.querySelector('#shell');
  }
  const L = layout();
  const active = activeKey();
  const clinic = state.settings?.clinicName || 'العيادة';

  const rail = shell.querySelector('.rail');
  rail.innerHTML = `
    <div class="brand">${logoMark(40, state.settings)}<div><b>${esc(clinic)}</b><small>${isDoctor() ? 'حساب الطبيب' : 'حساب الاستقبال'}</small></div></div>
    <nav class="nav">
      ${L.cta ? `<button class="cta" data-p="${ITEMS[L.cta].path}">${ic('userPlus', 19)}<span>مريض جديد</span></button>` : ''}
      ${L.rail.map((k) => `<button class="${active === k ? 'on' : ''}" data-p="${ITEMS[k].path}">${ic(ITEMS[k].icon, 20)}<span>${ITEMS[k].label}</span></button>`).join('')}
    </nav>
    <div class="me">${avatar({ name: state.profile?.name }, 38)}
      <div class="t"><b>${esc(state.profile?.name || '')}</b><small>${isDoctor() ? 'الطبيب' : 'الاستقبال'}</small></div>
      <button class="iconbtn" id="logout" title="خروج" aria-label="خروج" style="width:38px;height:38px;border-radius:12px">${ic('logout', 18)}</button></div>`;
  rail.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => go(b.dataset.p)));
  rail.querySelector('#logout').onclick = logout;

  const moreActive = L.more.some((k) => k === active);
  shell.querySelector('.tabbar').innerHTML = L.tabs.map((k) => {
    const it = ITEMS[k];
    return k === 'newPatient'
      ? `<button class="tab add" data-p="${it.path}" aria-label="${it.label}"><span class="badgeplus">${ic('plus', 24)}</span><span>${it.label}</span></button>`
      : `<button class="tab ${active === k ? 'on' : ''}" data-p="${it.path}">${ic(it.icon, 22)}<span>${it.label}</span></button>`;
  }).join('') + `<button class="tab ${moreActive ? 'on' : ''}" id="more">${ic('more', 22)}<span>المزيد</span></button>`;
  shell.querySelectorAll('.tabbar [data-p]').forEach((b) => (b.onclick = () => go(b.dataset.p)));
  shell.querySelector('#more').onclick = () => openMore(L.more);
  return shell.querySelector('#view');
}
