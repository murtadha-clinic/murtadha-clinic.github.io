import { esc, errText, latin } from '../format.js';
import { go } from '../nav.js';
import { backBar } from './common.js';
import { ic } from '../icons.js';
import { DEMO } from '../env.js';
import { confirmDlg, modal, avatar, patientPicker, toast, toastErr, guard, compressLogo, logoMark } from '../ui.js';
import { state, subscribe, isDoctor, setPermission, listReceptionUsers, createReceptionUser, setReceptionActive } from '../session.js';
import { waSettings } from './messages.js';
import { waNumber, keyToDisplay, watchPatients, getTrash } from '../data.js';
import { TRASH_DAYS, daysLeft, deleteSummary, trashPatient, restorePatient, purgePatient } from '../trash.js';
import { db } from '../firebase.js';
import { doc, updateDoc } from 'firebase/firestore';
import { CATEGORIES, runRecurring } from '../accounts.js';
import { exportAll, downloadJson, importAll, getAuditLog } from '../backup.js';
import { fmtDate, fmtTime, fmtMoney } from '../format.js';
import { DEFAULT_CONSENT } from '../consent.js';

const PERMS = [
  ['createAppointment', 'إنشاء موعد جديد', 'عند الإطفاء: «اكتملت حجوزات اليوم، أعطه موعداً آخر»'],
  ['inquiry', 'الاستعلام', 'إظهار/إخفاء صفحة الاستعلام عن الاستقبال'],
  ['newPatients', 'استقبال مرضى جدد', 'تشغيل/إيقاف تسجيل المرضى الجدد'],
  ['showDebtAmount', 'إظهار مبلغ الدين', 'مطفأ: يظهر «عليه مبلغ» فقط بدون الرقم'],
  ['whatsapp', 'واتساب للسكرتير', 'مطفأ: اتصال اعتيادي فقط. مشغّل: مكالمات ورسائل واتساب الأعمال أيضاً'],
  ['recordPayments', 'تسجيل الدفعات', 'يسمح للاستقبال بتسديد المراجع وتقسيمه كشفية + شغل'],
];

// تأكيد الحذف: التنبيهات أولاً، ثم كتابة رقم الملف حتى لا يُحذف مريض بالغلط
async function askDelete(p) {
  const s = await deleteSummary(p.id);
  const warn = [
    s.balance == null ? 'تعذر التأكد من دين هذا المريض.' : s.balance > 0 && `<b>عليه دين ${fmtMoney(s.balance)}.</b> بعد الحذف يختفي من قائمة الديون.`,
    s.inQueue && 'موجود بالدور اليوم.',
    s.appts.length && `عنده ${s.appts.length === 1 ? 'موعد قادم' : `مواعيد قادمة (${s.appts.length})`}، أقربها ${keyToDisplay(s.appts[0])}.`,
    s.labs && `عنده شغل بالمختبر لم يُلبَّس (${s.labs}).`,
  ].filter(Boolean);
  modal(`<h2>حذف سجل ${esc(p.name)}؟</h2>
    ${warn.length ? `<div class="alertbar" role="alert">${ic('alert', 20)}<div>انتبه قبل الحذف:<ul>${warn.map((w) => `<li>${w}</li>`).join('')}</ul></div></div>` : ''}
    <p>يختفي من كل الصفحات عندك وعند الاستقبال. تستطيع استعادته خلال ${TRASH_DAYS} يوم، وبعدها يُمسح نهائياً.</p>
    <label class="f">للتأكيد اكتب رقم ملفه: ${esc(p.fileNo)}<input id="fno" inputmode="numeric" autocomplete="off"></label>
    <div class="btnrow"><button class="btn red" id="ok" disabled>حذف السجل</button><button class="btn ghost" id="no">إلغاء</button></div>`, (el, close) => {
    const ok = el.querySelector('#ok');
    el.querySelector('#fno').oninput = (e) => { ok.disabled = latin(e.target.value).trim() !== String(p.fileNo); };
    ok.onclick = () => guard(ok, async () => { await trashPatient(p.id); close(); toast('حُذف السجل. تجده بقائمة المحذوفين.'); });
    el.querySelector('#no').onclick = close;
  });
}

