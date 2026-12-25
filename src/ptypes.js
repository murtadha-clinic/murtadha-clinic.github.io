// قائمة أنواع الأعمال: قابلة للإضافة والتعديل والحذف من الطبيب، وتُحفظ بإعدادات العيادة
import { doc, updateDoc } from 'firebase/firestore';
import { db } from './firebase.js';
import { state, audit } from './session.js';
import { modal, promptDlg, confirmDlg, toast, guard } from './ui.js';
import { esc, fmtMoney } from './format.js';
import { ic } from './icons.js';

const FILLINGS = [
  ['root-rct', '1RCT'],
  ['lc-endo-screw', 'حشوة ضوئية تحتها اندو مع سكرو'],
  ['lc-endo-post', 'حشوة ضوئية تحتها اندو مع وتد'],
  ['am-endo-screw', 'حشوة معدنية تحتها اندو مع سكرو'],
  ['am-endo-post', 'حشوة معدنية تحتها اندو مع وتد'],
  ['lc', 'حشوة ضوئية عادية'],
  ['am', 'حشوة معدنية عادية'],
].map(([id, name]) => ({ id, name, price: 0, lab: false }));

// الاسم القديم محفوظ بأعمال وقوائم سابقة: يُعرض بالاسم الجديد
export const renamed = (name) => (/^(حشوة جذر )?RCT$/.test(name || '') ? '1RCT' : name);

// التمييز بالاسم حتى يشمل ما يضيفه الطبيب بنفسه: المعدنية أسود، الضوئية أزرق، وRCT لها جلسات
export const fillClass = (name) => (/معدني/.test(name || '') ? 'metal' : /ضوئي/.test(name || '') ? 'light' : '');
export const isRct = (name) => /RCT/i.test(name || '');
export const typeName = (name) => `<span class="${fillClass(name)}">${esc(renamed(name))}</span>`;
// أعمال تُعرض بعد تسديدها نافذة الجلسة القادمة: كل الحشوات والتنظيف
export const needsNext = (name) => isRct(name) || /حشو|تنظيف/.test(name || '');

export const DEFAULT_TYPES = [
  ...FILLINGS,
  { id: 'extract', name: 'قلع', price: 0, lab: false },
  { id: 'clean', name: 'تنظيف وتلميع', price: 0, lab: false },
  { id: 'crown', name: 'تاج', price: 0, lab: true },
  { id: 'bridge', name: 'جسر', price: 0, lab: true },
  { id: 'denture', name: 'طقم أسنان', price: 0, lab: true },
  { id: 'aligner', name: 'ابلاينس', price: 0, lab: true },
  { id: 'ortho', name: 'تقويم', price: 0, lab: false },
  { id: 'whiten', name: 'تبييض', price: 0, lab: false },
  { id: 'consult', name: 'فحص واستشارة', price: 0, lab: false },
];

let local = null, localAt = 0;
export function getTypes() {
  if (local && Date.now() - localAt < 4000) return local;
  const saved = (state.settings?.procedureTypes || []).map((t) => ({ ...t, name: renamed(t.name) }))
    .filter((t, i, a) => a.findIndex((x) => x.name === t.name) === i);
  if (!saved.length) return DEFAULT_TYPES;
  // قائمة محفوظة قبل إضافة أنواع الحشوات: تُضاف لها مرة واحدة
  return state.settings.typesVersion >= 2 ? saved : [...FILLINGS.filter((f) => !saved.some((s) => s.name === f.name)), ...saved];
}

async function save(list) {
  local = list; localAt = Date.now();
  await updateDoc(doc(db, 'settings', 'app'), { procedureTypes: list, typesVersion: 2 });
  await audit('update', 'settings', 'procedureTypes', null, list.length);
}

