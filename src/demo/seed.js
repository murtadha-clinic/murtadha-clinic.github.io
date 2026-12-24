// بيانات وهمية للنسخة التجريبية (تواريخ نسبية لليوم)
const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayOff = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const k = (n) => key(dayOff(n));
const at = (n, h = 10, m = 0) => { const d = dayOff(n); d.setHours(h, m, 0, 0); return d; };

export function buildSeed() {
  const rows = [];
  const put = (path, data) => rows.push([path, data]);
  const ym = k(0).slice(0, 7);

  put('settings/app', {
    initialized: true, clinicName: 'عيادة د. أحمد لطب الأسنان', doctorName: 'أحمد', clinicPhone: '07800000000',
    permissions: { createAppointment: true, inquiry: true, newPatients: true, showDebtAmount: true, recordPayments: false },
    whatsapp: { enabled: true, daysBefore: 1 }, consultFee: 5000, lastBackupAt: new Date().toISOString(), backupEveryDays: 7,
    recurringExpenses: [
      { id: 'r1', category: 'rent', amount: 500000, dayOfMonth: 1, label: 'إيجار العيادة', startYm: ym },
      { id: 'r2', category: 'salary', amount: 300000, dayOfMonth: 1, label: 'راتب السكرتير', startYm: ym },
    ],
  });
  put('users/doc1', { role: 'doctor', name: 'د. أحمد', email: 'doctor@demo.com', active: true });
  put('users/rec1', { role: 'reception', name: 'السكرتير', email: 'reception@demo.com', active: true });
  put('counters/patients', { next: 8 });

  const P = [
    ['1', 'أحمد كاظم الجبوري', 'الكرادة', 'ذكر', 1988, '07701234567', ''],
    ['2', 'زينب حسين علي', 'المنصور', 'أنثى', 1995, '07712345678', '07812345678'],
    ['3', 'مصطفى عدنان الحسناوي', 'الأعظمية', 'ذكر', 1975, '07723456789', ''],
    ['4', 'سارة محمد رضا', 'زيونة', 'أنثى', 2015, '07734567890', ''],
    ['5', 'علي حيدر الساعدي', 'الكاظمية', 'ذكر', 1990, '07745678901', ''],
    ['6', 'نور الهدى جاسم', 'الدورة', 'أنثى', 1982, '07756789012', ''],
    ['7', 'حسن عبد الله الربيعي', 'الكرادة', 'ذكر', 2001, '07767890123', ''],
    ['8', 'مريم يوسف الخزرجي', 'المنصور', 'أنثى', 1968, '07778901234', ''],
  ];
  const chronic = { 2: ['سكري'], 8: ['ضغط', 'أمراض قلب'] };
  const owes = { 3: 150000, 5: 25000 };
  const complaints = { 1: 'ألم بالضرس', 2: 'تنظيف', 3: 'تاج مكسور', 4: 'نخر بالأسنان', 5: 'حشوة', 6: 'ألم عند الأكل', 7: 'تقويم', 8: 'طقم' };
  P.forEach(([id, name, area, gender, by, wa, ph]) => {
    put(`patients/${id}`, {
      name, area, gender, birthYear: by, birthDate: null, whatsapp: wa, phone: ph, fileNo: Number(id),
      chiefComplaint: complaints[id], photoUrl: null, owes: !!owes[id], chronicAlert: !!chronic[id],
      intake: { conditions: chronic[id] || [] }, createdAt: at(-30 + Number(id) * 3), createdBy: 'rec1',
      pendingWork: id === '2' ? 'حشوة الضرس العلوي الأيسر 6 — الجلسة القادمة' : '',
    });
    put(`patients/${id}/finance/balance`, { balance: owes[id] || 0 });
  });
  put('patients/3/private/medical', { conditions: [], infectious: ['التهاب كبد B'], notes: 'تحت المتابعة' });
  put('patients/2/private/medical', { conditions: ['سكري'], infectious: [], notes: '' });

  // إجراءات
  const pr = (id, pid, teeth, type, cost, status, charged, paid, daysAgo, notes = '') =>
    put(`procedures/${id}`, { patientId: pid, teeth, type, notes, complication: id === 'pr7' ? 'انكسار إبرة بالقناة الإنسية' : '', agreedCost: cost, charged, paid, status, createdAt: at(-daysAgo), createdBy: 'doc1',
      ...(status !== 'planned' ? { startedAt: at(-daysAgo) } : {}), ...(status === 'done' ? { finishedAt: at(-daysAgo) } : {}) });
  const T = (arch, side, n, primary = false) => ({ arch, side, n, primary });
  pr('pr1', '1', [T('lower', 'right', 6)], 'حشوة', 60000, 'done', 60000, 60000, 5);
  pr('pr2', '3', [T('upper', 'right', 6)], 'تاج', 200000, 'started', 200000, 50000, 9);
  pr('pr3', '5', [T('upper', 'left', 3)], 'حشوة', 25000, 'done', 25000, 0, 1);
  pr('pr4', '2', [T('upper', 'left', 6)], 'حشوة', 50000, 'planned', 0, 0, 2);
  pr('pr5', '8', [T('upper', 'left', 1), T('upper', 'right', 1)], 'طقم أسنان', 450000, 'done', 450000, 450000, 25);
  pr('pr6', '4', [T('lower', 'left', 3, true)], 'حشوة', 20000, 'done', 20000, 20000, 12);
  pr('pr7', '6', [T('lower', 'left', 7)], 'سحب عصب', 120000, 'done', 120000, 120000, 3);

  // دفعات (آخر أيام)
  const pay = (id, pid, amount, daysAgo, kind = 'work', method = 'cash', rc = '', procedureId = null) =>
    put(`payments/${id}`, { patientId: pid, procedureId, amount, method, receiptNo: rc, kind, date: k(-daysAgo), recordedBy: 'doc1', createdAt: at(-daysAgo, 12) });
  pay('pa1', '1', 60000, 5, 'work', 'cash', '', 'pr1'); pay('pa2', '1', 5000, 5, 'consult');
  pay('pa3', '3', 50000, 9, 'work', 'electronic', '88213', 'pr2'); pay('pa4', '3', 5000, 9, 'consult');
  pay('pa5', '8', 450000, 24, 'work', 'cash', '', 'pr5');
  pay('pa6', '4', 20000, 12, 'work', 'cash', '', 'pr6'); pay('pa7', '4', 5000, 12, 'consult');
  pay('pa8', '6', 120000, 3, 'work', 'cash', '', 'pr7'); pay('pa9', '6', 5000, 3, 'consult');
  pay('pa10', '2', 5000, 7, 'consult'); pay('pa11', '7', 40000, 2, 'work'); pay('pa12', '7', 5000, 2, 'consult');
  pay('pa13', '5', 5000, 1, 'consult');

  // زيارة اليوم: كشفية أحمد مدفوعة
  put(`visits/1_${k(0)}`, { patientId: '1', date: k(0), consultPaid: true, consultAmount: 5000 });
  pay('pa14', '1', 5000, 0, 'consult');

  // الدور اليوم
  const q = (id, pid, name, no, status, extra = {}) =>
    put(`queue/${id}`, { patientId: pid, patientName: name, fileNo: no, date: k(0), arrivedAt: at(0, 9, Number(no) * 4), priority: 0,
      status, needsDoctorApproval: status === 'blocked', kind: 'appointment', chiefComplaint: complaints[pid], createdBy: 'rec1', ...extra });
  q('q1', '1', P[0][1], 1, 'in');
  q('q2', '2', P[1][1], 2, 'waiting');
  q('q3', '6', P[5][1], 6, 'waiting', { priority: 1, kind: 'walkin' });
  q('q4', '5', P[4][1], 5, 'blocked');
  // سجلات زيارات سابقة للتقارير
  [['q5', '3', 9], ['q6', '8', 24], ['q7', '4', 12], ['q8', '7', 2]].forEach(([id, pid, d]) =>
    put(`queue/${id}`, { patientId: pid, patientName: P[Number(pid) - 1][1], fileNo: Number(pid), date: k(-d), arrivedAt: at(-d, 10), priority: 0, status: 'done', kind: pid === '7' ? 'new' : 'appointment', chiefComplaint: '', createdBy: 'rec1' }));

  // مواعيد
  const ap = (id, pid, name, phone, date, time, status = 'booked', type = 'confirmed', rec = null) =>
    put(`appointments/${id}`, { patientId: pid, patientName: name, phone, date, time, type, recurrence: rec, note: '', status, createdAt: at(-3), createdBy: 'rec1' });
  ap('a1', '1', P[0][1], P[0][5], k(0), '09:30', 'arrived');
  ap('a2', '2', P[1][1], P[1][5], k(0), '10:30');
  ap('a3', '7', P[6][1], P[6][5], k(0), '12:00', 'booked', 'scheduled', '1');
  ap('a4', '4', P[3][1], P[3][5], k(1), '10:00');
  ap('a5', '3', P[2][1], P[2][5], k(1), '11:30');
  ap('a6', '6', P[5][1], P[5][5], k(2), '09:00');

  // المختبر
  const lab = (id, pid, type, labName, cost, stages) =>
    put(`labOrders/${id}`, { patientId: pid, patientName: P[Number(pid) - 1][1], procedureId: null, workType: type, labName, cost, notes: '', teeth: [], stages: { sentAt: null, receivedAt: null, fittedAt: null, ...stages }, createdAt: at(-30), createdBy: 'doc1' });
  lab('l1', '3', 'تاج', 'مختبر النور', 60000, { sentAt: k(-9) });
  lab('l2', '8', 'طقم أسنان', 'مختبر الرافدين', 150000, { sentAt: k(-24), receivedAt: k(-18), fittedAt: k(-17) });
  lab('l3', '7', 'ابلاينس', 'مختبر النور', 250000, { sentAt: k(-20) });
  lab('l4', '2', 'تاج', 'مختبر الرافدين', 55000, {});

  // مصاريف
  const ex = (id, category, amount, daysAgo, auto = false, note = '', label = '') =>
    put(`expenses/${id}`, { category, amount, date: k(-daysAgo), auto, note, label, createdAt: at(-daysAgo) });
  ex('e1', 'materials', 120000, 6, false, 'مواد حشو'); ex('e2', 'electricity', 45000, 4); ex('e3', 'materials', 80000, 1, false, 'قفازات وكمامات');
  put(`expenses/rec-r1-${ym}`, { category: 'rent', amount: 500000, date: `${ym}-01`, auto: true, note: 'تلقائي', label: 'إيجار العيادة', createdAt: at(-5) });
  put(`expenses/rec-r2-${ym}`, { category: 'salary', amount: 300000, date: `${ym}-01`, auto: true, note: 'تلقائي', label: 'راتب السكرتير', createdAt: at(-5) });
  return rows;
}
