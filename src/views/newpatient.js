import { esc, fmt12 } from '../format.js';
import { go } from '../nav.js';
import { can } from '../session.js';
import { createPatient, addToQueue, parseDisplayDate, watchPatients, searchPatients, likelyDuplicates, createAppointment, keyToDisplay } from '../data.js';
import { avatar, compressImage, confirmDlg, toast, toastErr, guard, knownPicker, time12 } from '../ui.js';
import { ic } from '../icons.js';
import { isDoctor } from '../session.js';
import { go as goTo } from '../nav.js';
import { backBar } from './common.js';
import { apptCalendar } from './calendar.js';

// أسئلة عامة فقط. الأمراض المعدية تُسجَّل عند الطبيب بوضع الخصوصية.
const CONDITIONS = ['سكري', 'ضغط', 'أمراض قلب', 'حساسية دواء', 'ربو', 'حمل', 'سيولة دم'];
// تُحفظ عند الطبيب فقط (لا يراها الاستقبال بعد الحفظ)
const INFECTIOUS = ['التهاب كبد B', 'التهاب كبد C', 'عوز مناعي (HIV)', 'سفلس'];

export function renderNewPatient(root) {
  if (!can('newPatients')) {
    root.innerHTML = backBar('مريض جديد') + `<div class="page"><div class="card"><h2>متوقف</h2><div class="muted">استقبال المرضى الجدد متوقف حالياً من قبل الطبيب.</div></div></div>`;
    return;
  }
  let photoUrl = null;
  let all = [];
  root.innerHTML = backBar('مريض جديد') + `
  <form class="page" id="f">
    <div class="card" style="text-align:center">
      <div id="ph"><span class="addphoto">${ic('camera', 30)}</span></div>
      <label class="btn ghost">${ic('camera', 19)} إضافة صورة<input type="file" accept="image/*" capture="user" id="file" hidden></label>
    </div>
    <div class="card">
      <label class="f">الاسم الكامل<input name="name" required autocomplete="off"></label>
      <div id="dups"></div>
      <label class="f">العنوان / المنطقة<input name="area" list="areas" required></label>
      <datalist id="areas"></datalist>
      <label class="f">أقرب نقطة دالة<input name="landmark" autocomplete="off"></label>
      <div class="f">الجنس
        <div class="seg"><label><input type="radio" name="gender" value="ذكر"><span>ذكر</span></label>
        <label><input type="radio" name="gender" value="أنثى"><span>أنثى</span></label></div></div>
      <div class="grid2">
        <label class="f">تاريخ الميلاد (يوم/شهر/سنة)<input name="birth" dir="ltr" inputmode="numeric" placeholder="25/11/1990"></label>
        <label class="f">أو العمر<input name="age" type="number" min="0" max="120" inputmode="numeric"></label>
      </div>
      <div class="grid2">
        <label class="f">رقم الواتساب<input name="whatsapp" dir="ltr" inputmode="tel"></label>
        <label class="f">رقم الاتصال<input name="phone" dir="ltr" inputmode="tel"></label>
      </div>
      <label class="row"><div class="t">يريد إعطاء رقمه للطبيب فقط<small>اترك الأرقام فارغة، والطبيب يسجّله بنفسه بملف المريض</small></div>
        <span class="switch"><input type="checkbox" name="phonePrivate"><span></span></span></label>
      <div class="f" style="margin-top:14px">أشخاص معروفون لدينا (مراجعون سابقون)
        <div class="muted" style="margin:2px 0 6px">نتواصل معهم إذا حدث شيء، خصوصاً إذا لا يملك المريض رقم هاتف.</div><div id="known"></div></div>
      <label class="f">الشكوى المبدئية (ما يقوله المراجع)<input name="complaint"></label>
    </div>
    <div class="card"><h2>هل يعاني من:</h2>
      <div class="chips">${CONDITIONS.map((c) => `<label class="chip"><input type="checkbox" name="cond" value="${c}"><span>${c}</span></label>`).join('')}</div>
    </div>
    <div class="card"><h2>${ic('shield', 20)}أمراض معدية</h2>
      <div class="muted" style="margin-bottom:10px">اسأله عنها بخصوصية. الجواب يُحفظ عند الطبيب فقط.</div>
      <div class="chips">${INFECTIOUS.map((c) => `<label class="chip"><input type="checkbox" name="inf" value="${c}"><span>${c}</span></label>`).join('')}</div>
    </div>
    <div class="card"><div class="row"><div class="t">إضافته للدور الآن</div>
      <label class="switch"><input type="checkbox" name="queue" checked aria-label="إضافته للدور الآن"><span></span></label></div></div>
    <div class="card" id="apptbox" hidden><h2>${ic('calendar', 20)}حجز موعد</h2>
      <div class="muted" style="margin-bottom:10px">لن يدخل الدور الآن. حدد يوم وساعة مراجعته.</div>
      <div id="acal"></div>
      <div class="f">الساعة<input name="atime" type="hidden" value="10:00"></div>
    </div>
    <div class="error" id="err"></div>
    <button class="btn block" id="go">حفظ</button>
  </form>`;

  const f = root.querySelector('#f');
  const F = (n) => f.querySelector(`[name=${n}]`);
  const known = knownPicker(root.querySelector('#known'));
  time12(F('atime'));
  const apptBox = root.querySelector('#apptbox');
  let cal = null, apptDay = null;
  const syncAppt = () => {
    apptBox.hidden = F('queue').checked || !can('createAppointment');
    if (!apptBox.hidden) cal ||= apptCalendar(root.querySelector('#acal'), { book: true, onChange: (d) => (apptDay = d) });
  };
  F('queue').addEventListener('change', syncAppt); syncAppt();
  root.querySelector('#back').onclick = () => goTo(isDoctor() ? 'patients' : '');

  root.querySelector('#file').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    photoUrl = await compressImage(file);
    root.querySelector('#ph').innerHTML = avatar({ photoUrl }, 84);
  };

  // تنبيه تشابه الأسماء + اقتراح المناطق
  const dups = () => likelyDuplicates(F('name').value, [F('phone').value, F('whatsapp').value]);
  const checkDups = () => {
    const hits = [...dups(), ...searchPatients(F('name').value, all), ...searchPatients(F('phone').value || F('whatsapp').value, all)]
      .filter((p, i, a) => a.findIndex((x) => x.id === p.id) === i).slice(0, 4);
    root.querySelector('#dups').innerHTML = hits.length
      ? `<div class="banner">${ic('alert', 20)}<div>يشبه مسجّلين سابقاً. تأكد قبل إنشاء ملف جديد:${hits.map((p) =>
          `<div><a href="#" data-go="patient/${p.id}">${esc(p.name)}</a> · ملف ${p.fileNo} · ${esc(p.phone || p.whatsapp || '—')}</div>`).join('')}</div>` : '';
  };
  const un = watchPatients((list) => {
    all = list;
    root.querySelector('#areas').innerHTML = [...new Set(list.map((p) => p.area).filter(Boolean))].map((a) => `<option value="${esc(a)}">`).join('');
  });
  ['name', 'phone', 'whatsapp'].forEach((n) => F(n).addEventListener('input', checkDups));

  f.onsubmit = (e) => { e.preventDefault(); guard(root.querySelector('#go'), async () => {
    const err = root.querySelector('#err'); err.textContent = '';
    if (!f.querySelector('input[name=gender]:checked')) {
      F('gender').closest('.f').scrollIntoView({ block: 'center' }); F('gender').focus({ preventScroll: true });
      err.textContent = 'اختر الجنس.';
      return toastErr('اختر الجنس: ذكر أو أنثى');
    }
    let birthDate = null, birthYear = null;
    if (F('birth').value.trim()) {
      birthDate = parseDisplayDate(F('birth').value);
      if (!birthDate) return (err.textContent = 'تاريخ الميلاد غير صحيح. اكتبه هكذا: 25/11/1990');
      birthYear = +birthDate.slice(0, 4);
    } else if (F('age').value) birthYear = new Date().getFullYear() - Number(F('age').value);
    if (!F('phonePrivate').checked && !F('whatsapp').value.trim() && !F('phone').value.trim() && !known.get().length) return (err.textContent = 'أدخل رقم الواتساب أو رقم الاتصال، أو اختر شخصاً معروفاً لدينا.');
    let apptDate = null;
    if (!apptBox.hidden) {
      apptDate = apptDay;
      if (!apptDate) return (err.textContent = 'اختر يوم الموعد من التقويم.');
      if (!F('atime').value) return (err.textContent = 'حدد ساعة الموعد.');
    }
    const same = dups();
    if (same.length && !await confirmDlg(`يشبه مسجّلاً سابقاً: ${same.map((p) => `${p.name} (ملف ${p.fileNo})`).join('، ')}. هل هو مريض جديد فعلاً؟`)) return;
    const conds = [...f.querySelectorAll('input[name=cond]:checked')].map((c) => c.value);
    const inf = [...f.querySelectorAll('input[name=inf]:checked')].map((c) => c.value);
    const p = await createPatient({
      name: F('name').value.trim(), area: F('area').value.trim(), landmark: F('landmark').value.trim(), known: known.get(), gender: (f.querySelector('input[name=gender]:checked')?.value || ''),
      birthDate, birthYear, whatsapp: F('whatsapp').value.trim(), phone: F('phone').value.trim(),
      phonePrivate: F('phonePrivate').checked,
      chiefComplaint: F('complaint').value.trim(), photoUrl,
      intake: { conditions: conds }, chronicAlert: conds.length > 0,
    }, conds.length || inf.length ? { conditions: conds, infectious: inf } : null);
    if (F('queue').checked) await addToQueue(p, 'new');
    if (apptDate) await createAppointment({ patientId: p.id, patientName: p.name, phone: p.whatsapp || p.phone || '', date: apptDate, time: F('atime').value, type: 'confirmed', recurrence: null, note: '' });
    toast(apptDate ? `تم الحفظ — رقم الملف ${p.fileNo}، وموعده ${keyToDisplay(apptDate)} الساعة ${fmt12(F('atime').value)}` : `تم الحفظ — رقم الملف ${p.fileNo}`, 4500);
    goTo(isDoctor() ? 'patient/' + p.id : F('queue').checked ? 'queue' : apptDate ? 'appointments' : '');
  }); };
  return () => { un(); known.un(); cal?.off(); };
}
