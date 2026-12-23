import { esc, fmtTime } from '../format.js';
import { getPatients } from '../data.js';
import { ic } from '../icons.js';

export const backBar = (title, extra = '') =>
  `<div class="topbar"><button class="iconbtn" id="back" aria-label="رجوع">${ic('arrowRight', 20)}</button><h1>${esc(title)}</h1>${extra}</div>`;

export const fmtArrival = (q) => (q.arrivedAt ? fmtTime(q.arrivedAt) : '');

// المعروفون لدينا مع أرقامهم الحالية
export const knownRows = (p) => (p?.known || []).map((id) => getPatients().find((x) => x.id === id)).filter(Boolean)
  .map((k) => {
    const nums = [...new Set([k.phone, k.whatsapp].filter(Boolean))];
    return `<div class="row"><div class="t">${esc(k.name)}<small>ملف ${k.fileNo} · ${nums.length ? nums.map((n) => `<bdi dir="ltr">${esc(n)}</bdi>`).join(' · ') : k.phonePrivate ? 'الرقم عند الطبيب' : 'بلا رقم'}</small></div></div>`;
  }).join('');
