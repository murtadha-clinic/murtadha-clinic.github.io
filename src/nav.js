import { DEMO } from './env.js';

// تنقّل بين الشاشات. بالنسخة التجريبية (داخل إطار معزول) يُحفظ المسار بالذاكرة بدل location.hash
let mem = '';
export const currentPath = () => (DEMO ? mem : location.hash.replace(/^#\/?/, ''));
export function go(path) {
  const p = String(path || '').replace(/^\/+/, '');
  if (DEMO) { mem = p; window.dispatchEvent(new Event('navchange')); }
  else location.hash = '#/' + p;
}
export function startNav(onChange) {
  window.addEventListener('hashchange', onChange);
  window.addEventListener('navchange', onChange);
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('[data-go]');
    if (a) { e.preventDefault(); go(a.dataset.go); }
  });
}
