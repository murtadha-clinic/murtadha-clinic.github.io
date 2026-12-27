import { esc } from './format.js';
import { waNumber, searchPatients, nearPatients, watchPatients, getPatients, addToQueue, isInQueueToday, getFinance } from './data.js';
import { fmtMoney, errText } from './format.js';
import { can, isDoctor } from './session.js';

import { DEMO } from './env.js';
import { ic } from './icons.js';

export function toast(msg, ms = 2600, bad = false) {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', bad ? 'alert' : 'status');
  t.innerHTML = `<span style="color:${bad ? '#ff9d97' : '#7fe0b8'}">${ic(bad ? 'alert' : 'check', 18)}</span><span></span>`;
  t.lastChild.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

export const toastErr = (msg) => toast(msg, 6000, true);

const overlays = () => [...document.querySelectorAll('.overlay')];

// كل زر يحفظ: يُقفل حتى ينتهي (ضغطتان = حفظ واحد)، والفشل يظهر للمستخدم
export async function guard(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true;
  const open = overlays().length;
  // نافذة تأكيد مفتوحة = ننتظر المستخدم لا الإنترنت
  const slow = setTimeout(() => { if (overlays().length <= open) toastErr('الإنترنت ضعيف والحفظ ينتظر الاتصال. لا تُعد الإدخال.'); }, 8000);
  try { return await fn(); }
  catch (e) { toastErr('لم تكتمل العملية. ' + errText(e)); }
  finally { clearTimeout(slow); btn.disabled = false; }
}

// نافذة منبثقة. ترجع دالة الإغلاق. onClose تُستدعى بأي طريقة إغلاق
export function modal(html, bind, onClose) {
  const from = document.activeElement;
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" tabindex="-1"><button type="button" class="iconbtn x" aria-label="إغلاق">${ic('x', 18)}</button>${html}</div>`;
  const sheet = o.firstChild;
  sheet.setAttribute('aria-label', sheet.querySelector('h2')?.textContent || 'نافذة');
  // × وزر رجوع الموبايل: ما كُتب لا يضيع بلا سؤال
  const ask = async () => { if (!typed || await confirmDlg('توجد معلومات لم تُحفظ. تُغلق النافذة وتضيع؟')) close(); };
  const close = () => {
    if (!o.isConnected) return;
    o.remove(); document.removeEventListener('keydown', key); onClose?.();
    if (from?.isConnected) from.focus({ preventScroll: true });
  };
  o._close = close; o._ask = ask;
  // ضغطة خارج النافذة أو Escape لا تُضيّع ما كُتب: عندها الإغلاق من زر × فقط
  let typed = false;
  o.addEventListener('input', (e) => { if (!e.target.closest('[data-pick]')) typed = true; }); // كلمة البحث ليست معلومات
  o._soft = () => { if (!typed) close(); };
  o.addEventListener('click', (e) => { if (e.target === o) o._soft(); });
  // Escape يغلق، وTab يبقى داخل النافذة
  const key = (e) => {
    if (overlays().at(-1) !== o) return;
    if (e.key === 'Escape') return o._soft();
    if (e.key !== 'Tab') return;
    const f = [...o.querySelectorAll('button,a[href],input,select,textarea')].filter((x) => !x.disabled && x.getClientRects().length);
    const at = document.activeElement;
    if (at === (e.shiftKey ? f[0] : f.at(-1)) || !o.contains(at) || (e.shiftKey && at === sheet)) { e.preventDefault(); (e.shiftKey ? f.at(-1) : f[0]).focus(); }
  };
  document.addEventListener('keydown', key);
  sheet.querySelector('.x').onclick = ask;
  document.body.appendChild(o);
  sheet.focus({ preventScroll: true });
  bind?.(sheet, close);
  return close;
}
export const closeTop = () => { const o = overlays().at(-1); o?._ask(); return !!o; };
export const closeAll = () => overlays().reverse().forEach((o) => o._close());

// خطأ بجانب الحقل نفسه مع نقل التركيز إليه. يختفي عند التصحيح
export function fieldErr(inp, msg) {
  const box = inp.closest('.f') || inp.parentElement;
  let e = box.querySelector('.ferr');
  if (!e) { e = document.createElement('small'); e.className = 'ferr'; e.setAttribute('role', 'alert'); box.append(e); }
  e.textContent = msg; inp.setAttribute('aria-invalid', 'true');
  box.addEventListener('input', () => { e.remove(); inp.removeAttribute('aria-invalid'); }, { once: true });
  inp.scrollIntoView({ block: 'center' }); inp.focus({ preventScroll: true });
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
    img.onerror = () => reject(new Error('تعذر قراءة الصورة'));
    img.src = URL.createObjectURL(file);
  });
}

