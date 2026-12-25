import { esc, fmt12 } from '../format.js';
import { ic } from '../icons.js';
import { todayKey, addMonths, keyToDisplay, watchMonth, isOff } from '../data.js';

const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const dow = (key) => new Date(key + 'T12:00').getDay();
export const dayTitle = (key) => `${DAYS[dow(key)]} ${keyToDisplay(key)}`;
export const countText = (n) => (n === 0 ? 'لا مواعيد' : n === 1 ? 'موعد واحد' : n === 2 ? 'موعدان' : n <= 10 ? n + ' مواعيد' : n + ' موعداً');
export const activeOnly = (list) => list.filter((a) => a.status !== 'cancelled');

// تقويم شهر وعلى كل يوم عدد مواعيده، يتحدّث لحظياً.
// book: للحجز، فالأيام الفائتة مقفلة والخميس مقفل إلا إذا سُمح به، والأسبوع يبدأ بالسبت.
// onChange(day, list): list مواعيد اليوم المختار، undefined = لم تُحمَّل بعد، null = تعذر التحميل
export function apptCalendar(box, { day = null, book = false, onChange }) {
  let ym = (day || todayKey()).slice(0, 7), month, off, offDay = false;
  const of = (d) => month && month.filter((a) => a.date === d);
  const closed = (d) => book && (d < todayKey() || (isOff(d) && !offDay));
  const emit = () => onChange(day, day ? of(day) : undefined);

  const draw = () => {
    const [y, m] = ym.split('-').map(Number), first = ym + '-01', today = todayKey();
    const cells = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => {
      const d = `${ym}-${String(i + 1).padStart(2, '0')}`, n = month ? activeOnly(of(d)).length : 0;
      return `<button type="button" data-d="${d}" class="${isOff(d) ? 'off' : ''} ${d === today ? 'today' : ''}" aria-pressed="${d === day}" ${closed(d) ? 'disabled' : ''}
        aria-label="${dayTitle(d)}${month ? '، ' + countText(n) : ''}"><b>${i + 1}</b>${n ? `<i>${n}</i>` : ''}</button>`;
    }).join('');
    const mine = day && of(day);
    const focus = box.contains(document.activeElement) && ['d', 'm'].map((k) => [k, document.activeElement.dataset[k]]).find(([, v]) => v);
    box.innerHTML = `<div class="cal-h"><button type="button" class="iconbtn" data-m="-1" aria-label="الشهر السابق" ${book && ym <= today.slice(0, 7) ? 'disabled' : ''}>${ic('chevR', 20)}</button>
        <b>${MONTHS[m - 1]} ${y}</b><button type="button" class="iconbtn" data-m="1" aria-label="الشهر التالي">${ic('chevL', 20)}</button></div>
      <div class="cal">${[6, 0, 1, 2, 3, 4, 5].map((i) => `<span>${DAYS[i].replace(/^ال/, '')}</span>`).join('')}${'<span></span>'.repeat((dow(first) + 1) % 7)}${cells}</div>
      <div class="muted cal-n">${month === null ? 'تعذر تحميل المواعيد. تأكد من الإنترنت.' : month ? 'الرقم الأخضر: عدد المواعيد بذلك اليوم.' : 'جارٍ تحميل المواعيد…'}</div>
      ${book ? `<label class="row"><span class="t">السماح بالخميس<small>الخميس عطلة العيادة</small></span><span class="switch"><input type="checkbox" data-off ${offDay ? 'checked' : ''}><span></span></span></label>
      <div class="cal-day" role="status">${!day ? 'اختر يوم الموعد من التقويم.' : `<b>${dayTitle(day)}</b>${mine ? ` · ${countText(activeOnly(mine).length)}${activeOnly(mine).map((a) => `<small>${esc(fmt12(a.time))} · ${esc(a.patientName)}</small>`).join('')}` : ''}`}</div>` : ''}`;
    if (focus) box.querySelector(`[data-${focus[0]}="${focus[1]}"]`)?.focus({ preventScroll: true });
    box.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => { day = b.dataset.d; draw(); emit(); }));
    box.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => {
      const to = addMonths(first, Number(b.dataset.m));
      show(book ? null : to.slice(0, 7) === todayKey().slice(0, 7) ? todayKey() : to, to.slice(0, 7));
    }));
    box.querySelector('[data-off]')?.addEventListener('change', (e) => {
      offDay = e.target.checked;
      if (day && closed(day)) day = null;
      draw(); emit(); box.querySelector('[data-off]').focus({ preventScroll: true });
    });
  };
  const show = (d, to = d.slice(0, 7)) => {
    day = d;
    if (to === ym && off) { draw(); emit(); return; }
    off?.(); ym = to; month = undefined; draw(); emit();
    off = watchMonth(ym, (l) => { month = l; draw(); emit(); });
  };
  if (day && closed(day)) day = null;
  show(day, ym);
  return { show, off: () => off?.() };
}
