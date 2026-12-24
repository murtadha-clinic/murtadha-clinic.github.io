import { DEMO } from './env.js';
import { closeAll, closeTop } from './ui.js';

// تنقّل بين الشاشات. بالنسخة التجريبية (داخل إطار معزول) يُحفظ المسار بالذاكرة بدل location.hash
let mem = '';
let mine = false, undoing = false;
export const currentPath = () => (DEMO ? mem : location.hash.replace(/^#\/?/, ''));
export function go(path) {
  const p = String(path || '').replace(/^\/+/, '');
  if (DEMO) { mem = p; window.dispatchEvent(new Event('navchange')); }
  else if (location.hash !== '#/' + p) { mine = true; location.hash = '#/' + p; }
}
export function startNav(onChange) {
  window.addEventListener('hashchange', () => {
    if (undoing) { undoing = false; return; }
    const own = mine; mine = false;
    // زر رجوع الموبايل والنافذة مفتوحة: يغلقها ويبقى بنفس الصفحة
    if (!own && closeTop()) { undoing = true; history.forward(); setTimeout(() => (undoing = false), 500); return; }
    closeAll(); onChange();
  });
  window.addEventListener('navchange', () => { closeAll(); onChange(); });
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('[data-go]');
    if (a) { e.preventDefault(); go(a.dataset.go); }
  });
}
