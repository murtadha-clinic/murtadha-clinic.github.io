import { esc, fmtMoney, parseMoney } from '../format.js';
import { go } from '../nav.js';
import { ic } from '../icons.js';
import { isDoctor } from '../session.js';
import { todayKey, keyToDisplay, parseDisplayDate, watchPatients } from '../data.js';
import { watchLabOrders, createLabOrder, setStage, clearStage, updateLabOrder, STAGES, LAB_TYPES, stageOf, labDate, stageError } from '../lab.js';
import { modal, patientPicker, toast, guard, confirmDlg, promptDlg, toastErr } from '../ui.js';
import { backBar } from './common.js';

const daysBetween = (k) => Math.floor((new Date(todayKey()) - new Date(k)) / 86400000);
const LATE_DAYS = 14;
const LABELS = ['لم تُرسل', 'عند المختبر', 'جاهز للتلبيس', 'مُلبَّس'];

export function renderLab(root) {
  if (!isDoctor()) { go(''); return; }
  let orders = [], filter = 'open', staged = 0, failed = false;
  root.innerHTML = backBar('المختبر', '<button class="btn" id="add">+ إضافة عمل</button>') + `<div class="page">
    <div class="seg" style="margin-bottom:12px">${[['open', 'قيد التنفيذ'], ['late', 'متأخر'], ['done', 'مُلبَّس']].map(([v, t]) =>
      `<label><input type="radio" name="f" value="${v}" ${v === filter ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
    <div id="list"></div></div>`;
  root.querySelector('#back').onclick = () => (go(''));
  root.querySelectorAll('input[name=f]').forEach((r) => (r.onchange = () => { filter = r.value; draw(); }));

  const late = (o) => o.stages?.sentAt && !o.stages?.receivedAt && daysBetween(o.stages.sentAt) > LATE_DAYS;
  const draw = () => {
    const list = orders.filter((o) => !o.trashed).filter((o) => filter === 'done' ? stageOf(o) === 3 : filter === 'late' ? late(o) : stageOf(o) < 3);
    const box = root.querySelector('#list');
    const ym = todayKey().slice(0, 7);
    const monthCost = orders.filter((o) => labDate(o).startsWith(ym)).reduce((s, o) => s + (o.cost || 0), 0);
    box.innerHTML = `<div class="card"><div class="row"><div class="t">كلفة مختبر هذا الشهر<small>تدخل بحساب الربح بالتقارير</small></div><b>${fmtMoney(monthCost)}</b></div></div>` + (list.length ? list.map((o) => {
      const s = stageOf(o);
      return `<div class="card" role="group" aria-label="${esc(o.workType)} ${esc(o.patientName || '')}"><div class="row" style="padding-top:0"><div class="t"><b>${esc(o.workType)}</b> — <a href="#" data-go="patient/${o.patientId}">${esc(o.patientName || '')}</a>
          <small>${esc(o.labName || 'مختبر غير محدد')} · كلفة ${fmtMoney(o.cost || 0)} ${o.notes ? '· ' + esc(o.notes) : ''}</small></div>
          <span class="badge ${s === 3 ? 'ok' : late(o) ? 'off' : 'warn'}">${late(o) ? 'متأخر ' + daysBetween(o.stages.sentAt) + ' يوم' : LABELS[s]}</span></div>
        ${STAGES.map(([k, t], i) => `<div class="row"><div class="t"><span class="dot ${o.stages?.[k] ? 'on' : ''}"></span>${t}</div>
          ${o.stages?.[k] ? `<button class="btn ghost" data-edit="${o.id}|${k}">${keyToDisplay(o.stages[k])}</button>${i === s - 1 ? `<button class="btn ghost" data-clr="${o.id}|${k}" aria-label="مسح ${t}">${ic('x', 16)}</button>` : ''}` : i < s ? `<button class="btn ghost" data-edit="${o.id}|${k}">تسجيل التاريخ</button>` : ''}</div>`).join('')}
        ${s < 3 ? `<button class="btn block" data-next="${o.id}" style="margin-top:8px">تسجيل: ${STAGES[s][1]}</button>` : `<div class="muted" style="margin-top:6px">ركّبنا له قبل ${daysBetween(o.stages.fittedAt)} يوم</div>`}
        <button class="btn ghost block" style="margin-top:8px" data-cost="${o.id}">تعديل الكلفة/المختبر</button></div>`;
    }).join('') : `<div class="card muted">${failed ? 'تعذر تحميل أعمال المختبر. تأكد من الإنترنت.' : 'لا توجد أعمال.'}</div>`);
    box.querySelectorAll('[data-next]').forEach((b) => (b.onclick = () => guard(b, async () => {
      if (Date.now() - staged < 1000) return; // ضغطة مزدوجة: الزر صار للمرحلة التالية
      staged = Date.now();
      const o = orders.find((x) => x.id === b.dataset.next);
      const k = STAGES[stageOf(o)][0], bad = stageError(o, k, todayKey());
      if (bad) return toastErr(bad);
      await setStage(o.id, k); toast('تم التسجيل');
    })));
    box.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => guard(b, async () => {
      const [id, k] = b.dataset.edit.split('|');
      const o = orders.find((x) => x.id === id);
      const key = await promptDlg('التاريخ (يوم/شهر/سنة):', keyToDisplay(o.stages[k] || todayKey()), parseDisplayDate, 'التاريخ غير صحيح. اكتبه هكذا: 25/11/2026');
      const bad = key && stageError(o, k, key);
      if (bad) return toastErr(bad);
      if (key) await setStage(id, k, key);
    })));
    box.querySelectorAll('[data-clr]').forEach((b) => (b.onclick = () => guard(b, async () => {
      const [id, k] = b.dataset.clr.split('|');
      if (await confirmDlg('مسح هذه المرحلة؟')) await clearStage(id, k);
    })));
    box.querySelectorAll('[data-cost]').forEach((b) => (b.onclick = () => guard(b, async () => {
      const o = orders.find((x) => x.id === b.dataset.cost);
      const lab = await promptDlg('اسم المختبر:', o.labName || ''); if (lab === null) return;
      const cost = await promptDlg('كلفة المختبر (د.ع):', String(o.cost || 0), parseMoney, 'اكتب المبلغ بالأرقام فقط، مثل 25000'); if (cost === null) return;
      await updateLabOrder(o.id, { labName: lab.trim(), cost });
    })));
  };
  const u1 = watchLabOrders((l, bad) => { failed = bad; if (!bad) orders = l; draw(); });
  const u2 = watchPatients(() => {});

  root.querySelector('#add').onclick = () => {
    let picked = null;
    modal(`<h2>عمل مختبر جديد</h2><div id="pk"></div><div id="sel" class="muted"></div>
      <label class="f">نوع العمل<input id="wt" list="lt" autocomplete="off"></label>
      <datalist id="lt">${LAB_TYPES.map((t) => `<option value="${t}">`).join('')}</datalist>
      <label class="f">اسم المختبر<input id="ln"></label>
      <label class="f">كلفة المختبر (د.ع)<input id="cs" type="number" min="0" inputmode="numeric"></label>
      <label class="f">ملاحظات<input id="nt"></label>
      <div class="error" id="err"></div><button class="btn block" id="ok">حفظ</button>`, (el, close) => {
      patientPicker(el.querySelector('#pk'), (p) => { picked = p; el.querySelector('#sel').textContent = `تم اختيار ${p.name} — ملف ${p.fileNo}`; el.querySelector('#pk .results').innerHTML = ''; });
      el.querySelector('#ok').onclick = (e) => guard(e.currentTarget, async () => {
        const wt = el.querySelector('#wt').value.trim();
        if (!picked || !wt) return (el.querySelector('#err').textContent = 'اختر المريض واكتب نوع العمل.');
        await createLabOrder({ patientId: picked.id, patientName: picked.name, workType: wt, labName: el.querySelector('#ln').value.trim(), cost: el.querySelector('#cs').value, notes: el.querySelector('#nt').value.trim() });
        toast('تمت الإضافة'); close();
      });
    });
  };
  return () => { u1(); u2(); };
}
