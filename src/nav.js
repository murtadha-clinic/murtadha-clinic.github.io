import { DEMO } from './env.js';
import { closeAll, closeTop, confirmDlg } from './ui.js';

// تنقّل بين الشاشات. بالنسخة التجريبية (داخل إطار معزول) يُحفظ المسار بالذاكرة بدل location.hash
let mem = '';
let mine = false, undoing = false;
let trail = []; // الشاشات قبل الحالية: [المسار، موضع التمرير]
let nextY = 0;
export const currentPath = () => (DEMO ? mem : location.hash.replace(/^#\/?/, ''));

/* ---------- معلومات لم تُحفظ ---------- */
const clean = () => false;
let dirty = clean;
// الشاشة تسجّل دالة ترجع true إذا بها معلومات لم تُحفظ. تُلغى وحدها عند الانتقال
export const watchLeave = (fn = clean) => { dirty = fn; };
let asking = false;
const leave = async (then) => {
  if (dirty()) {
    if (asking) return;
    asking = true;
    const ok = await confirmDlg('توجد معلومات لم تُحفظ. تترك الصفحة وتضيع؟');
    asking = false;
    if (!ok) return;
    dirty = clean;
  }
  then();
};

// replace: الشاشة الحالية انتهت (استمارة حُفظت) فلا يرجع إليها زر الرجوع
export function go(path, { replace = false } = {}) {
  const p = String(path || '').replace(/^\/+/, '');
  if (p === currentPath()) return;
  leave(() => {
    if (!replace) trail.push([currentPath(), window.scrollY]);
    nextY = 0;
    if (DEMO) { mem = p; window.dispatchEvent(new Event('navchange')); return; }
    mine = true;
    if (replace) location.replace('#/' + p); else location.hash = '#/' + p;
  });
}
// تبويب داخل الشاشة نفسها: يُحفظ بمسارها بلا إعادة رسم، فيرجع إليه زر الرجوع
export const setPath = (p) => { if (DEMO) mem = p; else history.replaceState(null, '', '#/' + p); window.dispatchEvent(new Event('pathset')); };
// رجوع إلى الشاشة التي جاء منها وبنفس موضعها. fallback: فُتح التطبيق على هذه الشاشة مباشرة
export function back(fallback = '') {
  if (!trail.length) return go(fallback);
  leave(() => {
    const [path, y] = trail.pop();
    nextY = y;
    if (DEMO) { mem = path; window.dispatchEvent(new Event('navchange')); return; }
    mine = true; history.back();
  });
}

// القوائم تُحمَّل بعد فتح الشاشة، فنعيد المحاولة حتى يصل طولها للموضع السابق أو يلمس المستخدم الشاشة
function scrollBack(y) {
  let n = y ? 20 : 0;
  const stop = () => { n = 0; };
  ['wheel', 'touchstart', 'keydown'].forEach((e) => window.addEventListener(e, stop, { once: true, passive: true }));
  const step = () => { window.scrollTo(0, y); if (n-- > 0 && Math.abs(window.scrollY - y) > 2) setTimeout(step, 50); };
  step();
}

export function startNav(onChange) {
  history.scrollRestoration = 'manual';
  const show = () => { dirty = clean; closeAll(); onChange(); scrollBack(nextY); };
  window.addEventListener('hashchange', () => {
    if (undoing) { undoing = false; return; }
    const own = mine; mine = false;
    if (!own) { // زر رجوع الموبايل
      const stay = () => { undoing = true; history.forward(); setTimeout(() => (undoing = false), 500); };
      if (closeTop()) return stay(); // نافذة مفتوحة: يغلقها ويبقى بنفس الصفحة
      if (dirty()) { stay(); leave(() => { nextY = trail.pop()?.[1] ?? 0; mine = true; history.back(); }); return; }
      if (trail.at(-1)?.[0] === currentPath()) nextY = trail.pop()[1];
      else { trail = []; nextY = 0; }
    }
    show();
  });
  window.addEventListener('navchange', show);
  window.addEventListener('beforeunload', (e) => { if (dirty()) e.preventDefault(); });
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('[data-go]');
    if (a) { e.preventDefault(); go(a.dataset.go); }
  });
}
