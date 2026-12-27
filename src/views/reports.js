import { esc, fmtMoney, errText } from '../format.js';
import { ic } from '../icons.js';
import { go } from '../nav.js';
import { isDoctor } from '../session.js';
import { todayKey, dateKey, keyToDisplay, getPatients } from '../data.js';
import {
  rangeFor, shiftAnchor, getPaymentsRange, getExpensesRange, getLabRange, getAppointmentsRange, getQueueRange, getProceduresRange,
} from '../accounts.js';
import { backBar } from './common.js';

const bars = (entries, fmt = (v) => v) => {
  const max = Math.max(1, ...entries.map((e) => e[1]));
  return entries.length ? entries.map(([k, v]) => `<div class="bar"><span class="bl">${esc(k)}</span>
    <span class="bt"><i style="width:${(v / max) * 100}%"></i></span><b>${fmt(v)}</b></div>`).join('') : '<div class="muted">لا توجد بيانات.</div>';
};
const top = (arr, n = 6) => Object.entries(arr.reduce((m, k) => (k ? ((m[k] = (m[k] || 0) + 1), m) : m), {})).sort((a, b) => b[1] - a[1]).slice(0, n);

export function renderReports(root) {
  if (!isDoctor()) { go(''); return; }
  let kind = 'daily', anchor = todayKey(), turn = 0;
  root.innerHTML = backBar('التقارير') + `<div class="page">
    <div class="seg" style="margin-bottom:12px">${[['daily', 'يومي'], ['weekly', 'أسبوعي'], ['monthly', 'شهري']].map(([v, t]) => `<label><input type="radio" name="k" value="${v}" ${v === kind ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
    <div class="card daynav"><button class="iconbtn" id="pv" aria-label="السابق">${ic('chevR', 20)}</button><div class="t"><b id="lbl"></b></div><button class="iconbtn" id="nx" aria-label="التالي">${ic('chevL', 20)}</button></div>
    <div id="body"></div></div>`;
  root.querySelector('#back').onclick = () => (go(''));
  root.querySelectorAll('input[name=k]').forEach((r) => (r.onchange = () => { kind = r.value; load(); }));
  root.querySelector('#nx').onclick = () => { anchor = shiftAnchor(kind, anchor, 1); load(); };
  root.querySelector('#pv').onclick = () => { anchor = shiftAnchor(kind, anchor, -1); load(); };

  const load = async () => {
    const my = ++turn; // تبديل الفترة أثناء التحميل: تُهمل النتيجة القديمة
    const { from, to } = rangeFor(kind, anchor);
    root.querySelector('#lbl').textContent = from === to ? keyToDisplay(from) : `${keyToDisplay(from)} ← ${keyToDisplay(to)}`;
    const box = root.querySelector('#body'); box.innerHTML = '<div class="muted">…</div>';
    let data;
    try {
      data = await Promise.all([
        getPaymentsRange(from, to), getExpensesRange(from, to), getLabRange(from, to),
        getAppointmentsRange(from, to), getQueueRange(from, to), getProceduresRange(from, to),
      ]);
    } catch (e) {
      if (my === turn) box.innerHTML = `<div class="card">تعذر تحميل التقرير. ${esc(errText(e))}</div>`;
      return;
    }
    if (my !== turn) return;
    const [pays, exps, labs, appts, queue, procs] = data;
    const income = pays.reduce((s, p) => s + p.amount, 0);
    const exp = exps.filter((e) => !e.void);
    const materials = exp.filter((e) => e.category === 'materials').reduce((s, e) => s + e.amount, 0);
    const otherExp = exp.reduce((s, e) => s + e.amount, 0) - materials;
    const labCost = labs.reduce((s, o) => s + (o.cost || 0), 0);
    const profit = income - materials - labCost - otherExp;

    const byId = Object.fromEntries(getPatients().map((p) => [p.id, p]));
    const seen = [...new Set(queue.filter((q) => q.status !== 'removed' && q.status !== 'declined').map((q) => q.patientId))]; // مع المحذوفين
    // ملف جديد = سُجّل بهذه الفترة، دخل الدور أو لا. وقائمة الدور تحفظ من حُذف ملفه لاحقاً
    const fresh = new Set(queue.filter((q) => q.kind === 'new').map((q) => q.patientId));
    getPatients().forEach((p) => { const k = p.createdAt?.toDate && dateKey(p.createdAt.toDate()); if (k >= from && k <= to) fresh.add(p.id); });
    const visited = seen.map((id) => byId[id]).filter(Boolean);
    const year = new Date().getFullYear();
    const ageGroup = (p) => { if (!p.birthYear) return null; const a = year - p.birthYear; return a < 13 ? 'أطفال (<13)' : a < 19 ? 'مراهقون (13-18)' : a < 36 ? 'شباب (19-35)' : a < 56 ? 'كبار (36-55)' : 'فوق 55'; };

    box.innerHTML = `
      <div class="kpis">
        <div class="kpi main"><span>صافي الربح</span><b>${fmtMoney(profit)}</b></div>
        <div class="kpi"><span>الوارد</span><b style="color:var(--ok)">${fmtMoney(income)}</b></div>
        <div class="kpi"><span>المصروف</span><b style="color:var(--bad)">${fmtMoney(materials + labCost + otherExp)}</b></div>
      </div>
      <div class="card"><h2>تفصيل الوارد والمصروف</h2>
        <div class="row"><div class="t">الوارد (دفعات المرضى)</div><b style="color:var(--ok)">${fmtMoney(income)}</b></div>
        <div class="row"><div class="t">كلفة المواد</div><b>${fmtMoney(materials)}</b></div>
        <div class="row"><div class="t">كلفة المختبر</div><b>${fmtMoney(labCost)}</b></div>
        <div class="row"><div class="t">مصاريف أخرى (إيجار، راتب...)</div><b>${fmtMoney(otherExp)}</b></div>
        <div class="row"><div class="t"><b>هامش الربح (الصافي)</b></div><b style="color:${profit >= 0 ? 'var(--ok)' : 'var(--bad)'}">${fmtMoney(profit)}</b></div>
        ${kind === 'monthly' ? '<div class="muted">الصافي = الوارد − المواد − المختبر − المصاريف</div>' : ''}</div>
      <div class="card"><h2>المواعيد والمراجعون</h2>
        <div class="row"><div class="t">مواعيد محجوزة</div><b>${appts.filter((a) => a.status !== 'cancelled').length}</b></div>
        <div class="row"><div class="t">مواعيد ملغاة</div><b>${appts.filter((a) => a.status === 'cancelled').length}</b></div>
        <div class="row"><div class="t">مراجعون حضروا (مرضى مختلفون)<small>بلا من أُزيل من الدور أو اعتُذر له</small></div><b>${seen.length}</b></div>
        <div class="row"><div class="t">ملفات جديدة سُجّلت<small>حتى لو لم يدخل صاحبها للطبيب</small></div><b>${fresh.size}</b></div></div>
      <div class="card"><h2>أكثر المناطق زيارة</h2>${bars(top(visited.map((p) => p.area)))}</div>
      <div class="card"><h2>ذكور / إناث</h2>${bars(top(visited.map((p) => p.gender)))}</div>
      <div class="card"><h2>الفئة العمرية</h2>${bars(top(visited.map(ageGroup)))}</div>
      <div class="card"><h2>أكثر الإجراءات تكراراً</h2>${bars(top(procs.map((p) => p.type)))}</div>`;
  };
  load();
  return () => { turn++; };
}
