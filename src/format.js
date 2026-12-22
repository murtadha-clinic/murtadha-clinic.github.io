// تواريخ: أرقام فقط يوم/شهر/سنة
const pad = (n) => String(n).padStart(2, '0');

export function fmtDate(value) {
  const d = value instanceof Date ? value : value?.toDate ? value.toDate() : new Date(value);
  if (isNaN(d)) return '';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function fmtTime(value) {
  const d = value instanceof Date ? value : value?.toDate ? value.toDate() : new Date(value);
  if (isNaN(d)) return '';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// المبالغ أعداد صحيحة بالدينار العراقي، بفواصل الآلاف
export function fmtMoney(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString('en-US') + ' د.ع';
}

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
