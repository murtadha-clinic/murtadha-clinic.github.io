// يشغّل وحدات التطبيق الحقيقية ضد محاكي Firebase (يحتاج Java 25+):
// npx firebase-tools emulators:exec --project demo-clinic --only auth,firestore "node test/rules.test.mjs"
import { createServer } from 'vite';
import { connectAuthEmulator, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, collection, query, where } from 'firebase/firestore';

for (const k of ['API_KEY', 'AUTH_DOMAIN', 'APP_ID']) process.env['VITE_FIREBASE_' + k] = 'x';
process.env.VITE_FIREBASE_PROJECT_ID = 'demo-clinic';
const vite = await createServer({ configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
const load = (f) => vite.ssrLoadModule('/src/' + f);
const { auth, db } = await load('firebase.js');
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
connectFirestoreEmulator(db, '127.0.0.1', 8085);
const S = await load('session.js'), D = await load('data.js'), F = await load('finance.js'), A = await load('accounts.js'), B = await load('backup.js'), L = await load('lab.js');

let bad = 0;
const report = (ok, name, x = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', name, x); };
const ok = async (name, fn) => { try { const v = await fn(); report(true, name); return v; } catch (e) { report(false, name, e.code || e.message); } };
const no = async (name, fn) => { try { await fn(); report(false, name, '(سُمح به!)'); } catch (e) { report(e.code === 'permission-denied', name, e.code === 'permission-denied' ? '' : e.message); } };
const eq = (name, a, b) => report(a === b, name, a === b ? '' : `${a} != ${b}`);
const P = 'secret123', as = (who) => signInWithEmailAndPassword(auth, who + '@t.co', P);
const ref = (p) => doc(db, ...p.split('/'));
const perm = async (k, v) => { await as('doc'); await updateDoc(ref('settings/app'), { ['permissions.' + k]: v }); await as('rec'); };
const uid = () => auth.currentUser.uid;

// التهيئة والحسابات
await ok('تهيئة العيادة', () => S.firstSetup({ email: 'doc@t.co', password: P, doctorName: 'د', clinicName: 'ع' }));
const docUid = uid();
await createUserWithEmailAndPassword(auth, 'thief@t.co', P);
await no('غريب: تهيئة ثانية', () => S.completeSetupForCurrentUser({ doctorName: 'x', clinicName: 'x' }));
await no('غريب: يسجل نفسه طبيباً', () => setDoc(ref('users/' + uid()), { role: 'doctor', active: true }));
await no('غريب: يسجل نفسه استقبالاً', () => setDoc(ref('users/' + uid()), { role: 'reception', active: true }));
await no('غريب: يقرأ المرضى', () => getDocs(collection(db, 'patients')));
await createUserWithEmailAndPassword(auth, 'rec@t.co', P);
const recUid = uid();
await as('doc');
await ok('الطبيب ينشئ ملف الاستقبال', () => setDoc(ref('users/' + recUid), { role: 'reception', name: 'س', active: true }));

// عمل الاستقبال اليومي
await as('rec');
const p = await ok('استقبال: مريض جديد مع أمراض معدية', () => D.createPatient({ name: 'علي', area: 'x', chronicAlert: true }, { conditions: [], infectious: ['HIV'] }));
await ok('استقبال: إضافة للدور', () => D.addToQueue(p));
await ok('استقبال: موعد', () => D.createAppointment({ patientId: p.id, patientName: 'علي', date: D.todayKey(), time: '10:00' }));
await no('استقبال: قراءة التاريخ الطبي', () => getDoc(ref(`patients/${p.id}/private/medical`)));
await no('استقبال: الكتابة فوق التاريخ الطبي', () => setDoc(ref(`patients/${p.id}/private/medical`), { infectious: [] }));
await perm('showDebtAmount', false);
await no('استقبال: قراءة الدين (مطفأ)', () => getDoc(ref(`patients/${p.id}/finance/balance`)));
await no('استقبال: يسجل دفعة (مطفأ)', () => F.receivePayment({ patientId: p.id, total: 1000 }));
await no('استقبال: يمسح علامة الدين', () => updateDoc(ref('patients/' + p.id), { owes: true }));
for (const c of ['payments', 'procedures', 'expenses', 'labOrders', 'media', 'consents', 'auditLog', 'users', 'visits']) await no('استقبال: قراءة ' + c, () => getDocs(collection(db, c)));
await no('استقبال: تغيير الصلاحيات', () => updateDoc(ref('settings/app'), { 'permissions.recordPayments': true }));
await no('استقبال: يرقّي نفسه', () => updateDoc(ref('users/' + recUid), { role: 'doctor' }));
await no('استقبال: حذف مريض', () => deleteDoc(ref('patients/' + p.id)));

// عمل الطبيب والحساب
await as('doc');
const pr = await ok('طبيب: إضافة عمل', () => F.addProcedure({ patientId: p.id, teeth: [], type: 'حشوة', agreedCost: 30000 }));
await ok('طبيب: مباشرة العمل', () => F.startProcedure(pr));
eq('الدين 30000', await F.getPatientDebt(p.id), 30000);
await ok('طبيب: دفعة 10000', () => F.recordPayment({ patientId: p.id, procedureId: pr, amount: 10000 }));
await ok('طبيب: كشفية غير مسددة', () => F.chargeUnpaidConsult(p.id));
eq('الدين 25000', await F.getPatientDebt(p.id), 25000);
await ok('طبيب: حذف واسترجاع عمل', async () => { await F.deleteProcedure(pr); await F.restoreProcedure(pr); });
eq('الدين بعد الاسترجاع', await F.getPatientDebt(p.id), 25000);
await ok('طبيب: عمل مختبر', () => L.createLabOrder({ patientId: p.id, patientName: 'علي', workType: 'تاج', cost: 5 }));
await ok('طبيب: مصروف ثابت', () => A.runRecurring([{ id: 'a', category: 'rent', amount: 9, dayOfMonth: 1, startYm: D.todayKey().slice(0, 7) }]));
await ok('طبيب: تقارير', async () => { const t = D.todayKey(); await Promise.all([A.getPaymentsRange(t, t), A.getExpensesRange(t, t), A.getLabRange(t, t), A.getProceduresRange(t, t), A.getQueueRange(t, t)]); });
const pay = (await getDocs(collection(db, 'payments'))).docs[0];
await no('طبيب: تعديل دفعة', () => updateDoc(pay.ref, { amount: 1 }));
await no('طبيب: حذف دفعة', () => deleteDoc(pay.ref));

// تعديل الملف والرقم الخاص
await ok('طبيب: تعديل الملف ورقم خاص', () => D.updatePatient({ ...p, whatsapp: '', phone: '' }, { name: 'علي حسن', whatsapp: '0770', phone: '' }, '0780'));
eq('الموعد أخذ الرقم الجديد', (await D.getAppointments(D.todayKey()))[0].phone, '0770');
await ok('طبيب: إخفاء الرقم', () => D.updatePatient({ ...p, whatsapp: '0770', phone: '' }, { name: 'علي حسن', whatsapp: '', phone: '' }, '0770'));
eq('الرقم انشال من الموعد', (await D.getAppointments(D.todayKey()))[0].phone, '');
eq('الطبيب يرى الرقم الخاص', await D.getPrivatePhone(p.id), '0770');

await ok('طبيب: جلسة جذر', () => F.setSession(pr, 2, { date: D.todayKey(), note: 'x' }));
eq('الجلسة لا تغيّر الدين', await F.getPatientDebt(p.id), 25000);

// مراجع مدين
await as('rec');
const ap = (await D.getAppointments(D.todayKey()))[0];
await ok('استقبال: تبليغ الطبيب بالتذكير', () => D.setAppointment(ap.id, { doctorNotify: true }));
await no('استقبال: قراءة الرقم الخاص', () => D.getPrivatePhone(p.id));
await no('استقبال: كتابة الرقم الخاص', () => setDoc(ref(`patients/${p.id}/private/contact`), { phone: '1' }));
await no('استقبال: إدخال مدين بدون موافقة', () => D.addToQueue({ ...p, owes: true }));
const qid = await ok('استقبال: طلب موافقة', () => D.addToQueue(p, 'walkin', { requestApproval: true }));
await no('استقبال: يوافق بنفسه', () => D.setQueueStatus(qid, 'waiting'));
await as('doc');
eq('الطبيب يستلم طلب التذكير', await new Promise((r) => D.watchDoctorReminders((l) => l.length && r(l.length))), 1);
await ok('طبيب: موافقة', () => D.decideQueue(qid, true));

// تسجيل الدفعات من الاستقبال
await perm('recordPayments', true);
await ok('استقبال: تسديد مقسّم (مفعّل)', () => F.receivePayment({ patientId: p.id, total: 25000, consult: 5000 }));
await ok('استقبال: «وصل» لموعد دوري ثم التراجع عنه', async () => {
  const get = async () => (await D.getAppointments(D.todayKey())).find((x) => x.patientId === p.id);
  S.state.settings = { permissions: { createAppointment: true } }; // can() تقرأ الجلسة، والفحص لا يشغّلها
  const next = await D.arriveAppointment({ ...await get(), type: 'scheduled', recurrence: '1' });
  const a = await get();
  if (a.status !== 'arrived' || !next || !a.nextId) throw new Error('لم يُسجَّل الوصول');
  await D.undoArrival(a);
  if ((await get()).status !== 'booked' || (await D.getAppointment(a.nextId)).status !== 'cancelled') throw new Error('لم يتراجع');
});
await no('استقبال: دفعة باسم الطبيب', () => addDoc(collection(db, 'payments'), { patientId: p.id, amount: 5, recordedBy: docUid }));
await as('doc');
eq('الدين صفر', await F.getPatientDebt(p.id), 0);
eq('علامة المدين مطفأة', (await getDoc(ref('patients/' + p.id))).data().owes, false);

// حذف سجل مريض واستعادته ومسحه نهائياً بنفس القواعد
const X = await load('trash.js');
const v = await D.createPatient({ name: 'للحذف', phone: '0799' }, { infectious: ['x'] }), at = (path) => getDoc(ref(path)).then((d) => d.data());
await D.createAppointment({ patientId: v.id, patientName: 'للحذف', phone: '0799', date: D.todayKey(), time: '11:00' }); await D.addToQueue(v);
const vp = await F.addProcedure({ patientId: v.id, teeth: [], type: 'حشوة', notes: 'سر', agreedCost: 8000 }); await F.startProcedure(vp); await F.recordPayment({ patientId: v.id, procedureId: vp, amount: 3000 }); await F.chargeUnpaidConsult(v.id);
await L.createLabOrder({ patientId: v.id, patientName: 'للحذف', workType: 'تاج', cost: 7 }); await setDoc(ref('media/m1'), { patientId: v.id, url: 'x' }); await setDoc(ref('consents/c1'), { patientId: v.id, text: 'x' });
await ok('طبيب: ملخص قبل الحذف', async () => { const s = await X.deleteSummary(v.id); if (s.balance !== 10000 || s.appts.length !== 1 || !s.inQueue || s.labs !== 1) throw new Error(JSON.stringify(s)); });
await ok('طبيب: حذف سجل', () => X.trashPatient(v.id));
eq('الموعد اختفى', (await D.getAppointments(D.todayKey())).some((a) => a.patientId === v.id), false);
await ok('طبيب: لا يُمسح قبل 14 يوماً', () => X.purgeExpired()); eq('الاسم باقٍ', (await at('patients/' + v.id)).name, 'للحذف');
await ok('طبيب: استعادة', () => X.restorePatient(v.id)); eq('الموعد رجع', (await D.getAppointments(D.todayKey())).some((a) => a.patientId === v.id), true);
await X.trashPatient(v.id); await updateDoc(ref('patients/' + v.id), { deletedAt: new Date(Date.now() - 15 * 86400000) });
await as('rec'); await no('استقبال: مسح نهائي', () => X.purgePatient(v.id)); await as('doc');
await ok('طبيب: مسح تلقائي بعد 14 يوماً', () => X.purgeExpired());
eq('بقي رقم الملف فقط', JSON.stringify(Object.entries(await at('patients/' + v.id)).sort()), JSON.stringify(Object.entries({ fileNo: v.fileNo, owes: false, trashed: true, purged: true }).sort()));
eq('التاريخ الطبي والصور والرصيد انمسحت', [await at(`patients/${v.id}/private/medical`), await at('media/m1'), await at(`patients/${v.id}/finance/balance`)].every((x) => x === undefined), true);
eq('الدفعة والإقرار باقيان', (await getDocs(query(collection(db, 'payments'), where('patientId', '==', v.id)))).size + (await getDocs(query(collection(db, 'consents'), where('patientId', '==', v.id)))).size, 2);

// الصلاحيات المطفأة وإغلاق الحساب
await perm('newPatients', false);
await no('استقبال: مريض جديد (مطفأ)', () => D.createPatient({ name: 'x' }));
await perm('createAppointment', false);
await no('استقبال: موعد (مطفأ)', () => D.createAppointment({ patientId: p.id, date: D.todayKey() }));
await as('doc');
const dump = await ok('طبيب: نسخة احتياطية', () => B.exportAll());
const r = await ok('طبيب: استرجاع', () => B.importAll(dump));
console.log('restore', r);
await ok('طبيب: إغلاق حساب الاستقبال', () => S.setReceptionActive(false));
await as('rec');
await no('استقبال مغلق: قراءة المرضى', () => getDocs(collection(db, 'patients')));
await no('استقبال مغلق: يعيد تفعيل نفسه', () => updateDoc(ref('users/' + recUid), { active: true }));
await signOut(auth);
await ok('نسيت كلمة السر', () => S.resetPassword('doc@t.co'));
await no('بدون دخول: قراءة المرضى', () => getDocs(collection(db, 'patients')));

console.log(bad ? `\n${bad} فشل` : '\nكل الفحوص نجحت');
process.exit(bad ? 1 : 0);