// بحث عن مريض: يعرض الاسم والرقم فقط (بدون حسابات)
export function patientPicker(container, onPick, { placeholder = 'ابحث بالاسم أو الهاتف أو رقم الملف', focus = true, acts } = {}) {
  container.innerHTML = `<input class="search" data-pick placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" autocomplete="off"><div class="results"></div>`;
  const input = container.querySelector('input');
  const out = container.querySelector('.results');
  const draw = () => {
    const res = searchPatients(input.value), near = nearPatients(input.value);
    const row = (p) => (acts ? `<div class="pickrow">${pick(p)}${acts(p)}</div>` : pick(p));
    const pick = (p) => `<button type="button" class="pick" data-id="${p.id}">${avatar(p, 36)}
          <span class="t"><span class="${p.owes ? 'owes' : ''}">${esc(p.name)}</span><small>ملف ${p.fileNo} · ${esc(p.phone || p.whatsapp || '—')}${p.area ? ' · ' + esc(p.area) : ''}${p.owes ? ' · عليه دين' : ''}</small></span></button>`;
    out.innerHTML = !input.value.trim() ? '' : (res.map(row).join('') || '<div class="muted" style="padding:8px">لا توجد نتائج مطابقة</div>')
      + (near.length ? `<div class="near">هل تقصد؟ (أسماء أو أرقام قريبة)</div>${near.map(row).join('')}` : '');
    out.querySelectorAll('.pick').forEach((b) => (b.onclick = () => guard(b, () => onPick([...res, ...near].find((p) => p.id === b.dataset.id)))));
  };
  input.oninput = draw;
  const un = watchPatients(draw);
  if (focus) setTimeout(() => input.focus(), 50);
  return un;
}

// «أشخاص معروفون لدينا»: اختيار مراجعين مسجّلين نتواصل معهم بدل المريض. تُحفظ أرقام ملفاتهم فقط فيبقى الهاتف محدّثاً
export function knownPicker(box, ids = [], selfId = null) {
  let sel = [...ids];
  box.innerHTML = '<div class="chips"></div><div></div>';
  const [chips, pk] = box.children;
  const draw = () => {
    chips.innerHTML = sel.map((id) => `<button type="button" class="chip-add" data-id="${esc(id)}" aria-label="إزالة">${esc(getPatients().find((p) => p.id === id)?.name || 'ملف ' + id)} ${ic('x', 15)}</button>`).join('');
    chips.style.marginBottom = sel.length ? '8px' : '0';
    chips.querySelectorAll('button').forEach((b) => (b.onclick = () => { sel = sel.filter((x) => x !== b.dataset.id); draw(); }));
  };
  const un = patientPicker(pk, (p) => {
    if (p.id !== selfId && !sel.includes(p.id)) sel.push(p.id);
    pk.querySelector('input').value = ''; pk.querySelector('.results').innerHTML = '';
    draw();
  }, { placeholder: 'ابحث عن مراجع سابق وأضفه', focus: false });
  pk.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) e.preventDefault(); }); // لا يحفظ الاستمارة
  draw();
  return { get: () => sel, un };
}