export function renderControl(root) {
  if (!isDoctor()) { go(''); return; }
  const p = state.settings?.permissions || {};
  const wa = waSettings();
  root.innerHTML = `
    ${backBar('لوحة التحكم')}
    <div class="page">
      <div class="card"><h2>${ic('shield', 20)}هوية العيادة</h2>
        <div class="idrow" id="logobox"></div>
        <label class="f">اسم العيادة<input id="id-clinic" value="${esc(state.settings?.clinicName || '')}"></label>
        <label class="f">اسم الطبيب (يظهر بالتحية ورسائل واتساب)<input id="id-doctor" value="${esc(state.settings?.doctorName || '')}"></label>
        <label class="f">خط العيادة (واتساب الأعمال والاتصال)<input id="id-phone" dir="ltr" inputmode="tel" value="${esc(state.settings?.clinicPhone || '')}"></label>
        <div class="muted" style="margin-bottom:10px">التطبيق لا يختار الشريحة. اجعل شريحة هذا الخط هي الافتراضية للمكالمات من إعدادات كل هاتف.</div>
        <button class="btn" id="id-save">حفظ</button></div>
      <div class="card"><h2>صلاحيات الاستقبال</h2>
        ${PERMS.map(([k, t, s]) => `
          <div class="row"><div class="t">${esc(t)}<small>${esc(s)}</small></div>
            <label class="switch"><input type="checkbox" data-k="${k}" aria-label="${esc(t)}" ${p[k] ? 'checked' : ''}><span></span></label></div>`).join('')}
      </div>
      <div class="card"><h2>واتساب (التذكيرات)</h2>
        <div class="row"><div class="t">تفعيل التذكيرات<small>اختياري</small></div>
          <label class="switch"><input type="checkbox" id="wa-on" aria-label="تفعيل التذكيرات" ${wa.enabled ? 'checked' : ''}><span></span></label></div>
        <label class="f">التنبيه قبل كم يوم<input id="wa-days" type="number" min="0" max="7" value="${wa.daysBefore}"></label>
        <label class="f">نص الرسالة ({doctor} {date} {time})<textarea id="wa-tpl" rows="3" style="width:100%;padding:10px;border-radius:12px;border:1px solid var(--line)">${esc(wa.template)}</textarea></label>
        <button class="btn" id="wa-save">حفظ</button></div>
      <div class="card"><h2>مصاريف ثابتة (تلقائية)</h2>
        <div class="muted">تُضاف كل شهر تلقائياً بيوم تحدده. الأشهر الفائتة تُعوَّض عند فتح التطبيق، ولا تتكرر.</div>
        <div id="rec"></div>
        <div class="grid2" style="margin-top:10px"><label class="f">النوع<select id="rc-c">${Object.entries(CATEGORIES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label class="f">المبلغ<input id="rc-a" type="number" min="1" inputmode="numeric"></label>
          <label class="f">يوم الشهر<input id="rc-d" type="number" min="1" max="28" value="1"></label>
          <label class="f">وصف (اختياري)<input id="rc-l"></label></div>
        <button class="btn" id="rc-add">إضافة مصروف ثابت</button></div>
      <div class="card"><h2>الكشفية</h2><label class="f">مبلغ الكشفية الافتراضي (د.ع)<input id="cf" type="number" min="0" value="${state.settings?.consultFee || 5000}"></label><div class="muted">إذا لم تُسدَّد بالزيارة تظهر علامة حمراء وتنزل بالدين.</div></div>
      <div class="card"><h2>نص إقرار المريض</h2>
        <textarea id="cons" aria-label="نص إقرار المريض" rows="3" style="width:100%;padding:10px;border-radius:12px;border:1px solid var(--line)">${esc(state.settings?.consentTemplate || DEFAULT_CONSENT)}</textarea>
        <button class="btn" id="cons-save" style="margin-top:8px">حفظ</button></div>
      <div class="card"><h2>النسخ الاحتياطي</h2>
        <div class="muted">آخر نسخة: <span id="bk-last"></span></div>
        <label class="f">تذكير كل كم يوم<input id="bk-days" type="number" min="1" max="90" value="${state.settings?.backupEveryDays || 7}"></label>
        <div class="btnrow"><button class="btn" id="bk-export">تنزيل نسخة</button><label class="btn ghost" style="text-align:center">استرجاع من ملف<input type="file" accept=".json" id="bk-import" class="vh"></label></div>
        <div class="muted" id="bk-msg"></div></div>
      <div class="card"><h2>حذف سجل مريض</h2>
        <div class="muted" style="margin-bottom:10px">ابحث عن المريض واضغط على اسمه. يبقى ${TRASH_DAYS} يوم بالمحذوفين، وبعدها يُمسح نهائياً عند فتحك للتطبيق.</div>
        <div id="del"></div>
        <h2 style="margin-top:18px">المحذوفون</h2><div id="trash"></div></div>
      <div class="card"><h2>سجل العمليات</h2><button class="btn ghost" id="al-load">عرض آخر العمليات</button><div id="al"></div></div>
      <div class="card"><h2>حساب الاستقبال</h2>
        <div id="users" class="muted">جارٍ التحميل…</div>
        <div class="row"><div class="t">إغلاق الحساب وتسجيل الخروج<small>يخرج الاستقبال فوراً ولا يدخل حتى تعيد التفعيل</small></div>
          <button class="btn red" id="close">إغلاق</button>
          <button class="btn green" id="open">تفعيل</button></div>
        <details style="margin-top:12px"><summary>إضافة حساب استقبال</summary>
          <form id="nu" style="margin-top:12px">
            <label class="f">الاسم<input name="name" required></label>
            <label class="f">الإيميل<input name="email" type="email" dir="ltr" required></label>
            <label class="f">كلمة المرور<input name="password" type="password" dir="ltr" minlength="6" required></label>
            <div class="error" id="err"></div>
            <button class="btn">إنشاء الحساب</button>
          </form></details>
      </div>
    </div>`;
  root.querySelector('#back').onclick = () => (go(''));

  root.querySelectorAll('input[data-k]').forEach((i) => {
    i.onchange = async () => {
      i.disabled = true;
      try { await setPermission(i.dataset.k, i.checked); } catch (e) { i.checked = !i.checked; toastErr(errText(e)); }
      i.disabled = false;
    };
  });

  const on = (id, fn) => (root.querySelector(id).onclick = (e) => guard(e.currentTarget, fn));
  on('#wa-save', async () => {
    await updateDoc(doc(db, 'settings', 'app'), { whatsapp: { enabled: root.querySelector('#wa-on').checked, daysBefore: Number(root.querySelector('#wa-days').value) || 0, template: root.querySelector('#wa-tpl').value } });
    toast('تم الحفظ');
  });

  const drawRec = () => {
    const list = state.settings?.recurringExpenses || [];
    root.querySelector('#rec').innerHTML = list.map((r) => `<div class="row"><div class="t">${CATEGORIES[r.category] || r.category} ${esc(r.label || '')}<small>يوم ${r.dayOfMonth} من كل شهر</small></div><b>${Number(r.amount).toLocaleString('en-US')}</b><button class="btn ghost" data-rm="${r.id}">حذف</button></div>`).join('');
    root.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => guard(b, async () => {
      if (await confirmDlg('إيقاف هذا المصروف الثابت؟ (ما أُضيف سابقاً يبقى)')) await updateDoc(doc(db, 'settings', 'app'), { recurringExpenses: list.filter((r) => r.id !== b.dataset.rm) });
    })));
  };
  const drawLogo = () => {
    const has = state.settings?.clinicLogo;
    root.querySelector('#logobox').innerHTML = `<div id="logoprev">${logoMark(72, state.settings)}</div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <label class="btn ghost" style="cursor:pointer">${ic('image', 18)} ${has ? 'تغيير الشعار' : 'إضافة شعار'}<input type="file" accept="image/*" id="logo-in" class="vh"></label>
        ${has ? '<button class="btn ghost" id="logo-rm" style="color:var(--bad)">إزالة الشعار</button>' : ''}</div>`;
    root.querySelector('#logo-in').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { await updateDoc(doc(db, 'settings', 'app'), { clinicLogo: await compressLogo(f) }); toast('تمت إضافة الشعار'); } catch (er) { toastErr(errText(er)); }
    };
    if (has) on('#logo-rm', async () => {
      if (await confirmDlg('إزالة شعار العيادة؟')) { await updateDoc(doc(db, 'settings', 'app'), { clinicLogo: null }); toast('أُزيل الشعار'); }
    });
  };
  // الصفحة لا تُعاد رسمها عند تغيّر الإعدادات (حتى لا يضيع ما يُكتب)، فنحدّث هنا ما يُعرض فقط
  const sync = () => {
    if (!state.settings) return;
    drawRec(); drawLogo();
    root.querySelector('#bk-last').textContent = state.settings.lastBackupAt ? fmtDate(state.settings.lastBackupAt) : 'لا يوجد';
    root.querySelectorAll('input[data-k]').forEach((i) => { if (!i.disabled) i.checked = !!state.settings.permissions?.[i.dataset.k]; });
  };
  sync();
  on('#rc-add', async () => {
    const amount = Math.round(Number(root.querySelector('#rc-a').value));
    if (!(amount > 0)) return toastErr('أدخل المبلغ');
    const now = new Date();
    const item = { id: 'r' + Date.now(), category: root.querySelector('#rc-c').value, amount, dayOfMonth: Number(root.querySelector('#rc-d').value) || 1,
      label: root.querySelector('#rc-l').value.trim(), startYm: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}` };
    await updateDoc(doc(db, 'settings', 'app'), { recurringExpenses: [...(state.settings?.recurringExpenses || []), item] });
    root.querySelector('#rc-a').value = root.querySelector('#rc-l').value = '';
    toast('أُضيف المصروف الثابت');
    await runRecurring([item]);
  });
  on('#id-save', async () => {
    const clinicName = root.querySelector('#id-clinic').value.trim(), doctorName = root.querySelector('#id-doctor').value.trim();
    if (!clinicName || !doctorName) return toastErr('اكتب اسم العيادة واسم الطبيب');
    const clinicPhone = latin(root.querySelector('#id-phone').value).trim();
    if (clinicPhone && !/^9647\d{9}$/.test(waNumber(clinicPhone))) return toastErr('خط العيادة غير صحيح. مثال: 07701234567');
    await updateDoc(doc(db, 'settings', 'app'), { clinicName, doctorName, clinicPhone });
    await updateDoc(doc(db, 'users', state.user.uid), { name: doctorName });
    toast('تم حفظ الهوية');
  });
  root.querySelector('#cf').onchange = (e) => updateDoc(doc(db, 'settings', 'app'), { consultFee: Number(e.target.value) || 5000 });
  on('#cons-save', async () => { await updateDoc(doc(db, 'settings', 'app'), { consentTemplate: root.querySelector('#cons').value.trim() }); toast('تم الحفظ'); });

  root.querySelector('#bk-days').onchange = (e) => updateDoc(doc(db, 'settings', 'app'), { backupEveryDays: Number(e.target.value) || 7 });
  root.querySelector('#bk-export').onclick = async () => {
    if (DEMO) return toast('التنزيل غير متاح بالنسخة التجريبية');
    const msg = root.querySelector('#bk-msg'); msg.textContent = 'جارٍ تجهيز النسخة…';
    try { const data = await exportAll(); downloadJson(data, 'clinic-backup-' + new Date().toISOString().slice(0, 10) + '.json'); msg.textContent = 'تم التنزيل (' + data.docs.length + ' سجل).'; }
    catch (e) { msg.textContent = errText(e); }
  };
  root.querySelector('#bk-import').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (!await confirmDlg('الاسترجاع يكتب فوق البيانات الحالية. المتابعة؟')) return;
    const msg = root.querySelector('#bk-msg');
    try {
      const r = await importAll(JSON.parse(await f.text()), { onProgress: (i, n) => (msg.textContent = i + ' / ' + n) });
      msg.textContent = 'تم: ' + r.ok + ' سجل، تخطّي ' + r.skipped + ' (محمي ضد التعديل).';
    } catch (er) { msg.textContent = errText(er); }
  };
  on('#al-load', async () => {
    const list = await getAuditLog();
    root.querySelector('#al').innerHTML = list.map((a) => `<div class="row"><div class="t">${esc(a.action)} · ${esc(a.entity)}<small>${a.at ? fmtDate(a.at) + ' ' + fmtTime(a.at) : ''} ${a.after != null ? '· ' + esc(String(typeof a.after === 'object' ? JSON.stringify(a.after) : a.after)) : ''}</small></div></div>`).join('') || '<div class="muted">فارغ</div>';
  });

  const loadUsers = async () => {
    const box = root.querySelector('#users');
    try {
      const us = await listReceptionUsers();
      box.innerHTML = us.length
        ? us.map((u) => `<div class="row"><div class="t">${esc(u.name)}<small dir="ltr">${esc(u.email)}</small></div>
            <span class="badge ${u.active ? 'ok' : 'off'}">${u.active ? 'مفعّل' : 'مغلق'}</span></div>`).join('')
        : 'لا يوجد حساب استقبال بعد.';
    } catch (e) { box.textContent = errText(e); }
  };
  loadUsers();

  const toggle = (active) => async () => {
    if (!active && !await confirmDlg('إغلاق حساب الاستقبال وإخراجه الآن؟')) return;
    try { await setReceptionActive(active); loadUsers(); } catch (e) { toastErr(errText(e)); }
  };
  root.querySelector('#close').onclick = toggle(false);
  root.querySelector('#open').onclick = toggle(true);

  const f = root.querySelector('#nu');
  f.onsubmit = (e) => { e.preventDefault(); guard(f.querySelector('.btn'), async () => {
    try {
      await createReceptionUser({ name: f.querySelector('[name=name]').value.trim(), email: f.querySelector('[name=email]').value.trim(), password: f.querySelector('[name=password]').value });
      f.reset(); root.querySelector('#err').textContent = ''; loadUsers();
    } catch (err) { root.querySelector('#err').textContent = errText(err); }
  }); };
  const unPick = patientPicker(root.querySelector('#del'), async (pt) => {
    await askDelete(pt);
    const i = root.querySelector('#del input'); i.value = ''; i.oninput();
  }, { focus: false });
  const drawTrash = () => {
    const list = getTrash().sort((a, b) => daysLeft(a) - daysLeft(b)), box = root.querySelector('#trash');
    box.innerHTML = list.map((x) => `<div class="row" style="flex-wrap:wrap">${avatar(x, 36)}<div class="t">${esc(x.name)}<small>ملف ${esc(x.fileNo)} · ${daysLeft(x) ? `باقي ${daysLeft(x)} يوم` : 'يُمسح عند الفتح القادم'}</small></div>
      <button class="btn green" data-back="${esc(x.id)}">استعادة</button><button class="btn ghost" data-purge="${esc(x.id)}" style="color:var(--bad)">حذف نهائي</button></div>`).join('') || '<div class="muted">لا يوجد محذوفون.</div>';
    const act = (sel, fn) => box.querySelectorAll(sel).forEach((b) => (b.onclick = () => guard(b, () => fn(list.find((x) => x.id === (b.dataset.back || b.dataset.purge))))));
    act('[data-back]', async (x) => { await restorePatient(x.id); toast('رجع سجل ' + x.name); });
    act('[data-purge]', async (x) => {
      if (await confirmDlg(`حذف ${x.name} نهائياً الآن؟ لا يمكن استعادته بعدها.`)) { await purgePatient(x.id); toast('حُذف نهائياً'); }
    });
  };
  const unPat = watchPatients(drawTrash);
  drawTrash();
  const unSync = subscribe(sync);
  return () => { unSync(); unPick(); unPat(); };
}
