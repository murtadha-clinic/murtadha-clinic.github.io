import { esc, fmtMoney } from '../format.js';
import { can, isDoctor } from '../session.js';
import { getFinance } from '../data.js';
import { receivePayment, consultFee } from '../finance.js';
import { modal, toast } from '../ui.js';

// استلام دفعة: المبلغ الكلي ثم تقسيمه (كشفية + شغل). يعمل للطبيب، وللاستقبال إذا فُعّلت «تسجيل الدفعات».
export async function openReceive({ patient, onDone }) {
  if (!can('recordPayments')) return toast('تسجيل الدفعات غير مفعّل لحسابك');
  const fin = await getFinance(patient.id);
  const balance = fin?.balance ?? null;
  const fee = consultFee();
  modal(`<h2>تسديد — ${esc(patient.name)}</h2>
    ${balance !== null ? `<div class="card"><div class="row"><div class="t">الدين الحالي</div><b>${fmtMoney(balance)}</b></div></div>` : ''}
    <label class="f">المبلغ الكلي الذي دفعه المراجع (د.ع)<input id="tot" type="number" min="1" inputmode="numeric"></label>
    <div class="f">الكشفية من هذا المبلغ</div>
    <div class="seg"><label><input type="radio" name="c" value="fee"><span>${fee.toLocaleString('en-US')}</span></label>
      <label><input type="radio" name="c" value="other"><span>أخرى</span></label>
      <label><input type="radio" name="c" value="none" checked><span>بدون</span></label></div>
    <label class="f" id="cw" hidden style="margin-top:8px">مبلغ الكشفية<input id="co" type="number" min="1" inputmode="numeric"></label>
    <div class="card" id="sum" style="margin-top:12px"></div>
    <div class="seg"><label><input type="radio" name="m" value="cash" checked><span>نقدي</span></label>
      <label><input type="radio" name="m" value="electronic"><span>إلكتروني</span></label></div>
    <label class="f" id="rc" hidden style="margin-top:8px">رقم الوصل<input id="rcn" dir="ltr"></label>
    <div class="error" id="err"></div><button class="btn green block" id="ok">تسجيل</button>`, (el, close) => {
    const val = (s) => el.querySelector(s).value;
    const kind = () => el.querySelector('input[name=c]:checked').value;
    const method = () => el.querySelector('input[name=m]:checked').value;
    const consult = () => (kind() === 'fee' ? fee : kind() === 'other' ? Number(val('#co')) || 0 : 0);
    const sum = () => {
      el.querySelector('#cw').hidden = kind() !== 'other';
      el.querySelector('#rc').hidden = method() !== 'electronic';
      const t = Number(val('#tot')) || 0, c = consult(), w = Math.max(0, t - c);
      el.querySelector('#sum').innerHTML = `كشفية <b>${fmtMoney(c)}</b> + شغل <b>${fmtMoney(w)}</b>` +
        (balance !== null ? `<div class="muted">المتبقي على المراجع بعد التسديد: <b>${fmtMoney(Math.max(0, balance - w))}</b></div>` : '');
    };
    el.addEventListener('input', sum); el.addEventListener('change', sum); sum();
    el.querySelector('#ok').onclick = async () => {
      const b = el.querySelector('#ok'); b.disabled = true;
      try {
        await receivePayment({ patientId: patient.id, total: val('#tot'), consult: consult(), method: method(), receiptNo: val('#rcn') });
        toast('تم تسجيل الدفعة'); close(); onDone?.();
      } catch (e) { el.querySelector('#err').textContent = e.message || e.code; b.disabled = false; }
    };
  });
}