// حقل وقت 12 ساعة: حقل type="time" يتبع لغة الجهاز وقد يظهر 24. القيمة تبقى بالحقل المخفي "HH:MM"
// shortcut: الدقائق بخطوة 5، تُصغَّر إذا احتاجت العيادة أدق
export function time12(inp) {
  const [h, m] = inp.value.split(':').map(Number);
  const opts = (list, cur) => list.map(([v, t]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${t}</option>`).join('');
  const w = document.createElement('div');
  w.className = 'time12'; w.dir = 'ltr';
  w.innerHTML = `<select aria-label="الساعة">${opts(Array.from({ length: 12 }, (_, i) => [i + 1, i + 1]), h % 12 || 12)}</select>
    <select aria-label="الدقيقة">${opts(Array.from({ length: 12 }, (_, i) => [i * 5, String(i * 5).padStart(2, '0')]), m)}</select>
    <select aria-label="صباحاً أو مساءً">${opts([[0, 'ص'], [12, 'م']], h < 12 ? 0 : 12)}</select>`;
  w.onchange = () => {
    const [a, b, c] = [...w.children].map((s) => Number(s.value));
    inp.value = `${String((a % 12) + c).padStart(2, '0')}:${String(b).padStart(2, '0')}`;
  };
  inp.after(w);
}

// إضافة مراجع للدور مع معالجة الدين: «استشر الطبيب» ترسل طلب موافقة
export async function handleArrival(patient, kind, done) {
  if (isInQueueToday(patient.id)) { toast('المراجع موجود بالدور مسبقاً'); return done?.(true); }
  if (!patient.owes || isDoctor()) {
    await addToQueue(patient, kind);
    toast('أُضيف للدور'); return done?.(true); // الوعد يرجع للزر حتى يظهر أي فشل
  }
  let amountLine = 'عليه مبلغ';
  if (can('showDebtAmount')) {
    const f = await getFinance(patient.id);
    if (f?.balance > 0) amountLine = 'عليه مبلغ: ' + fmtMoney(f.balance);
  }
  modal(`
    <h2>${esc(patient.name)}</h2>
    <div class="alertbar">${ic('alert', 20)}<span>${esc(amountLine)}</span></div>
    <p class="muted">لا يدخل الدور إلا بموافقة الطبيب.</p>
    <button class="btn block" id="ask">استشر الطبيب</button>
    <button class="btn ghost block" id="no">إلغاء</button>`, (el, close) => {
    el.querySelector('#no').onclick = () => { close(); done?.(false); };
    el.querySelector('#ask').onclick = (e) => guard(e.currentTarget, async () => {
      await addToQueue(patient, kind, { requestApproval: true });
      close(); toast('أُرسل الطلب للطبيب — اطلب من المراجع الانتظار', 4000); await done?.(true);
    });
  });
}

// نوافذ تأكيد/إدخال داخل الصفحة (المتصفحات المعزولة تمنع confirm/prompt)
export function confirmDlg(msg) {
  return new Promise((res) => {
    modal(`<h2>${esc(msg)}</h2><div class="btnrow"><button class="btn" id="y">نعم</button><button class="btn ghost" id="n">لا</button></div>`, (el, close) => {
      el.querySelector('#y').onclick = () => { res(true); close(); };
      el.querySelector('#n').onclick = close;
    }, () => res(false));
  });
}
// parse (اختياري): ترجع القيمة المفهومة، أو null فيظهر badMsg وتبقى النافذة مفتوحة
export function promptDlg(msg, def = '', parse = (v) => v, badMsg = '') {
  return new Promise((res) => {
    modal(`<h2>${esc(msg)}</h2><input class="search" id="v" value="${esc(def)}" dir="auto" aria-label="${esc(msg)}"><div class="error" id="err" role="alert"></div><div class="btnrow"><button class="btn" id="y">موافق</button><button class="btn ghost" id="n">إلغاء</button></div>`, (el, close) => {
      const inp = el.querySelector('#v'); setTimeout(() => inp.select(), 50);
      el.querySelector('#y').onclick = () => {
        const v = parse(inp.value);
        if (v === null) return (el.querySelector('#err').textContent = badMsg);
        res(v); close();
      };
      el.querySelector('#n').onclick = close;
    }, () => res(null));
  });
}

// رابط محادثة بواتساب الأعمال حصراً: الأندرويد والآيفون لهما رابط لا يفتح الواتساب الشخصي، والحاسبة تفتح واتساب ويب
// shortcut: رابط الآيفون غير موثّق من واتساب، يُستبدل إذا توقف
export function chatUrl(raw, text, ua = navigator.userAgent, touch = navigator.maxTouchPoints) {
  const q = `send?phone=${waNumber(raw)}${text ? '&text=' + encodeURIComponent(text) : ''}`;
  if (/Android/.test(ua)) return `intent://${q}#Intent;scheme=whatsapp;package=com.whatsapp.w4b;end`;
  if (/iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return `whatsapp-smb://${q}`;
  return `https://web.whatsapp.com/${q}`;
}

// المنفذ الوحيد لواتساب بالتطبيق، وللطبيب ومن سمح له. يرجع true إذا فُتحت المحادثة
let webOk = false;
export async function openChat(raw, text = '') {
  if (!can('whatsapp')) return false;
  const url = chatUrl(raw, text);
  if (!DEMO) {
    if (!url.startsWith('https:')) { location.href = url; return true; }
    // الحاسبة لا تعرف أي رقم مربوط، فيُسأل المستخدم مرة عند كل فتح للتطبيق
    if (!webOk && !await confirmDlg('هل واتساب ويب على هذه الحاسبة مربوط بخط العيادة؟')) return false;
    webOk = true;
    window.open(url, '_blank'); return true;
  }
  return new Promise((res) => modal(`<h2>رابط واتساب</h2><div class="card">${esc(text)}</div><a class="btn block" style="display:block;text-align:center;text-decoration:none" href="${esc(url)}" target="_blank" rel="noopener">فتح واتساب</a>`, null, () => res(true)));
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
    img.onerror = () => reject(new Error('تعذر قراءة الصورة'));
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
