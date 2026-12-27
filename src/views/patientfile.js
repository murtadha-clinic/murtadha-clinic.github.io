import { collection, addDoc, onSnapshot, query, where, serverTimestamp } from 'firebase/firestore';
import { ic } from '../icons.js';
import { go, back, currentPath } from '../nav.js';
import { db, auth } from '../firebase.js';
import { esc, fmtMoney, fmtDate, parseMoney } from '../format.js';
import { isDoctor, state } from '../session.js';
import { watchPatients, getPatients, watchFinance, getPrivatePhone, setOpeningDebt, keyToDisplay, todayKey, loadFail } from '../data.js';
import { watchProcedures, watchPayments, watchVisit, receivePayment, consultAsk, consultDue, reversePayment } from '../finance.js';
import { watchLabOrders, STAGES, stageOf } from '../lab.js';
import { avatar, compressImage, modal, toast, guard, promptDlg, confirmDlg } from '../ui.js';
import { teethSummary } from '../teeth.js';
import { getMedical, PROTOCOL } from './medical.js';
import { viewPdf } from '../consent.js';
import { openPatientEdit } from './patientedit.js';
import { typeName } from '../ptypes.js';
import { openReceive } from './receive.js';
import { offerNext } from './booking.js';
import { backBar, knownRows, balanceText, contactBtns, bookBtn } from './common.js';
import { renderPatientInfo } from './patients.js';
import { syncWorkLog } from '../worklog.js';

const KIND = { photo: 'صورة', xray: 'أشعة', 'lab-report': 'تحليل' };

