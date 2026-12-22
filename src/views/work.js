import { esc, fmtMoney } from '../format.js';
import { go } from '../nav.js';
import { confirmDlg, modal, toast } from '../ui.js';
import { isDoctor } from '../session.js';
import { getPatients, watchPatients, keyToDisplay } from '../data.js';
import { toothChart, teethSummary, toothKey } from '../teeth.js';
import { addProcedure, watchProcedures, startProcedure, finishProcedure, setPendingWork, updateProcedure, deleteProcedure, restoreProcedure } from '../finance.js';
import { openConsent } from '../consent.js';
import { openPaymentSheet, openCostChange } from './paysheet.js';
import { createLabOrder, isLabType } from '../lab.js';
import { getTypes, quickAddType, openTypesManager } from '../ptypes.js';
import { ic } from '../icons.js';
import { backBar } from './common.js';

const ST = { planned: ['مخطط', 'warn'], started: ['قيد العمل', ''], done: ['انتهى', 'ok'] };

// أزرار اختيار نوع العمل + «إضافة عمل» + «تعديل القائمة»
function typeChips(box, name, current, onPick) {
  const types = getTypes();
  box.innerHTML = types.map((t) => `<label class="chip"><input type="radio" name="${name}" value="${esc(t.id)}" ${t.name === current ? 'checked' : ''}><span>${esc(t.name)}</span></label>`).join('')
    + `<button type="button" class="chip-add" data-add>${ic('plus', 15)} إضافة عمل</button><button type="button" class="chip-add plain" data-manage>تعديل القائمة</button>`;
  box.querySelectorAll(`input[name=${name}]`).forEach((r) => (r.onchange = () => onPick(types.find((t) => t.id === r.value))));
  box.querySelector('[data-add]').onclick = async () => {
    const t = await quickAddType();
    if (t) { typeChips(box, name, t.name, onPick); onPick(t); }
  };
  box.querySelector('[data-manage]').onclick = () => openTypesManager(() => {
    const cur = box.querySelector(`input[name=${name}]:checked`);
    const curName = cur ? types.find((t) => t.id === cur.value)?.name : current;
    typeChips(box, name, getTypes().some((t) => t.name === curName) ? curName : '', onPick);
  });
}

