import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db, auth } from './firebase.js';
import { state, audit } from './session.js';
import { esc, fmtDate, fmtTime } from './format.js';
import { teethSummary } from './teeth.js';
import { modal, toast } from './ui.js';
import { DEMO } from './env.js';

export const DEFAULT_CONSENT = 'أتعهد بتحمل كافة المسؤولية وأوافق على إجراء ما تم الاتفاق عليه مع الطبيب.';

function wrap(ctx, text, maxW) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const w of para.split(' ')) {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
    }
    lines.push(line);
  }
  return lines;
}

// يرسم الإقرار على صفحات canvas (المتصفح يتولى تشكيل العربية) ثم يُحوَّل إلى PDF. النص الطويل يكمل بصفحة جديدة والتوقيع بعد آخر سطر
function renderConsentPages({ patient, procedures, body, signature, when, logo }) {
  const W = 1000, H = 1414, M = 60, END = H - 80, SIG = 230;
  const pages = [];
  let ctx, y, style = [26, false];
  const font = (px, b = false) => { style = [px, b]; ctx.font = `${b ? 'bold ' : ''}${px}px Tahoma, "Segoe UI", Arial, sans-serif`; };
  const page = () => {
    const c = document.createElement('canvas'); c.width = W; c.height = H; pages.push(c);
    const keep = style;
    ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.direction = 'rtl'; ctx.textAlign = 'right';
    y = 90;
    if (pages.length > 1) { ctx.fillStyle = '#555'; font(22); ctx.fillText(`تابع إقرار المريض: ${patient.name} (ملف رقم ${patient.fileNo})`, W - M, y); y += 56; }
    ctx.fillStyle = '#111'; font(...keep);
  };
  const text = (t, lh) => { for (const l of wrap(ctx, t, W - 2 * M)) { if (y > END) page(); ctx.fillText(l, W - M, y); y += lh; } };
  page();
  font(38, true); ctx.fillText(state.settings?.clinicName || 'عيادة الأسنان', W - M, y); y += 46;
  font(24); ctx.fillStyle = '#555'; ctx.fillText('إقرار وموافقة المريض', W - M, y); y += 20;
  if (logo) { const k = Math.min(120 / logo.width, 120 / logo.height); ctx.drawImage(logo, M, 52, logo.width * k, logo.height * k); }
  ctx.strokeStyle = '#ccc'; ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(W - M, y); ctx.stroke(); y += 44;
  ctx.fillStyle = '#111'; font(26);
  text(`المريض: ${patient.name}   (ملف رقم ${patient.fileNo})`, 44); text(`التاريخ: ${fmtDate(when)}   الساعة: ${fmtTime(when)}`, 44);
  y += 10; font(26, true); text('الإجراءات المتفق عليها:', 42); font(25);
  for (const p of procedures) text(`• ${p.type} — ${teethSummary(p.teeth) || 'بدون تحديد سن'}`, 38);
  y += 24; font(26); text(body, 42);
  if (y + 40 + SIG > END) page();
  y = Math.max(y + 40, pages.length > 1 ? 0 : 1000);
  font(24, true); ctx.fillText('توقيع المريض:', W - M, y);
  ctx.drawImage(signature, W - M - 520, y + 15, 480, 200);
  ctx.strokeStyle = '#999'; ctx.strokeRect(W - M - 520, y + 15, 480, 200);
  pages.forEach((c, i) => {
    ctx = c.getContext('2d'); font(18); ctx.fillStyle = '#888'; ctx.textAlign = 'center';
    ctx.fillText('مستند مقفل — لا يمكن تعديله بعد التوقيع' + (pages.length > 1 ? ` — صفحة ${i + 1} من ${pages.length}` : ''), W / 2, H - 30);
  });
  return pages;
}

async function toPdf(pages) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  pages.forEach((c, i) => { if (i) pdf.addPage(); pdf.addImage(c.toDataURL('image/jpeg', 0.75), 'JPEG', 0, 0, 210, 297); });
  return pdf;
}

