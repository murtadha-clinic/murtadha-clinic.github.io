import { esc, latin, fmtTime, fmtMoney } from '../format.js';
import { getPatients } from '../data.js';
import { ic } from '../icons.js';
import { state, isDoctor } from '../session.js';

export const telHref = (raw) => 'tel:' + latin(raw).replace(/[^\d+]/g, '');
export const callBtn = (num) => `<a class="btn" href="${telHref(num)}">${ic('phone', 17)} اتصال</a>`;

// أزرار التواصل حسب الحساب: الاستقبال اتصال فقط، والطبيب اتصال وواتساب. الرقم الخاص يُجلب عند الضغط (main.js)
export function contactBtns(p) {
  const num = p.phone || p.whatsapp;
  if (!num && !(isDoctor() && p.phonePrivate)) return '';
  return `<div class="acts">${num ? callBtn(num) : `<button type="button" class="btn" data-call="${p.id}">${ic('phone', 17)} اتصال</button>`}
    ${isDoctor() ? `<button type="button" class="btn green" data-chat="${p.id}">${ic('message', 17)} واتساب</button>` : ''}</div>`;
}

export const clinicLine = () => (state.settings?.clinicPhone ? `<div class="muted">الاتصال من خط العيادة <bdi dir="ltr">${esc(state.settings.clinicPhone)}</bdi></div>` : '');

export const backBar = (title, extra = '') =>
  `<div class="topbar"><button class="iconbtn" id="back" aria-label="رجوع">${ic('arrowRight', 20)}</button><h1>${esc(title)}</h1>${extra}</div>`;

// fin: undefined = لم يُحمَّل بعد، null = تعذر التحميل. السالب رصيد للمريض لا دين
export const balanceText = (fin) => (fin === undefined ? '…' : !fin ? 'تعذر التحميل' : fin.balance < 0 ? 'رصيد للمريض ' + fmtMoney(-fin.balance) : fmtMoney(fin.balance));

export const fmtArrival = (q) => (q.arrivedAt ? fmtTime(q.arrivedAt) : '');

// المعروفون لدينا مع أرقامهم الحالية
export const knownRows = (p) => (p?.known || []).map((id) => getPatients().find((x) => x.id === id)).filter(Boolean)
  .map((k) => {
    const nums = [...new Set([k.phone, k.whatsapp].filter(Boolean))];
    return `<div class="row"><div class="t">${esc(k.name)}<small>ملف ${k.fileNo} · ${nums.length ? nums.map((n) => `<bdi dir="ltr">${esc(n)}</bdi>`).join(' · ') : k.phonePrivate ? 'الرقم عند الطبيب' : 'بلا رقم'}</small></div></div>`;
  }).join('');