export function renderWork(root, pid) {
  if (!isDoctor()) { go(''); return; }
  let tab = 'current', procs = [], chart = null;
  let form = { type: '', notes: '', cost: '', teeth: [] };
  const selected = new Set();
  const patient = () => getPatients().find((p) => p.id === pid);
  const live = () => procs.filter((x) => !x.deleted);

  const shell = () => {
    const p = patient();
    root.innerHTML = backBar('شغل الأسنان' + (p ? ' — ' + p.name : '')) + `<div class="page">
      <div class="seg" style="margin-bottom:12px"><label><input type="radio" name="tab" value="current" ${tab === 'current' ? 'checked' : ''}><span>حالي</span></label>
        <label><input type="radio" name="tab" value="past" ${tab === 'past' ? 'checked' : ''}><span>سابق</span></label></div>
      <div id="body"></div></div>`;
    root.querySelector('#back').onclick = () => go('patient/' + pid);
    root.querySelectorAll('input[name=tab]').forEach((r) => (r.onchange = () => { tab = r.value; body(); }));
    body();
  };

  const rowHtml = (x, pick) => `<div class="row" style="align-items:flex-start">
      ${pick ? `<input type="checkbox" data-sel="${x.id}" ${selected.has(x.id) ? 'checked' : ''} style="margin-top:6px">` : ''}
      <div class="t"><b>${esc(x.type)}</b> <span class="badge ${ST[x.status][1]}">${ST[x.status][0]}</span>
        <small>${esc(teethSummary(x.teeth) || 'بدون تحديد سن')} ${x.notes ? '· ' + esc(x.notes) : ''}</small>
        <small>الكلفة ${fmtMoney(x.agreedCost)} · مدفوع ${fmtMoney(x.paid || 0)}${x.finishedAt?.toDate ? ' · انتهى ' + keyToDisplay(x.finishedAt.toDate().toISOString().slice(0, 10)) : ''}</small></div>
      <div class="acts">
        ${x.status === 'started' ? `<button class="btn green" data-a="fin" data-id="${x.id}">انتهى</button>` : ''}
        ${x.status !== 'planned' ? `<button class="btn" data-a="pay" data-id="${x.id}">دفع</button>` : ''}
        <button class="iconbtn" data-a="edit" data-id="${x.id}" aria-label="تعديل" title="تعديل" style="width:38px;height:38px">${ic('pen', 17)}</button>
        <button class="iconbtn" data-a="del" data-id="${x.id}" aria-label="حذف" title="حذف" style="width:38px;height:38px;color:var(--bad)">${ic('x', 17)}</button></div></div>`;

  const body = () => {
    const box = root.querySelector('#body');
    if (tab === 'past') {
      const done = live().filter((x) => x.status === 'done');
      const gone = procs.filter((x) => x.deleted);
      box.innerHTML = `<div class="card">${done.length ? done.map((x) => rowHtml(x, false)).join('') : '<div class="muted">لا يوجد عمل سابق.</div>'}</div>
        ${gone.length ? `<div class="card"><h2>المحذوفة</h2><div class="muted" style="margin-bottom:6px">تبقى محفوظة ويمكن استرجاعها.</div>${gone.map((x) => `<div class="row">
          <div class="t"><b>${esc(x.type)}</b><small>${esc(teethSummary(x.teeth))} · ${fmtMoney(x.agreedCost)}</small></div>
          <button class="btn ghost" data-a="restore" data-id="${x.id}">استرجاع</button></div>`).join('')}</div>` : ''}`;
      wire(box); return;
    }
    const cur = live().filter((x) => x.status !== 'done');
    const marks = {};
    live().forEach((x) => (x.teeth || []).forEach((t) => (marks[toothKey(t)] = x.status)));
    box.innerHTML = `
      <div class="card"><h2>1) اختيار السن / الأسنان</h2><div id="chart"></div></div>
      <div class="card"><h2>2) العمل</h2>
        <div class="f">نوع العمل</div><div class="chips" id="types" style="margin-bottom:14px"></div>
        <label class="f">ملاحظات<input id="notes" value="${esc(form.notes)}"></label>
        <label class="f">الكلفة المتفق عليها (د.ع)<input id="cost" type="number" min="0" inputmode="numeric" value="${esc(form.cost)}"></label>
        <div class="error" id="err"></div>
        <button class="btn block" id="add">إضافة لخطة العلاج</button></div>
      <div class="card"><h2>الأعمال الحالية</h2>${cur.length ? cur.map((x) => rowHtml(x, true)).join('') : '<div class="muted">لا يوجد.</div>'}</div>
      <div class="card"><h2>ما لم يُنجز اليوم</h2>
        <textarea id="pend" rows="3" style="width:100%;padding:10px;border-radius:12px;border:1px solid var(--line)" placeholder="يظهر بملف المريض بالزيارات القادمة">${esc(patient()?.pendingWork || '')}</textarea>
        <button class="btn ghost" id="savep" style="margin-top:8px">حفظ</button></div>
      <label class="row"><div class="t">الدفع بعد الانتهاء<small>بعد «انتهى» تفتح شاشة الدفع تلقائياً</small></div>
        <span class="switch"><input type="checkbox" id="payafter" checked><span></span></span></label>
      <div class="btnrow"><button class="btn" id="consent">${ic('pen', 20)} إقرار المريض</button><button class="btn red" id="begin">${ic('play', 18)} المباشرة بالعمل</button></div>`;
    chart = toothChart(box.querySelector('#chart'), { marks, selected: form.teeth.map(toothKey), onChange: (t) => (form.teeth = t) });
    typeChips(box.querySelector('#types'), 'ptype', form.type, (t) => {
      form.type = t?.name || '';
      const c = box.querySelector('#cost');
      if (t?.price && !c.value) { c.value = t.price; form.cost = String(t.price); }
    });
    box.querySelector('#notes').oninput = (e) => (form.notes = e.target.value);
    box.querySelector('#cost').oninput = (e) => (form.cost = e.target.value);
    box.querySelector('#add').onclick = async () => {
      const err = box.querySelector('#err'); err.textContent = '';
      const type = form.type.trim();
      if (!type) return (err.textContent = 'اختر نوع العمل من القائمة، أو أضف نوعاً جديداً.');
      if (form.cost === '' || !(Number(form.cost) >= 0)) return (err.textContent = 'حدد الكلفة المتفق عليها قبل البدء.');
      const teeth = chart.get();
      const id = await addProcedure({ patientId: pid, teeth, type, notes: form.notes.trim(), agreedCost: Number(form.cost) });
      const typeObj = getTypes().find((t) => t.name === type);
      if ((typeObj ? typeObj.lab : isLabType(type)) && await confirmDlg('هذا عمل مخبري. إنشاء عمل في المختبر وربطه بالمريض؟')) {
        await createLabOrder({ patientId: pid, patientName: patient().name, procedureId: id, workType: type, teeth, notes: form.notes.trim() });
        toast('أُنشئ عمل المختبر');
      }
      selected.add(id);
      form = { type: '', notes: '', cost: '', teeth: [] };
      body();
      toast('أُضيف العمل لخطة العلاج');
    };
    box.querySelector('#savep').onclick = async () => { await setPendingWork(pid, box.querySelector('#pend').value.trim()); toast('تم الحفظ'); };
    const chosen = () => cur.filter((x) => selected.has(x.id)).length ? cur.filter((x) => selected.has(x.id)) : cur;
    box.querySelector('#consent').onclick = () => {
      const list = chosen();
      if (!list.length) return toast('أضف إجراءً أولاً');
      openConsent({ patient: patient(), procedures: list });
    };
    box.querySelector('#begin').onclick = async () => {
      const list = chosen().filter((x) => x.status === 'planned');
      if (!list.length) return toast('لا يوجد عمل مخطط للمباشرة');
      for (const x of list) await startProcedure(x.id);
      toast('بدأ العمل — سُجّلت الكلفة على حساب المريض');
    };
    wire(box);
  };

  // نافذة تعديل عمل مسجّل
  const openEdit = (x) => {
    let type = x.type, teethSel = x.teeth || [];
    modal(`<h2>تعديل العمل</h2>
      <div class="f">نوع العمل</div><div class="chips" id="etypes" style="margin-bottom:14px"></div>
      <label class="f">ملاحظات<input id="en" value="${esc(x.notes || '')}"></label>
      <label class="f">الكلفة المتفق عليها (د.ع)<input id="ec" type="number" min="0" inputmode="numeric" value="${x.agreedCost}"></label>
      <div class="f">الحالة</div>
      <div class="seg" style="margin-bottom:14px">${Object.entries(ST).map(([k, [t]]) => `<label><input type="radio" name="es" value="${k}" ${x.status === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
      <div class="f">الأسنان</div><div id="echart"></div>
      <div class="muted" style="margin:8px 0 12px">تغيير الكلفة أو الحالة يعدّل دين المريض تلقائياً. الدفعات المسجّلة لا تتغيّر.</div>
      <div class="error" id="err"></div>
      <button class="btn block" id="save">حفظ التعديل</button>
      <button class="btn ghost block" id="del" style="margin-top:8px;color:var(--bad)">حذف هذا العمل</button>`, (el, close) => {
      typeChips(el.querySelector('#etypes'), 'etype', x.type, (t) => { if (t) type = t.name; });
      const ch = toothChart(el.querySelector('#echart'), { selected: teethSel.map(toothKey), onChange: (t) => (teethSel = t) });
      el.querySelector('#save').onclick = async () => {
        const cost = el.querySelector('#ec').value;
        if (cost === '' || !(Number(cost) >= 0)) return (el.querySelector('#err').textContent = 'أدخل الكلفة.');
        await updateProcedure(x.id, { type, notes: el.querySelector('#en').value.trim(), teeth: ch.get(), agreedCost: Number(cost), status: el.querySelector('input[name=es]:checked').value });
        toast('تم حفظ التعديل'); close();
      };
      el.querySelector('#del').onclick = async () => {
        if (await askDelete(x)) close();
      };
    });
  };

  const askDelete = async (x) => {
    const msg = `حذف «${x.type}» ${teethSummary(x.teeth)}؟` + (x.charged ? ` ستُسحب كلفته (${fmtMoney(x.charged)}) من دين المريض.` : '') + (x.paid ? ` ما دُفع عنه (${fmtMoney(x.paid)}) يبقى مسجّلاً كرصيد.` : '') + ' يمكن استرجاعه لاحقاً من تبويب «سابق».';
    if (!(await confirmDlg(msg))) return false;
    await deleteProcedure(x.id); toast('تم الحذف'); return true;
  };

  const wire = (box) => {
    box.querySelectorAll('[data-sel]').forEach((c) => (c.onchange = () => (c.checked ? selected.add(c.dataset.sel) : selected.delete(c.dataset.sel))));
    box.querySelectorAll('[data-a]').forEach((b) => (b.onclick = async () => {
      const x = procs.find((y) => y.id === b.dataset.id);
      const a = b.dataset.a;
      if (a === 'fin') {
        await finishProcedure(x.id);
        if (root.querySelector('#payafter')?.checked !== false) openPaymentSheet({ patient: patient(), procedure: { ...x, status: 'done' } });
      } else if (a === 'pay') openPaymentSheet({ patient: patient(), procedure: x });
      else if (a === 'edit') openEdit(x);
      else if (a === 'del') await askDelete(x);
      else if (a === 'restore') { await restoreProcedure(x.id); toast('تم الاسترجاع'); }
      else openCostChange({ procedure: x });
    }));
  };

  const u1 = watchPatients(() => { if (!root.querySelector('#body')) shell(); });
  const u2 = watchProcedures(pid, (l) => { procs = l; if (root.querySelector('#body')) body(); else shell(); });
  shell();
  return () => { u1(); u2(); };
}
