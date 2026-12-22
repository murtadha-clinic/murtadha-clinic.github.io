import { esc } from './format.js';
import { searchPatients, watchPatients, addToQueue, isInQueueToday, getFinance } from './data.js';
import { fmtMoney } from './format.js';
import { can, isDoctor } from './session.js';

import { DEMO } from './env.js';
import { ic } from './icons.js';

export function toast(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status');
  t.innerHTML = `<span style="color:#7fe0b8">${ic('check', 18)}</span><span></span>`;
  t.lastChild.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

// نافذة منبثقة. ترجع دالة الإغلاق.
export function modal(html, bind) {
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<div class="sheet">${html}</div>`;
  const close = () => o.remove();
  o.addEventListener('click', (e) => { if (e.target === o) close(); });
  document.body.appendChild(o);
  bind?.(o.firstChild, close);
  return close;
}

export function avatar(p, size = 44) {
  const name = (p?.name || p?.patientName || '؟').trim();
  const s = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px`;
  if (p?.photoUrl) return `<img class="av" style="${s}" src="${p.photoUrl}" alt="">`;
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `<span class="av" style="${s};background:hsl(${h} 38% 90%);color:hsl(${h} 48% 26%)">${esc(name.charAt(0))}</span>`;
}

// صورة شخصية مضغوطة (256px) تُخزَّن داخل مستند المريض لأن التخزين السحابي للملفات صار يتطلب بطاقة دفع
export function compressImage(file, max = 256, quality = 0.7) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', quality));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

// بحث عن مريض: يعرض الاسم والرقم فقط (بدون حسابات)
export function patientPicker(container, onPick, { placeholder = 'ابحث بالاسم أو الهاتف أو رقم الملف' } = {}) {
  container.innerHTML = `<input class="search" placeholder="${esc(placeholder)}" autocomplete="off"><div class="results"></div>`;
  const input = container.querySelector('input');
  const out = container.querySelector('.results');
  const draw = () => {
    const res = searchPatients(input.value);
    out.innerHTML = !input.value.trim() ? '' : res.length
      ? res.map((p) => `<button type="button" class="pick" data-id="${p.id}">${avatar(p, 36)}
          <span class="t">${esc(p.name)}<small>ملف ${p.fileNo} · ${esc(p.phone || p.whatsapp || '—')}${p.area ? ' · ' + esc(p.area) : ''}</small></span></button>`).join('')
      : '<div class="muted" style="padding:8px">لا توجد نتائج</div>';
    out.querySelectorAll('.pick').forEach((b) => (b.onclick = () => onPick(res.find((p) => p.id === b.dataset.id))));
  };
  input.oninput = draw;
  const un = watchPatients(draw);
  setTimeout(() => input.focus(), 50);
  return un;
}

// إضافة مراجع للدور مع معالجة الدين: «استشر الطبيب» ترسل طلب موافقة
export async function handleArrival(patient, kind, done) {
  if (isInQueueToday(patient.id)) { toast('المراجع موجود بالدور مسبقاً'); return done?.(false); }
  if (!patient.owes || isDoctor()) {
    await addToQueue(patient, kind);
    toast('أُضيف للدور'); return done?.(true);
  }
  let amountLine = 'عليه مبلغ';
  if (can('showDebtAmount')) {
    const f = await getFinance(patient.id);
    if (f?.balance) amountLine = 'عليه مبلغ: ' + fmtMoney(f.balance);
  }
  modal(`
    <h2>${esc(patient.name)}</h2>
    <div class="alertbar">${ic('alert', 20)}<span>${esc(amountLine)}</span></div>
    <p class="muted">لا يدخل الدور إلا بموافقة الطبيب.</p>
    <button class="btn block" id="ask">استشر الطبيب</button>
    <button class="btn ghost block" id="no">إلغاء</button>`, (el, close) => {
    el.querySelector('#no').onclick = () => { close(); done?.(false); };
    el.querySelector('#ask').onclick = async () => {
      await addToQueue(patient, kind, { requestApproval: true });
      close(); toast('أُرسل الطلب للطبيب — اطلب من المراجع الانتظار', 4000); done?.(true);
    };
  });
}

// نوافذ تأكيد/إدخال داخل الصفحة (المتصفحات المعزولة تمنع confirm/prompt)
export function confirmDlg(msg) {
  return new Promise((res) => {
    let done = false;
    const fin = (v, close) => { if (!done) { done = true; res(v); close?.(); } };
    modal(`<h2>${esc(msg)}</h2><div class="btnrow"><button class="btn" id="y">نعم</button><button class="btn ghost" id="n">لا</button></div>`, (el, close) => {
      el.querySelector('#y').onclick = () => fin(true, close);
      el.querySelector('#n').onclick = () => fin(false, close);
      el.parentElement.addEventListener('click', (e) => { if (e.target === el.parentElement) fin(false); });
    });
  });
}
export function promptDlg(msg, def = '') {
  return new Promise((res) => {
    let done = false;
    const fin = (v, close) => { if (!done) { done = true; res(v); close?.(); } };
    modal(`<h2>${esc(msg)}</h2><input class="search" id="v" value="${esc(def)}" dir="auto"><div class="btnrow"><button class="btn" id="y">موافق</button><button class="btn ghost" id="n">إلغاء</button></div>`, (el, close) => {
      const inp = el.querySelector('#v'); setTimeout(() => inp.select(), 50);
      el.querySelector('#y').onclick = () => fin(inp.value, close);
      el.querySelector('#n').onclick = () => fin(null, close);
      el.parentElement.addEventListener('click', (e) => { if (e.target === el.parentElement) fin(null); });
    });
  });
}

// فتح رابط خارجي. داخل النسخة التجريبية window.open ممنوع فيُعرض رابط قابل للضغط
export function openLink(url, text = '') {
  if (!DEMO) { window.open(url, '_blank'); return; }
  modal(`<h2>رابط واتساب</h2><div class="card">${esc(text)}</div><a class="btn block" style="display:block;text-align:center;text-decoration:none" href="${esc(url)}" target="_blank" rel="noopener">فتح واتساب</a>`);
}

// شعار العيادة: يُصغَّر (حتى 300px) ويحافظ على الشفافية
export function compressLogo(file, max = 300) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/webp', 0.9));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

// شعار العيادة (أو أيقونة السن إن لم يُرفع شعار)
export function logoMark(size = 40, settings) {
  const url = settings?.clinicLogo;
  return url
    ? `<span class="logo has" style="width:${size}px;height:${size}px"><img src="${url}" alt=""></span>`
    : `<span class="logo" style="width:${size}px;height:${size}px">${ic('tooth', Math.round(size * 0.6))}</span>`;
}