export function renderPatientFile(root, id) {
  if (!isDoctor()) return renderPatientInfo(root, id);
  // fin وmed وprivPhone: undefined = لم يُحمَّل، null = تعذر التحميل
  const S = { procs: [], pays: [], labs: [], media: [], consents: [], visit: null, bad: {} };
  let dead = false;
  const patient = () => getPatients().find((x) => x.id === id);

  const draw = () => {
    if (dead) return;
    const p = patient();
    if (!p) { root.innerHTML = backBar('ملف المريض') + '<div class="page muted">جارٍ التحميل…</div>'; root.querySelector('#back').onclick = () => back('patients'); return; }
    const age = p.birthYear ? new Date().getFullYear() - p.birthYear : '';
    const pending = S.procs.filter((x) => x.status === 'planned');
    const consult = S.visit?.consultPaid
      ? `<span class="consult-ok">${ic('check', 15)} الكشفية ${fmtMoney(S.visit.consultAmount)}</span>`
      : `<button class="consult-bad" id="consult">${ic('alert', 14)} ${S.visit?.consultAmount && S.visit.consultDebt ? 'الكشفية مسددة جزئياً، الباقي ' + fmtMoney(S.visit.consultDebt) : 'لم يتم تسديد الكشفية'}</button>`;
    const gone = new Set(S.pays.map((x) => x.reverses).filter(Boolean));
    const pays = S.pays.filter((x) => !x.reverses);
    root.innerHTML = backBar(p.name) + `<div class="page">
      <div class="card" style="display:flex;flex-wrap:wrap;gap:14px;align-items:center">${avatar(p, 76)}
        <div class="t" style="flex:1 1 190px;min-width:0"><h2 style="margin:0">${esc(p.name)}</h2>
          <div class="muted">ملف ${p.fileNo} · ${esc(p.gender || '')} ${age ? '· ' + age + ' سنة' : ''} · ${esc(p.area || '')}${p.landmark ? ' · قرب ' + esc(p.landmark) : ''}${p.job ? ' · الوظيفة: ' + esc(p.job) : ''}</div>
          <div class="muted"><span dir="ltr" style="display:inline-block">${esc(p.whatsapp || '')}</span>${p.phone && p.phone !== p.whatsapp ? ' · <span dir="ltr" style="display:inline-block">' + esc(p.phone) + '</span>' : ''}</div>
          ${S.privPhone ? `<div class="muted">${ic('shield', 15)} رقم خاص بالطبيب: <span dir="ltr" style="display:inline-block">${esc(S.privPhone)}</span></div>`
            : p.phonePrivate ? `<div class="muted">${ic('shield', 15)} يريد إعطاء رقمه للطبيب فقط. سجّله من «تعديل الملف».</div>` : ''}
          ${contactBtns(p)}
          <div class="acts">${bookBtn(id)}<button class="btn ghost" id="editp">${ic('pen', 17)} تعديل الملف</button></div></div>
        <div style="text-align:center"><div class="muted" style="font-size:12px">${esc(state.settings?.doctorName || 'الطبيب')}</div>${consult}</div></div>
      ${S.med === null ? `<div class="alertbar">${ic('alert', 20)}<span>تعذر تحميل التاريخ الطبي. قد توجد أمراض معدية أو حساسية لا تظهر هنا. افتح «التاريخ الطبي» أو أعد فتح الملف قبل العمل.</span></div>` : ''}
      ${S.med?.infectious?.length ? `<div class="alertbar">${ic('alert', 20)}<div>تنبيه: يلزم اتخاذ إجراءات خاصة<ul>${PROTOCOL.map((x) => `<li>${x}</li>`).join('')}</ul></div></div>` : ''}
      ${p.chronicAlert ? `<div class="alertbar amber">${ic('pulse', 20)}<span>أمراض مزمنة: ${esc((p.intake?.conditions || S.med?.conditions || []).join('، ') || 'راجع التاريخ الطبي')}</span></div>` : ''}
      ${p.owes ? `<div class="alertbar">${ic('wallet', 20)}<span>عليه مبلغ: ${balanceText(S.fin)}</span></div>` : ''}
      <div class="btnrow"><button class="btn" id="work">${ic('tooth', 22)} شغل الأسنان</button><button class="btn red" id="med">${ic('heart', 22)} التاريخ الطبي</button></div>
      ${knownRows(p) ? `<div class="card"><h2>${ic('users', 20)}أشخاص معروفون لدينا</h2>${knownRows(p)}</div>` : ''}
      <div class="card"><h2>الشكوى المبدئية</h2><div>${esc(p.chiefComplaint || '—')}</div></div>
      <div class="card"><h2>الأعمال المؤجلة (ما لم يُنجز)</h2>
        ${p.pendingWork ? `<div>${esc(p.pendingWork)}</div>` : ''}
        ${pending.map((x) => `<div class="row"><div class="t">${typeName(x.type)}<small>${esc(teethSummary(x.teeth))}</small></div><span class="badge warn">مخطط</span></div>`).join('')}
        ${S.bad.procs ? '<div class="muted">تعذر تحميل الأعمال.</div>' : !p.pendingWork && !pending.length ? '<div class="muted">لا يوجد.</div>' : ''}</div>
      <div class="card"><h2>المختبر</h2>${S.labs.length ? S.labs.map((o) => `
        <div class="row" style="align-items:flex-start"><div class="t"><b>${esc(o.workType)}</b> ${o.labName ? '· ' + esc(o.labName) : ''}
          <small>${STAGES.map(([k, t]) => `<span class="dot ${o.stages?.[k] ? 'on' : ''}"></span>${t}${o.stages?.[k] ? ': ' + keyToDisplay(o.stages[k]) : ''}`).join('<br>')}</small></div>
          <span class="badge ${stageOf(o) === 3 ? 'ok' : 'warn'}">${['لم تُرسل', 'عند المختبر', 'جاهز', 'مُلبَّس'][stageOf(o)]}</span></div>`).join('')
        : `<div class="muted">${S.bad.labs ? 'تعذر تحميل أعمال المختبر.' : 'لا يوجد عمل مخبري.'}</div>`}</div>
      <div class="card"><h2>الدفعات</h2>${pays.length ? pays.slice(0, 8).map((x) => `<div class="row"><div class="t">${keyToDisplay(x.date)}
          <small>${x.kind === 'consult' ? 'كشفية' : 'عمل'} · ${x.method === 'cash' ? 'نقدي' : 'إلكتروني ' + esc(x.receiptNo)}</small></div>${gone.has(x.id) ? `<s class="muted">${fmtMoney(x.amount)}</s><span class="badge off">ملغاة</span>`
          : `<b>${fmtMoney(x.amount)}</b><button class="btn ghost" data-rev="${x.id}">إلغاء</button>`}</div>`).join('')
        : `<div class="muted">${S.bad.pays ? 'تعذر تحميل الدفعات.' : 'لا توجد دفعات.'}</div>`}
        <div class="row"><button class="btn green" id="recv">${ic('cash', 19)} تسديد</button></div>
        <div class="row"><div class="t">الدين الحالي</div><b>${balanceText(S.fin)}</b><button class="btn ghost" id="debt">تعديل</button></div></div>
      <div class="card"><h2>الإقرارات الموقّعة</h2>${S.consents.length ? S.consents.map((c) => `<div class="row"><div class="t">${fmtDate(c.signedAtISO)}
        <small>${esc(teethSummary(c.teeth))}</small></div><button class="btn ghost" data-pdf="${c.id}">عرض</button><button class="btn ghost" data-print="${c.id}">طباعة</button></div>`).join('')
        : `<div class="muted">${S.bad.consents ? 'تعذر تحميل الإقرارات.' : 'لا يوجد.'}</div>`}</div>
      <div class="card"><h2>الصور والأشعة والتحاليل</h2>
        <div style="display:flex;gap:8px;margin-bottom:10px">${Object.entries(KIND).map(([k, t]) =>
          `<label class="upl">${ic('camera', 18)} ${t}<input type="file" accept="image/*" ${k === 'photo' ? 'capture' : ''} class="vh" data-kind="${k}"></label>`).join('')}</div>
        <div class="thumbs">${S.media.map((m) => `<img src="${m.url}" data-media="${m.id}" alt="${KIND[m.kind]}">`).join('')}</div>
        ${S.media.length ? '' : `<div class="muted">${S.bad.media ? 'تعذر تحميل الصور.' : 'لا يوجد.'}</div>`}</div></div>`;

    root.querySelector('#back').onclick = () => back(currentPath().endsWith('/debts') ? 'accounts/debts' : 'patients');
    root.querySelector('#editp').onclick = (e) => guard(e.currentTarget, async () => {
      S.privPhone ??= await getPrivatePhone(id); // لا نفتح التعديل بدونه: الحفظ يمسحه
      if (!dead) openPatientEdit(p, S.privPhone, (v) => { S.privPhone = v; draw(); });
    });
    root.querySelector('#work').onclick = () => (go('work/' + id));
    root.querySelector('#med').onclick = () => (go('medical/' + id));
    root.querySelector('#recv').onclick = (e) => guard(e.currentTarget, () => openReceive({ patient: p, onDone: () => offerNext(id) }));
    root.querySelector('#debt').onclick = (e) => guard(e.currentTarget, async () => {
      const v = await promptDlg('مبلغ الدين الحالي بالدينار (0 لإلغاء الدين):', S.fin?.balance >= 0 ? String(S.fin.balance) : '', parseMoney, 'اكتب المبلغ بالأرقام فقط، مثل 25000');
      if (v === null) return;
      await setOpeningDebt(id, v); toast('تم التحديث');
    });
    root.querySelectorAll('[data-rev]').forEach((b) => (b.onclick = () => guard(b, async () => {
      const x = S.pays.find((y) => y.id === b.dataset.rev);
      if (!await confirmDlg(`إلغاء دفعة ${fmtMoney(x.amount)} بتاريخ ${keyToDisplay(x.date)}؟ تُحذف من الوارد، ويرجع على المريض ما كانت قد سدّدته من دينه. لا يمكن التراجع، لكن تستطيع تسجيل الدفعة من جديد.`)) return;
      await reversePayment(x); toast('أُلغيت الدفعة');
    })));
    root.querySelector('#consult')?.addEventListener('click', (ev) => guard(ev.currentTarget, async () => { const ask = consultAsk(await consultDue(id)); modal(`<h2>تسجيل الكشفية</h2>
      <button class="btn block" data-v>${fmtMoney(ask)}</button>
      <div style="display:flex;gap:8px;margin-top:8px"><input id="o" type="number" class="search" placeholder="مبلغ آخر" aria-label="مبلغ آخر" style="margin:0"><button class="btn" id="og">أخرى</button></div>
      <p class="muted">إذا لم تُسدَّد تبقى علامة التنبيه الحمراء، ولا تمنع العمل.</p>`, (el, close) => {
      const save = (e, v) => guard(e.currentTarget, async () => {
        const due = await receivePayment({ patientId: id, total: v, consult: v });
        close(); toast(due.old ? 'سُدّدت كشفية سابقة كانت عليه ديناً' : 'سُجّلت الكشفية', 4000);
      });
      el.querySelector('[data-v]').onclick = (e) => save(e, ask);
      el.querySelector('#og').onclick = (e) => save(e, Number(el.querySelector('#o').value));
    }); }));
    root.querySelectorAll('[data-pdf],[data-print]').forEach((b) => (b.onclick = () => {
      const c = S.consents.find((x) => x.id === (b.dataset.pdf || b.dataset.print));
      viewPdf(c, !!b.dataset.print);
    }));
    root.querySelectorAll('input[data-kind]').forEach((i) => (i.onchange = async () => {
      const file = i.files[0]; if (!file) return;
      const url = await compressImage(file, 1280, 0.6);
      await addDoc(collection(db, 'media'), { patientId: id, kind: i.dataset.kind, url, teeth: [], createdAt: serverTimestamp(), createdBy: auth.currentUser.uid });
      toast('تم الحفظ');
    }));
    root.querySelectorAll('[data-media]').forEach((im) => (im.onclick = () => {
      const m = S.media.find((x) => x.id === im.dataset.media);
      modal(`<img src="${m.url}" style="width:100%;border-radius:12px"><p class="muted">${KIND[m.kind]}</p>`);
    }));
  };

  const subs = [
    watchPatients(draw),
    watchProcedures(id, (l, bad) => { S.bad.procs = bad; if (!bad) S.procs = l.filter((x) => !x.deleted); draw(); if (!bad) syncWorkLog(id); }),
    watchPayments(id, (l, bad) => { S.bad.pays = bad; if (!bad) S.pays = l; draw(); }),
    watchLabOrders((l, bad) => { S.bad.labs = bad; if (!bad) S.labs = l; draw(); }, id),
    watchVisit(id, (v) => { S.visit = v; draw(); }),
    watchFinance(id, (f) => { S.fin = f; draw(); }),
    onSnapshot(query(collection(db, 'media'), where('patientId', '==', id)), (s) => {
      S.bad.media = false; S.media = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds ?? 9e9) - (a.createdAt?.seconds ?? 9e9)); draw();
    }, () => { S.bad.media = true; draw(); loadFail(); }),
    onSnapshot(query(collection(db, 'consents'), where('patientId', '==', id)), (s) => {
      S.consents = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.signedAtISO || '').localeCompare(a.signedAtISO || '')); draw();
    }, () => { S.bad.consents = true; draw(); loadFail(); }),
  ];
  getMedical(id).then((m) => { S.med = m; draw(); });
  getPrivatePhone(id).catch(() => null).then((v) => { S.privPhone = v; draw(); });
  draw();
  return () => { dead = true; subs.forEach((u) => u()); };
}
