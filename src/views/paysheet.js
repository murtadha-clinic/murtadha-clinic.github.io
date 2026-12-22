import { esc, fmtMoney } from '../format.js';
import { teethSummary } from '../teeth.js';
import { recordPayment, changeCost, splitInstallments, getPatientDebt } from '../finance.js';
import { modal, toast } from '../ui.js';
import { keyToDisplay } from '../data.js';

export const CONSULT_DEFAULT = 5000;

// شاشة الدفع: كامل / جزئي / آجل / تغيير الكلفة
export function openPaymentSheet({ patient, procedure, onDone }) {
  const remaining = Math.max(0, (procedure.charged || procedure.agreedCost) - (procedure.paid || 0));
  modal(`
    <h2>الدفع — ${esc(patient.name)}</h2>
    <div class="card"><b>${esc(procedure.type)}</b><div class="muted">${esc(teethSummary(procedure.teeth))}</div>
      <div class="row"><div class="t">الكلفة المتفق عليها</div><b>${fmtMoney(procedure.agreedCost)}</b></div>
      <div class="row"><div class="t">المدفوع</div><b>${fmtMoney(procedure.paid || 0)}</b></div>
      <div class="row"><div class="t">المتبقي</div><b style="color:var(--red)">${fmtMoney(remaining)}</b></div></div>
    <div class="seg"><label><input type="radio" name="m" value="cash" checked><span>نقدي</span></label>
      <label><input type="radio" name="m" value="electronic"><span>إلكتروني</span></label></div>
    <label class="f" id="rc" hidden style="margin-top:8px">رقم الوصل<input id="rcn" dir="ltr"></label>
    <button class="btn green block" id="full" style="margin-top:12px" ${remaining ? '' : 'disabled'}>المبلغ كاملاً (${fmtMoney(remaining)})</button>
    <div style="display:flex;gap:8px;margin-top:8px"><input id="part" type="number" min="1" inputmode="numeric" placeholder="مبلغ جزئي" class="search" style="margin:0">
      <button class="btn" id="partgo">دفع جزئي</button></div>
    <div class="btnrow"><button class="btn ghost" id="cost">تغيير الكلفة / تقسيط</button><button class="btn ghost" id="later">آجل (يُسجَّل دين)</button></div>
    ${procedure.installments ? `<div class="card"><b>الأقساط</b>${procedure.installments.map((i) => `<div class="row"><div class="t">${keyToDisplay(i.due)}</div>${fmtMoney(i.amount)}</div>`).join('')}</div>` : ''}
    <div class="error" id="err"></div>`, (el, close) => {
    const method = () => el.querySelector('input[name=m]:checked').value;
    el.querySelectorAll('input[name=m]').forEach((r) => (r.onchange = () => (el.querySelector('#rc').hidden = method() !== 'electronic')));
    const pay = async (amount) => {
      try {
        await recordPayment({ patientId: patient.id, procedureId: procedure.id, amount, method: method(), receiptNo: el.querySelector('#rcn').value });
        toast('تم تسجيل الدفعة'); close(); onDone?.();
      } catch (e) { el.querySelector('#err').textContent = e.message || e.code; }
    };
    el.querySelector('#full').onclick = () => pay(remaining);
    el.querySelector('#partgo').onclick = () => pay(el.querySelector('#part').value);
    el.querySelector('#later').onclick = async () => {
      const d = await getPatientDebt(patient.id);
      toast(`سُجّل الباقي ديناً — إجمالي الدين ${fmtMoney(d)}`, 4000); close(); onDone?.();
    };
    el.querySelector('#cost').onclick = () => { close(); openCostChange({ procedure, onDone }); };
  });
}

export function openCostChange({ procedure, onDone }) {
  modal(`<h2>تغيير الكلفة</h2>
    <div class="muted">الكلفة الأولية: ${fmtMoney(procedure.agreedCost)}</div>
    <label class="f">الكلفة الجديدة<input id="nc" type="number" min="0" inputmode="numeric" value="${procedure.agreedCost}"></label>
    <label class="f">تقسيط على عدد أشهر (0 = بدون)<input id="cnt" type="number" min="0" max="24" value="0"></label>
    <div class="error" id="err"></div><button class="btn block" id="ok">حفظ</button>`, (el, close) => {
    el.querySelector('#ok').onclick = async () => {
      const nc = Number(el.querySelector('#nc').value), n = Number(el.querySelector('#cnt').value);
      if (!(nc >= 0)) return (el.querySelector('#err').textContent = 'كلفة غير صحيحة');
      await changeCost(procedure.id, nc, n > 0 ? splitInstallments(nc - (procedure.paid || 0), n) : null);
      toast('تم تحديث الكلفة'); close(); onDone?.();
    };
  });
}