// نافذة إضافة/تعديل نوع. تُرجع الوعد بعد الحفظ.
export function openTypeEditor(type = null) {
  return new Promise((resolve) => {
    modal(`<h2>${type ? 'تعديل نوع العمل' : 'إضافة نوع عمل'}</h2>
      <label class="f">اسم العمل<input id="tn" value="${esc(type?.name || '')}" autocomplete="off"></label>
      <label class="f">الكلفة المعتادة (اختياري، تظهر تلقائياً عند اختياره)<input id="tp" type="number" min="0" inputmode="numeric" value="${type?.price || ''}"></label>
      <label class="row"><div class="t">عمل مخبري<small>يعرض إنشاء عمل بالمختبر عند إضافته</small></div>
        <span class="switch"><input type="checkbox" id="tl" ${type?.lab ? 'checked' : ''}><span></span></span></label>
      <div class="error" id="err"></div>
      <button class="btn block" id="ok">حفظ</button>`, (el, close) => {
      const ok = el.querySelector('#ok');
      ok.onclick = () => guard(ok, async () => {
        const name = el.querySelector('#tn').value.trim();
        if (!name) return (el.querySelector('#err').textContent = 'اكتب اسم العمل.');
        const list = getTypes();
        if (list.some((t) => t.name === name && t.id !== type?.id)) return (el.querySelector('#err').textContent = 'هذا النوع موجود مسبقاً.');
        const entry = { id: type?.id || 't' + Date.now().toString(36), name, price: Math.round(Number(el.querySelector('#tp').value) || 0), lab: el.querySelector('#tl').checked };
        await save(type ? list.map((t) => (t.id === type.id ? entry : t)) : [...list, entry]);
        toast(type ? 'تم تعديل النوع' : 'أُضيف النوع');
        resolve(entry); close();
      });
    }, () => resolve(null));
  });
}

// إدارة القائمة كاملة
export function openTypesManager(onChange) {
  modal('<div id="tm"></div>', (el) => {
    const draw = () => {
      const list = getTypes();
      el.querySelector('#tm').innerHTML = `<h2>أنواع الأعمال</h2>
        <div class="card" style="padding:4px 16px">${list.map((t) => `<div class="row"><div class="t"><b>${typeName(t.name)}</b>
          <small>${t.price ? fmtMoney(t.price) : 'بدون كلفة معتادة'}${t.lab ? ' · عمل مخبري' : ''}</small></div>
          <button class="iconbtn" data-e="${t.id}" aria-label="تعديل" style="width:38px;height:38px">${ic('pen', 17)}</button>
          <button class="iconbtn" data-d="${t.id}" aria-label="حذف" style="width:38px;height:38px;color:var(--bad)">${ic('x', 17)}</button></div>`).join('') || '<div class="muted">القائمة فارغة.</div>'}</div>
        <button class="btn block" id="addt">${ic('plus', 18)} إضافة نوع عمل</button>
        <p class="muted">حذف نوع من القائمة لا يؤثر على الأعمال المسجّلة سابقاً.</p>`;
      el.querySelector('#addt').onclick = async () => { if (await openTypeEditor()) { draw(); onChange?.(); } };
      el.querySelectorAll('[data-e]').forEach((b) => (b.onclick = async () => {
        if (await openTypeEditor(getTypes().find((t) => t.id === b.dataset.e))) { draw(); onChange?.(); }
      }));
      el.querySelectorAll('[data-d]').forEach((b) => (b.onclick = async () => {
        const t = getTypes().find((x) => x.id === b.dataset.d);
        if (await confirmDlg(`حذف «${t.name}» من القائمة؟`)) { await save(getTypes().filter((x) => x.id !== t.id)); draw(); onChange?.(); }
      }));
    };
    draw();
  });
}

// اسم واحد جديد بسرعة (من الشاشة مباشرة)
export async function quickAddType() {
  const name = await promptDlg('اسم نوع العمل الجديد:', '');
  if (!name || !name.trim()) return null;
  const list = getTypes();
  const exist = list.find((t) => t.name === name.trim());
  if (exist) return exist;
  const entry = { id: 't' + Date.now().toString(36), name: name.trim(), price: 0, lab: false };
  await save([...list, entry]);
  toast('أُضيف النوع للقائمة');
  return entry;
}