// واجهة الإقرار: نص جاهز + نص مخصص + توقيع على الشاشة
export function openConsent({ patient, procedures, onSigned }) {
  const template = state.settings?.consentTemplate || DEFAULT_CONSENT;
  modal(`
    <h2>إقرار المريض</h2>
    <div class="card"><b>${esc(patient.name)}</b>
      ${procedures.map((p) => `<div class="muted">• ${esc(p.type)} — ${esc(teethSummary(p.teeth))}</div>`).join('')}</div>
    <div class="card">${esc(template)}</div>
    <label class="f">نص إضافي يكتبه الطبيب (اختياري)
      <textarea id="custom" rows="3" style="width:100%;padding:10px;border-radius:12px;border:1px solid var(--line)"
        placeholder="مثال: تم تبليغك أن هذا السن إذا لم يُغلَّف احتمال أن ينكسر والمسؤولية على المريض"></textarea></label>
    <div class="muted">توقيع المريض:</div>
    <canvas id="sig" width="480" height="200" class="sig"></canvas>
    <div style="display:flex;gap:8px;margin-top:8px">
      <button class="btn ghost" id="clr">مسح التوقيع</button>
      <button class="btn" id="ok" style="flex:1">توقيع وحفظ PDF مقفل</button></div>
    <div class="error" id="err"></div>`, (el, close) => {
    const cv = el.querySelector('#sig'); const g = cv.getContext('2d');
    g.lineWidth = 3; g.lineCap = 'round'; g.strokeStyle = '#000';
    let drawing = false, signed = false;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
    cv.onpointerdown = (e) => { drawing = true; cv.setPointerCapture(e.pointerId); g.beginPath(); g.moveTo(...pos(e)); };
    cv.onpointermove = (e) => { if (!drawing) return; g.lineTo(...pos(e)); g.stroke(); signed = true; };
    cv.onpointerup = () => { drawing = false; cv.dispatchEvent(new Event('input', { bubbles: true })); }; // التوقيع إدخال: لا تغلقه ضغطة خارج النافذة
    el.querySelector('#clr').onclick = () => { g.clearRect(0, 0, cv.width, cv.height); signed = false; };
    el.querySelector('#ok').onclick = async () => {
      if (!signed) return (el.querySelector('#err').textContent = 'يرجى توقيع المريض أولاً.');
      const btn = el.querySelector('#ok'); btn.disabled = true;
      try {
        const custom = el.querySelector('#custom').value.trim();
        const body = template + (custom ? '\n' + custom : '');
        const when = new Date();
        const logo = state.settings?.clinicLogo ? await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = state.settings.clinicLogo; }) : null;
        const pages = renderConsentPages({ patient, procedures, body, signature: cv, when, logo });
        const pdf = await toPdf(pages);
        const pdfData = pdf.output('datauristring');
        const sm = document.createElement('canvas'); sm.width = 420; sm.height = 594 * pages.length;
        pages.forEach((c, i) => sm.getContext('2d').drawImage(c, 0, 594 * i, 420, 594));
        const preview = sm.toDataURL('image/jpeg', 0.6);
        // حد المستند الواحد في Firestore ميغابايت
        if (pdfData.length + preview.length > 1e6) throw new Error('الإقرار طويل جداً. اختصر النص الإضافي.');
        const ref = await addDoc(collection(db, 'consents'), {
          patientId: patient.id, procedureIds: procedures.map((p) => p.id), text: body,
          teeth: procedures.flatMap((p) => p.teeth || []), pdf: pdfData, preview, locked: true,
          signedAt: serverTimestamp(), signedAtISO: when.toISOString(), createdBy: auth.currentUser.uid,
        });
        await audit('sign', 'consents', ref.id);
        toast('تم حفظ الإقرار (PDF مقفل)'); close(); onSigned?.(ref.id);
      } catch (e) { el.querySelector('#err').textContent = 'تعذر الحفظ: ' + (e.message || e.code); btn.disabled = false; }
    };
  });
}

export function viewPdf(consent, print = false) {
  // داخل النسخة التجريبية لا يعمل فتح PDF، فتُعرض صورة معاينة
  if (DEMO) { modal(`<img src="${consent.preview}" style="width:100%;border-radius:8px;background:#fff"><p class="muted">معاينة الإقرار الموقّع (بالنسخة الحقيقية يُحفظ PDF مقفل قابل للطباعة)</p>`); return; }
  fetch(consent.pdf).then((r) => r.blob()).then((b) => {
    const w = window.open(URL.createObjectURL(b), '_blank');
    if (print && w) w.addEventListener('load', () => w.print());
  });
}
