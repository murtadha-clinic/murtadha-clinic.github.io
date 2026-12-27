// ترقيم Palmer على صورة تشريحية (منظر إطباقي): الدائمة 1..8 من الخط الوسطي (الحلقة الخارجية)، واللبنية A..E (الحلقة الداخلية).
// يمين المريض على يسار الشاشة. التخزين: { arch, side, n, primary } حيث n للبنية 1..5 = A..E.
import { esc } from './format.js';
import { ic } from './icons.js';
import occlusalUrl from './assets/teeth-occlusal.webp';

export const ARCH = { upper: 'علوي', lower: 'سفلي' };
export const SIDE = { right: 'أيمن', left: 'أيسر' };

export const toothKey = (t) => `${t.arch}-${t.side}-${t.primary ? 'p' : ''}${t.n}`;
export const parseKey = (k) => {
  const [arch, side, n] = k.split('-');
  return { arch, side, primary: n.startsWith('p'), n: Number(n.replace('p', '')) };
};

const mark = (t) => (t.primary ? 'ABCDE'[t.n - 1] : String(t.n));
// نص Palmer: ┘ علوي أيمن، └ علوي أيسر، ┐ سفلي أيمن، ┌ سفلي أيسر
export const palmerText = (t) => {
  const s = mark(t);
  const q = t.arch === 'upper' ? (t.side === 'right' ? s + '┘' : '└' + s) : (t.side === 'right' ? s + '┐' : '┌' + s);
  return `\u2066${q}\u2069`; // عزل الاتجاه: داخل النص العربي ينقلب مكان الرقم حول القوس
};
export const toothLabel = (t) => `${ARCH[t.arch]} ${SIDE[t.side]} ${t.primary ? 'لبني ' : ''}${mark(t)}`;
export const teethSummary = (teeth = []) => teeth.map(palmerText).join('، ');

/* ---- مواضع الأسنان على الصورة (إحداثيات الصورة الأصلية 1208×1302): [x, y, العرض, الارتفاع] ---- */
// الجهة اليمنى للمريض = يسار الشاشة. اليسرى تُشتق بالانعكاس حول الخط الوسطي x=683.
const MID = 683.5;
const RIGHT = {
  upper: { 1: [642, 112, 82, 90], 2: [568, 118, 76, 70], 3: [507, 160, 72, 72], 4: [470, 228, 86, 76], 5: [428, 290, 86, 80], 6: [415, 385, 118, 122], 7: [392, 490, 108, 104], 8: [362, 585, 96, 98] },
  lower: { 1: [642, 1212, 82, 90], 2: [570, 1190, 76, 70], 3: [512, 1135, 72, 72], 4: [478, 1060, 86, 76], 5: [440, 990, 86, 80], 6: [418, 905, 118, 122], 7: [395, 812, 108, 104], 8: [362, 722, 96, 96] },
};
const RIGHT_P = {
  upper: { 1: [658, 360, 60, 46], 2: [600, 368, 52, 46], 3: [557, 412, 58, 56], 4: [528, 478, 82, 82], 5: [512, 560, 96, 90] },
  lower: { 1: [658, 957, 60, 48], 2: [606, 938, 54, 48], 3: [558, 893, 58, 58], 4: [528, 830, 82, 82], 5: [505, 752, 96, 90] },
};

// الصورة مقصوصة: x 85..1080، y 8..1292
const CX = (x) => ((x - 85) / 995) * 100;
const CY = (y) => ((y - 8) / 1284) * 100;

function box(t) {
  const [x0, y, w, h] = (t.primary ? RIGHT_P : RIGHT)[t.arch][t.n];
  const x = t.side === 'right' ? x0 : 2 * MID - x0;
  return { left: CX(x - w / 2), top: CY(y - h / 2), width: (w / 995) * 100, height: (h / 1284) * 100 };
}
const ALL = [];
for (const arch of ['upper', 'lower']) for (const side of ['right', 'left']) {
  for (let n = 1; n <= 8; n++) ALL.push({ arch, side, n, primary: false });
  for (let n = 1; n <= 5; n++) ALL.push({ arch, side, n, primary: true });
}

let zoomed = globalThis.matchMedia?.('(max-width: 700px)').matches ?? false; // الموبايل يبدأ مكبّراً: السن أصغر من رأس الإصبع. يبقى التكبير مع إعادة رسم الصفحة

/**
 * مخطط الأسنان القابل للضغط. يرجع { get(), clear() }.
 * marks: { key: 'planned|started|done' + ' metal|light' لنوع الحشوة } لتلوين أسنان لها عمل.
 */
export function toothChart(container, { selected = [], marks = {}, onChange, readonly = false } = {}) {
  const sel = new Set(selected);
  const hits = ALL.map((t) => {
    const k = toothKey(t), b = box(t);
    return `<button type="button" class="hit ${t.primary ? 'pri' : ''} ${sel.has(k) ? 'on' : ''} ${marks[k] || ''}" data-k="${k}" aria-pressed="${sel.has(k)}" aria-label="${esc(toothLabel(t))}" title="${esc(toothLabel(t))}"
      style="left:${b.left}%;top:${b.top}%;width:${b.width}%;height:${b.height}%"></button>`;
  }).join('');
  container.innerHTML = `<button type="button" class="btn ghost zoomb"></button><div class="chart"><div class="in">
      <div class="dent"><img class="dentimg" src="${occlusalUrl}" alt="مخطط الأسنان" draggable="false">
        ${hits}</div></div></div>
    ${readonly ? '' : `<div class="legend"><span><i style="background:#f3cf70"></i>مخطط</span><span><i style="background:#6fb2d6"></i>قيد العمل</span><span><i style="background:#55b184"></i>منتهي</span><span><i class="metal"></i>حشوة معدنية</span><span><i class="light"></i>حشوة ضوئية</span>
      <span class="palnote">الحلقة الخارجية: الدائمة <bdi>1–8</bdi> · الداخلية: اللبنية <bdi>A–E</bdi> (ترقيم <bdi>Palmer</bdi>)</span></div>
      <div class="chosen" id="chosen" role="status"></div>`}`;
  const zb = container.querySelector('.zoomb'), ch = container.querySelector('.chart');
  const zoom = () => {
    ch.classList.toggle('big', zoomed);
    zb.innerHTML = `${ic('search', 17)} ${zoomed ? 'تصغير المخطط' : 'تكبير المخطط'}`;
    ch.scrollLeft = -(ch.scrollWidth - ch.clientWidth) / 2; // الوسط (سالب لأن الصفحة من اليمين)
  };
  zb.onclick = () => { zoomed = !zoomed; zoom(); };
  zoom();
  const chosen = container.querySelector('#chosen');
  const say = () => {
    if (chosen) chosen.textContent = sel.size
      ? 'المختار: ' + [...sel].map((k) => { const t = parseKey(k); return `${palmerText(t)} (${toothLabel(t)})`; }).join('، ')
      : 'اضغط على السن لاختياره (يمكن اختيار أكثر من سن)';
  };
  say();
  if (!readonly) {
    container.querySelectorAll('.hit').forEach((b) => (b.onclick = () => {
      const k = b.dataset.k, on = !sel.has(k);
      on ? sel.add(k) : sel.delete(k);
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
      onChange?.([...sel].map(parseKey)); say();
    }));
  }
  return {
    get: () => [...sel].map(parseKey),
    clear: () => { sel.clear(); container.querySelectorAll('.hit.on').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-pressed', false); }); say(); },
  };
}
