import { esc, fmtMoney } from '../format.js';
import { can, isDoctor } from '../session.js';
import { getFinance } from '../data.js';
import { receivePayment, consultAsk, consultDue } from '../finance.js';
import { modal, toast, toastErr, guard, confirmDlg } from '../ui.js';
import { balanceText } from './common.js';

// استلام دفعة: المبلغ الكلي ثم تقسيمه (كشفية + شغل). يعمل للطبيب، وللاستقبال إذا فُعّلت «تسجيل الدفعات».
export async function openReceive({ patient, onDone }) {
  if (!can('recordPayments')) return toastErr('تسجيل الدفعات غير مفعّل لحسابك');
  const [fin, due] = await Promise.all([getFinance(patient.id), consultDue(patient.id)]);
  const balance = fin?.balance ?? null;
  const fee = consultAsk(due);
  const show = balance !== null && can('showDebtAmount'); // الطبيب أخفى المبلغ عن الاستقبال
  modal(`<h2>تسديد — ${esc(patient.name)}</h2>
    ${show ? `<div class="card"><div class="row"><div class="t">الدين الحالي</div><b>${balanceText(fin)}</b></div></div>` : ''}
    <label class="f">المبلغ الكلي الذي دفعه المراجع (د.ع)<input id="tot" type="number" min="1" inputmode="numeric"></label>
    <div class="f">الكشفية من هذا المبلغ</div>
    ${due.paid ? '<div class="banner">كشفية اليوم مسددة. هذا المبلغ يُسجَّل للشغل.</div>' : ''}<div class="seg" ${due.paid ? 'hidden' : ''}><label><input type="radio" name="c" value="fee"><span>${fee.toLocaleString('en-US')}</span></label>
      <label><input type="radio" name="c" value="other"><span>أخرى</span></label>
      <label><input type="radio" name="c" value="none" checked><span>بدون</span></label></div>
    <label class="f" id="cw" hidden style="margin-top:8px">مبلغ الكشفية<input id="co" type="number" min="1" inputmode="numeric"></label>
    <div class="card" id="sum" style="margin-top:12px"></div>
    <div class="seg"><label><input type="radio" name="m" value="cash" checked><span>نقدي</span></label>
      <label><input type="radio" name="m" value="electronic"><span>إلكتروني</span></label></div>
    <label class="f" id="rc" hidden style="margin-top:8px">رقم الوصل<input id="rcn" dir="ltr"></label>
    <button class="btn green block" id="ok" style="margin-top:14px">تسجيل</button>`, (el, close) => {
    const val = (s) => el.querySelector(s).value;
    const kind = () => el.querySelector('input[name=c]:checked').value;
    const method = () => el.querySelector('input[name=m]:checked').value;
    const consult = () => (kind() === 'fee' ? fee : kind() === 'other' ? Number(val('#co')) || 0 : 0);
    // الدين بعد التسديد: ينقص الشغل، والكشفية المسجَّلة ديناً
    const after = () => balance - Math.max(0, (Number(val('#tot')) || 0) - consult()) - Math.max(0, Math.min(consult(), due.debt, balance));
    const sum = () => {
      el.querySelector('#cw').hidden = kind() !== 'other';
      el.querySelector('#rc').hidden = method() !== 'electronic';
      const t = Number(val('#tot')) || 0, c = consult(), w = t - c;
      const bad = t > 0 && c > t;
      el.querySelector('#ok').disabled = bad;
      if (!t || bad) { el.querySelector('#sum').innerHTML = bad ? `<b style="color:var(--bad)">الكشفية (${fmtMoney(c)}) أكبر من المبلغ المدفوع. غيّر أحدهما.</b>` : '<span class="muted">اكتب المبلغ حتى يظهر تقسيمه.</span>'; return; }
      el.querySelector('#sum').innerHTML = `كشفية <b>${fmtMoney(c)}</b> + شغل <b>${fmtMoney(w)}</b>` +
        (c && due.old ? '<div class="muted">هذه الكشفية تُسدّد كشفية سابقة مسجّلة عليه ديناً.</div>' : '') +
        (show && c && !due.old && c < Math.min(due.debt, balance) ? `<div class="muted">تسديد جزئي: يبقى من الكشفية ${fmtMoney(Math.min(due.debt, balance) - c)} ديناً عليه.</div>` : '') +
        (show ? `<div class="muted">المتبقي على المراجع بعد التسديد: <b>${balanceText({ balance: after() })}</b></div>` : '');
    };
    el.addEventListener('input', sum); el.addEventListener('change', sum); sum();
    el.querySelector('#ok').onclick = (e) => guard(e.currentTarget, async () => {
      const more = balance === null ? 0 : -after() - Math.max(0, -balance);
      if (more > 0 && !await confirmDlg(`المبلغ أكثر من دين المراجع${show ? ` بـ ${fmtMoney(more)}` : ''}. الزائد يبقى رصيداً له. متابعة؟`)) return;
      await receivePayment({ patientId: patient.id, total: val('#tot'), consult: consult(), method: method(), receiptNo: val('#rcn') });
      toast('تم تسجيل الدفعة'); close(); onDone?.();
    });
  });
}
