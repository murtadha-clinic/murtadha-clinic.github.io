import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { ic } from '../icons.js';
import { esc } from '../format.js';
import { go, back, watchLeave } from '../nav.js';
import { db } from '../firebase.js';
import { isDoctor, audit } from '../session.js';
import { getPatients, watchPatients } from '../data.js';
import { toast, guard } from '../ui.js';
import { backBar } from './common.js';

export const CHRONIC = ['سكري', 'ضغط', 'أمراض قلب', 'حساسية دواء', 'ربو', 'حمل', 'سيولة دم', 'أمراض كلى', 'أمراض غدة'];
export const INFECTIOUS = ['التهاب كبد B', 'التهاب كبد C', 'عوز مناعي (HIV)', 'سفلس', 'سل'];

export const PROTOCOL = [
  'استشارة طبيب الباطنية قبل البدء.',
  'ارتداء وسائل الوقاية الكاملة (قفازات مزدوجة، كمامة، نظارة، واقي وجه).',
  'تعقيم الأدوات وتعقيم الكرسي والأسطح بعد الجلسة، واستخدام المواد أحادية الاستعمال قدر الإمكان.',
];

export const medRef = (pid) => doc(db, 'patients', pid, 'private', 'medical');
export async function getMedical(pid) {
  try { const s = await getDoc(medRef(pid)); return s.exists() ? s.data() : { conditions: [], infectious: [], notes: '' }; }
  catch { return null; }
}

// التاريخ الطبي: وضع خصوصية (مموّه حتى الضغط)
export function renderMedical(root, id) {
  if (!isDoctor()) { go(''); return; }
  let dead = false;
  const draw = async () => {
    const m = await getMedical(id);
    if (dead) return;
    const p = getPatients().find((x) => x.id === id);
    const title = backBar('التاريخ الطبي' + (p ? ' — ' + p.name : ''));
    if (!m) { // استمارة فارغة هنا تعني «لا أمراض»، وحفظها يمسح الموجود
      root.innerHTML = title + `<div class="page"><div class="alertbar">${ic('alert', 20)}<span>تعذر تحميل التاريخ الطبي. تأكد من الإنترنت.</span></div><button class="btn block" id="again">إعادة المحاولة</button></div>`;
      root.querySelector('#back').onclick = () => back('patient/' + id);
      root.querySelector('#again').onclick = (e) => guard(e.currentTarget, draw);
      return;
    }
    root.innerHTML = title + `<div class="page">
      <div class="card" style="display:flex;align-items:center;gap:12px"><div class="t" style="flex:1">وضع الخصوصية<br><small class="muted">المعلومات مموّهة حتى تتأكد أن المراجع لا يرى الشاشة</small></div>
        <button class="btn" id="reveal">إظهار</button></div>
      <div id="content" class="blur" inert>
        ${m.infectious?.length ? `<div class="alertbar">${ic('alert', 20)}<div>تنبيه: يلزم اتخاذ إجراءات خاصة<ul>${PROTOCOL.map((x) => `<li>${x}</li>`).join('')}</ul></div></div>` : ''}
        <form id="f"><div class="card"><h2>أمراض مزمنة / حساسية</h2><div class="chips">${CHRONIC.map((c) =>
          `<label class="chip"><input type="checkbox" name="c" value="${c}" ${m.conditions?.includes(c) ? 'checked' : ''}><span>${c}</span></label>`).join('')}</div></div>
        <div class="card"><h2>أمراض معدية</h2><div class="chips">${INFECTIOUS.map((c) =>
          `<label class="chip"><input type="checkbox" name="i" value="${c}" ${m.infectious?.includes(c) ? 'checked' : ''}><span>${c}</span></label>`).join('')}</div></div>
        <div class="card"><label class="f">ملاحظات<input name="notes" value="${esc(m.notes || '')}"></label></div>
        <button class="btn block">حفظ</button></form></div></div>`;
    root.querySelector('#back').onclick = () => back('patient/' + id);
    let timer, typed = false;
    const content = root.querySelector('#content');
    const btn = root.querySelector('#reveal');
    const hide = () => { content.classList.add('blur'); content.inert = true; // مخفي أيضاً عن الكيبورد وقارئ الشاشة
      btn.textContent = 'إظهار'; };
    btn.onclick = () => {
      if (content.classList.contains('blur')) { content.classList.remove('blur'); content.inert = false; btn.textContent = 'إخفاء'; timer = setTimeout(hide, 30000); }
      else { clearTimeout(timer); hide(); }
    };
    const f = root.querySelector('#f');
    f.addEventListener('input', () => (typed = true));
    watchLeave(() => typed);
    f.onsubmit = (e) => { e.preventDefault(); guard(f.querySelector('.btn'), async () => {
      const conditions = [...f.querySelectorAll('input[name=c]:checked')].map((x) => x.value);
      const infectious = [...f.querySelectorAll('input[name=i]:checked')].map((x) => x.value);
      await setDoc(medRef(id), { conditions, infectious, notes: f.notes.value, updatedAt: serverTimestamp() });
      await updateDoc(doc(db, 'patients', id), { chronicAlert: conditions.length > 0, 'intake.conditions': conditions });
      await audit('update', 'medical', id);
      toast('تم الحفظ'); await draw();
    }); };
  };
  const un = watchPatients(() => {});
  draw();
  return () => { dead = true; un(); };
}
