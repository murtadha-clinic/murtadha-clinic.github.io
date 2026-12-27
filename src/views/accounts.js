import { esc, fmtMoney, errText } from '../format.js';
import { ic } from '../icons.js';
import { go, currentPath, setPath } from '../nav.js';
import { isDoctor } from '../session.js';
import { todayKey, keyToDisplay } from '../data.js';
import { CATEGORIES, rangeFor, shiftAnchor, getPaymentsRange, getExpensesRange, getLabRange, addExpense, deleteExpense } from '../accounts.js';
import { STAGES } from '../lab.js';
import { getPatients, watchPatients } from '../data.js';
import { modal, toast, guard, confirmDlg } from '../ui.js';
import { backBar } from './common.js';
import { renderDebts } from './debts.js';

export function renderAccounts(root) {
  if (!isDoctor()) { go(''); return; }
  let tab = ['expenses', 'debts'].find((t) => currentPath().endsWith('/' + t)) || 'income', anchor = todayKey(), turn = 0;
  root.innerHTML = backBar('الحسابات') + `<div class="page">
    <div class="seg" style="margin-bottom:12px">
      ${[['income', 'الواردات'], ['expenses', 'المصاريف'], ['debts', 'الديون']].map(([v, t]) => `<label><input type="radio" name="t" value="${v}" ${v === tab ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
    <div class="card daynav"><button class="iconbtn" id="pv" aria-label="السابق">${ic('chevR', 20)}</button><div class="t"><b id="mlbl"></b></div><button class="iconbtn" id="nx" aria-label="التالي">${ic('chevL', 20)}</button></div>
    <div id="body"></div></div>`;
  root.querySelector('#back').onclick = () => (go(''));
  root.querySelectorAll('input[name=t]').forEach((r) => (r.onchange = () => { tab = r.value; setPath('accounts/' + tab); load(); }));
  root.querySelector('#nx').onclick = () => { anchor = shiftAnchor('monthly', anchor, 1); load(); };
  root.querySelector('#pv').onclick = () => { anchor = shiftAnchor('monthly', anchor, -1); load(); };

  const load = async () => {
    const my = turn + 1;
    try { await show(); }
    catch (e) { if (my === turn) root.querySelector('#body').innerHTML = `<div class="card">تعذر التحميل. ${esc(errText(e))}</div>`; }
  };
  const show = async () => {
    const my = ++turn; // تبديل التبويب أثناء التحميل: تُهمل النتيجة القديمة
    root.querySelector('.daynav').hidden = tab === 'debts';
    const { from, to } = rangeFor('monthly', anchor);
    root.querySelector('#mlbl').textContent = `${from.slice(5, 7)}/${from.slice(0, 4)}`;
    const box = root.querySelector('#body'); box.innerHTML = '<div class="muted">…</div>';
    const names = Object.fromEntries(getPatients().map((p) => [p.id, p.name]));
    if (tab === 'debts') return renderDebts(box, () => my === turn);
    if (tab === 'income') {
      const pays = (await getPaymentsRange(from, to)).sort((a, b) => b.date.localeCompare(a.date));
      if (my !== turn) return;
      const work = pays.filter((p) => p.kind !== 'consult').reduce((s, p) => s + p.amount, 0);
      const cons = pays.filter((p) => p.kind === 'consult').reduce((s, p) => s + p.amount, 0);
      box.innerHTML = `<div class="card"><div class="row"><div class="t">أعمال</div><b>${fmtMoney(work)}</b></div>
        <div class="row"><div class="t">كشفيات</div><b>${fmtMoney(cons)}</b></div>
        <div class="row"><div class="t"><b>إجمالي الوارد</b></div><b style="color:var(--ok)">${fmtMoney(work + cons)}</b></div></div>
        <div class="card">${pays.map((p) => `<div class="row"><div class="t">${esc(names[p.patientId] || `مريض محذوف (ملف ${p.patientId})`)}
          <small>${keyToDisplay(p.date)} · ${p.kind === 'consult' ? 'كشفية' : 'عمل'} · ${p.method === 'cash' ? 'نقدي' : 'إلكتروني ' + esc(p.receiptNo)}</small></div><b>${fmtMoney(p.amount)}</b></div>`).join('') || '<div class="muted">لا توجد واردات.</div>'}</div>`;
    } else if (tab === 'expenses') {
      const ex = (await getExpensesRange(from, to)).filter((e) => !e.void).sort((a, b) => b.date.localeCompare(a.date));
      if (my !== turn) return;
      const total = ex.reduce((s, e) => s + e.amount, 0);
      const byCat = {};
      ex.forEach((e) => (byCat[e.category] = (byCat[e.category] || 0) + e.amount));
      box.innerHTML = `<button class="btn block" id="add" style="margin-bottom:12px">+ إضافة مصروف</button>
        <div class="card">${Object.entries(byCat).map(([c, v]) => `<div class="row"><div class="t">${CATEGORIES[c] || c}</div><b>${fmtMoney(v)}</b></div>`).join('')}
          <div class="row"><div class="t"><b>الإجمالي</b></div><b style="color:var(--bad)">${fmtMoney(total)}</b></div></div>
        <div class="card">${ex.map((e) => `<div class="row"><div class="t">${CATEGORIES[e.category] || e.category} ${e.label ? '— ' + esc(e.label) : ''}
          <small>${keyToDisplay(e.date)} ${e.auto ? '· تلقائي' : ''} ${e.note && !e.auto ? '· ' + esc(e.note) : ''}</small></div><b>${fmtMoney(e.amount)}</b>
          ${e.auto ? '' : `<button class="btn ghost" data-x="${e.id}">إلغاء</button>`}</div>`).join('') || '<div class="muted">لا توجد مصاريف.</div>'}</div>`;
      box.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => guard(b, async () => { if (await confirmDlg('إلغاء هذا المصروف؟')) { await deleteExpense(b.dataset.x); load(); } })));
      box.querySelector('#add').onclick = () => modal(`<h2>مصروف جديد</h2>
        <label class="f">النوع<select id="c">${Object.entries(CATEGORIES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label class="f">المبلغ (د.ع)<input id="a" type="number" min="1" inputmode="numeric"></label>
        <label class="f">ملاحظة (مثال: اسم المادة)<input id="n"></label>
        <div class="error" id="err"></div><button class="btn block" id="ok">حفظ</button>`, (el, close) => {
        el.querySelector('#ok').onclick = (e) => guard(e.currentTarget, async () => {
          const a = Number(el.querySelector('#a').value);
          if (!(a > 0)) return (el.querySelector('#err').textContent = 'أدخل المبلغ');
          await addExpense({ category: el.querySelector('#c').value, amount: a, date: todayKey(), note: el.querySelector('#n').value.trim() });
          toast('تمت الإضافة'); close(); load();
        });
      });
    }
  };
  let ready = getPatients().length > 0;
  const un = watchPatients(() => { if (!ready) { ready = true; load(); } }); // الأسماء تصل بعد فتح الصفحة مباشرة
  load();
  return () => { turn++; un(); };
}
