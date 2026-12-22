import { esc } from '../format.js';
import { ic } from '../icons.js';

export const backBar = (title, extra = '') =>
  `<div class="topbar"><button class="iconbtn" id="back" aria-label="رجوع">${ic('arrowRight', 20)}</button><h1>${esc(title)}</h1>${extra}</div>`;

export const fmtArrival = (q) => {
  const d = q.arrivedAt?.toDate ? q.arrivedAt.toDate() : null;
  return d ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : '';
};
