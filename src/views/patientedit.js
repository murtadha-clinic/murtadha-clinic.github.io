import { esc } from '../format.js';
import { ic } from '../icons.js';
import { avatar, compressImage, modal, toast, knownPicker, fieldErr } from '../ui.js';
import { updatePatient, parseBirth, okPhone, BAD_PHONE, keyToDisplay } from '../data.js';

// تعديل معلومات ملف المريض (الطبيب فقط، ومحمي بقواعد Firestore)
export function openPatientEdit(p, privatePhone, onSaved) {
  let photoUrl = p.photoUrl || null;
  const thisYear = new Date().getFullYear();
  modal(`<h2>تعديل ملف المريض</h2><form id="pe">
    <div style="text-align:center;margin-bottom:12px"><div id="ph"></div>
      <label class="btn ghost">${ic('camera', 19)} صورة شخصية<input type="file" accept="image/*" id="file" class="vh"></label>
      <button type="button" class="btn ghost" id="nophoto">إزالة الصورة</button></div>
    <label class="f">الاسم الكامل <i class="req" aria-hidden="true">*</i><input name="name" required value="${esc(p.name)}" autocomplete="off"></label>
    <label class="f">العنوان / المنطقة<input name="area" value="${esc(p.area || '')}"></label>
    <label class="f">أقرب نقطة دالة<input name="landmark" value="${esc(p.landmark || '')}"></label>
    <label class="f">الوظيفة<input name="job" value="${esc(p.job || '')}"></label>
    <div class="f">الجنس<div class="seg">${['ذكر', 'أنثى'].map((g) => `<label><input type="radio" name="gender" value="${g}" ${p.gender === g ? 'checked' : ''}><span>${g}</span></label>`).join('')}</div></div>
    <div class="grid2">
      <label class="f">تاريخ الميلاد (يوم/شهر/سنة)<input name="birth" dir="ltr" inputmode="numeric" placeholder="25/11/1990" value="${p.birthDate ? keyToDisplay(p.birthDate) : ''}"></label>
      <label class="f">أو العمر<input name="age" type="number" min="0" max="120" inputmode="numeric" value="${!p.birthDate && p.birthYear ? thisYear - p.birthYear : ''}"></label></div>
    <div class="grid2">
      <label class="f">رقم الواتساب<input name="whatsapp" dir="ltr" inputmode="tel" value="${esc(p.whatsapp || '')}"></label>
      <label class="f">رقم الاتصال<input name="phone" dir="ltr" inputmode="tel" value="${esc(p.phone || '')}"></label></div>
    <label class="f">${ic('shield', 16)} رقم خاص (يظهر للطبيب فقط)<input name="priv" dir="ltr" inputmode="tel" value="${esc(privatePhone)}"></label>
    <p class="muted">لإخفاء رقم مسجّل عن الاستقبال: انقله إلى «رقم خاص» وامسحه من الخانتين أعلاه.</p>
    <div class="f">أشخاص معروفون لدينا (مراجعون سابقون)<div id="known" style="margin-top:6px"></div></div>
    <label class="f">الشكوى المبدئية<input name="complaint" value="${esc(p.chiefComplaint || '')}"></label>
    <div class="error" id="err"></div><button class="btn block" id="ok">حفظ</button></form>`, (el, close) => {
    const f = el.querySelector('#pe');
    const F = (n) => f.querySelector(`[name=${n}]`).value.trim();
    const err = el.querySelector('#err');
    const known = knownPicker(el.querySelector('#known'), p.known, p.id);
    const show = () => { el.querySelector('#ph').innerHTML = avatar({ name: p.name, photoUrl }, 84); el.querySelector('#nophoto').hidden = !photoUrl; };
    show();
    el.querySelector('#nophoto').onclick = () => { photoUrl = null; show(); };
    el.querySelector('#file').onchange = async (e) => {
      if (!e.target.files[0]) return;
      try { photoUrl = await compressImage(e.target.files[0]); show(); } catch { err.textContent = 'تعذر قراءة الصورة.'; }
    };
    f.onsubmit = async (e) => {
      e.preventDefault(); err.textContent = '';
      if (!F('name')) return fieldErr(f.querySelector('[name=name]'), 'اكتب الاسم.');
      const birthDate = F('birth') ? parseBirth(F('birth')) : null;
      if (F('birth') && !birthDate) return fieldErr(f.querySelector('[name=birth]'), 'تاريخ الميلاد غير صحيح أو بالمستقبل. اكتبه هكذا: 25/11/1990');
      // رقم قديم غير صحيح لا يمنع تعديل باقي الملف
      for (const [n, old] of [['whatsapp', p.whatsapp], ['phone', p.phone], ['priv', privatePhone]]) if (F(n) !== (old || '') && !okPhone(F(n))) return fieldErr(f.querySelector(`[name=${n}]`), BAD_PHONE);
      const btn = el.querySelector('#ok'); btn.disabled = true;
      try {
        await updatePatient(p, {
          name: F('name'), area: F('area'), landmark: F('landmark'), job: F('job'), known: known.get(), gender: f.querySelector('input[name=gender]:checked')?.value || '',
          birthDate, birthYear: birthDate ? +birthDate.slice(0, 4) : F('age') ? thisYear - Number(F('age')) : null,
          whatsapp: F('whatsapp'), phone: F('phone'), chiefComplaint: F('complaint'), photoUrl,
          phonePrivate: !F('whatsapp') && !F('phone') && !!(F('priv') || p.phonePrivate),
        }, F('priv'));
        toast('تم حفظ التعديل'); close(); onSaved(F('priv'));
      } catch (ex) { err.textContent = 'تعذر الحفظ: ' + (ex.message || ex.code); btn.disabled = false; }
    };
  });
}
