import { esc, fmtMoney } from '../format.js';
import { ic } from '../icons.js';
import { state } from '../session.js';
import { getPatients, getFinance, getPrivatePhone, setDebtCall, waNumber, todayKey, dateKey, keyToDisplay } from '../data.js';
import { lastPaymentDate } from '../finance.js';
import { modal, openLink, toast } from '../ui.js';
import { knownRows } from './common.js';

const debtText = (amount) => `تهديكم عيادة الدكتور ${state.settings?.doctorName || ''} أطيب التحايا، ونذكّركم بأن المبلغ المتبقي هو ${fmtMoney(amount)}. شاكرين تعاونكم.`;

// تبويب الديون (الطبيب): المجموع الكلي ثم المدينون. live: هل التبويب ما زال مفتوحاً
export async function renderDebts(box, live) {
  let sort = 'amount', rows;
  try {
    rows = await Promise.all(getPatients().filter((p) => p.owes).map(async (p) => {
      const [fin, paid, priv] = await Promise.all([getFinance(p.id), lastPaymentDate(p.id), p.phone || p.whatsapp ? '' : getPrivatePhone(p.id)]);
      if (!fin) throw new Error('finance');
      const first = (p.workLog || []).map((x) => x.date).sort()[0] || (p.createdAt?.toDate ? dateKey(p.createdAt.toDate()) : todayKey());
      return { p, amount: fin.balance, paid, since: paid || first, call: p.phone || p.whatsapp || priv, wa: p.whatsapp || p.phone || priv, log: p.debtCall };
    }));
  } catch { // مجموع ناقص أسوأ من لا مجموع
    if (live()) box.innerHTML = '<div class="card muted">تعذر تحميل الديون. تأكد من الإنترنت وأعد فتح التبويب.</div>';
    return;
  }
  if (!live()) return;

  const draw = () => {
    rows.sort(sort === 'amount' ? (a, b) => b.amount - a.amount : (a, b) => a.since.localeCompare(b.since));
    box.innerHTML = `<div class="card"><div class="row"><div class="t"><b>مجموع الديون الكلي</b><small>عدد المدينين: ${rows.length}</small></div>
        <b style="color:var(--bad);font-size:22px">${fmtMoney(rows.reduce((s, r) => s + r.amount, 0))}</b></div></div>
      <div class="seg" style="margin-bottom:12px">${[['amount', 'الأكبر مبلغاً'], ['since', 'الأقدم']].map(([v, t]) => `<label><input type="radio" name="ds" value="${v}" ${v === sort ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
      <div class="card">${rows.map((r, i) => `<div class="row debt">
        <div class="t"><a href="#" class="owes" data-go="patient/${r.p.id}/debts">${esc(r.p.name)}</a>
          <small>${r.call ? `<bdi dir="ltr">${esc(r.call)}</bdi>` : 'بلا رقم'} · ${r.paid ? 'آخر دفعة ' + keyToDisplay(r.paid) : 'لم يدفع، منذ ' + keyToDisplay(r.since)}</small>
          ${r.log ? `<small>آخر اتصال ${keyToDisplay(r.log.date)}${r.log.note ? ': ' + esc(r.log.note) : ''}</small>` : ''}
          ${!r.call && knownRows(r.p) ? `<small>معروفون لدينا:</small>${knownRows(r.p)}` : ''}</div>
        <b>${fmtMoney(r.amount)}</b>
        <div class="acts">${r.call ? `<a class="btn" href="tel:${esc(r.call)}">${ic('phone', 17)} اتصال</a><button class="btn green" data-wa="${i}">واتساب</button>` : ''}
          <button class="btn ghost" data-log="${i}">اتصلت به</button></div></div>`).join('') || '<div class="muted">لا يوجد مدينون.</div>'}</div>`;
    box.querySelectorAll('input[name=ds]').forEach((x) => (x.onchange = () => { sort = x.value; draw(); }));
    box.querySelectorAll('[data-wa]').forEach((b) => (b.onclick = () => {
      const r = rows[b.dataset.wa], text = debtText(r.amount);
      openLink(`https://wa.me/${waNumber(r.wa)}?text=${encodeURIComponent(text)}`, text);
    }));
    box.querySelectorAll('[data-log]').forEach((b) => (b.onclick = () => {
      const r = rows[b.dataset.log];
      modal(`<h2>اتصلت بـ ${esc(r.p.name)} اليوم</h2>
        <label class="f">ماذا قال؟ (اختياري)<input id="n" placeholder="مثال: يدفع راس الشهر"></label>
        <div class="error" id="err"></div><button class="btn block" id="ok">حفظ</button>`, (el, close) => {
        el.querySelector('#ok').onclick = async () => {
          const log = { date: todayKey(), note: el.querySelector('#n').value.trim() };
          try { await setDebtCall(r.p.id, log); r.log = log; close(); toast('تم الحفظ'); if (live()) draw(); }
          catch (e) { el.querySelector('#err').textContent = 'تعذر الحفظ: ' + (e.message || e.code); }
        };
      });
    }));
  };
  draw();
}
