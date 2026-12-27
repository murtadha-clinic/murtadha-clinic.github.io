// وحدات التطبيق الحقيقية على القاعدة الوهمية (بلا Java ولا إنترنت): node test/app.test.mjs
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ configFile: 'vite.demo.config.js', mode: 'demo', server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
const load = (f) => vite.ssrLoadModule('/src/' + f);
const { auth, db } = await load('firebase.js');
const { signInWithEmailAndPassword } = await vite.ssrLoadModule('/src/demo/mock-auth.js');
const { doc, getDoc, getDocs, setDoc, collection, query, where } = await vite.ssrLoadModule('/src/demo/mock-firestore.js');
const { fmt12, parseMoney } = await load('format.js'), F = await load('finance.js'), W = await load('worklog.js');
await signInWithEmailAndPassword(auth, 'doctor@demo.com');

assert.deepEqual(['00:05', '09:30', '12:00', '23:55', '', undefined].map(fmt12), ['12:05 ص', '9:30 ص', '12:00 م', '11:55 م', '', '']);

// نسخة الاستقبال: العمل موجود، ولا يتسرّب إليها مبلغ ولا كمبلكيشن
const log = async (pid) => (await getDoc(doc(db, 'patients', pid))).data().workLog;
const id = await F.addProcedure({ patientId: '7', teeth: [], type: 'حشوة جذر RCT', notes: 'ملاحظة', complication: 'سر', agreedCost: 98765 });
await F.startProcedure(id);
await F.setSession(id, 1, { date: '2026-12-01', note: 'ج1' });
await W.syncWorkLog('7');
const [x] = await log('7');
assert.deepEqual(Object.keys(x), ['date', 'notes', 'sessions', 'status', 'teeth', 'type']);
assert.equal(x.type, '1RCT'); assert.equal(x.status, 'started'); assert.equal(x.sessions[0].note, 'ج1');
assert.ok(!/سر|98765/.test(JSON.stringify(x)));
await F.deleteProcedure(id); await W.syncWorkLog('7');
assert.deepEqual(await log('7'), []);

// الأعمال القديمة
await setDoc(doc(db, 'patients', '6'), { name: 'x' });
await W.backfillWorkLog();
assert.equal((await log('6')).length, 1);
assert.ok(!JSON.stringify(await log('6')).includes('إبرة'));

// البحث بأخطاء إملائية والتكرار
const D = await load('data.js');
const add = (id, name, phone = '') => setDoc(doc(db, 'patients', id), { name, phone, fileNo: Number(id), owes: false });
await add('101', 'جعغر صادق مهدي', '07901112233'); await add('102', 'حسن فلاح كريم'); await add('103', 'عبدالله نوري');
await new Promise((r) => { D.watchPatients((l) => l.some((p) => p.id === '103') && r()); });
const near = (q) => D.nearPatients(q).map((p) => p.id), find = (q) => D.searchPatients(q).map((p) => p.id);
assert.ok(!find('جعفر').includes('101')); assert.ok(near('جعفر').includes('101')); assert.ok(near('جعفر صادق').includes('101'));
assert.ok(near('حسين فلاح').includes('102'));
assert.ok(near('07901112333').includes('101')); assert.ok(near('07901121233').includes('101')); assert.ok(find('٠٧٩٠١١١٢٢٣٣').includes('101'));
assert.ok(find('عبد الله نوري').includes('103'));
assert.deepEqual(near('قيصر'), []); assert.deepEqual(near(''), []);
const dup = (...a) => D.likelyDuplicates(...a).map((p) => p.id);
assert.deepEqual(dup('جعفر صادق مهدي', []), ['101']); assert.deepEqual(dup('جعفر صادق عباس', []), []);
assert.deepEqual(dup('شخص آخر', ['+964 790 111 2233']), ['101']); assert.deepEqual(dup('', ['']), []);

// آخر دفعة
assert.equal(await F.lastPaymentDate('102'), '');
await F.recordPayment({ patientId: '102', amount: 1000 });
assert.equal(await F.lastPaymentDate('102'), D.todayKey());

// المبالغ والهواتف والتواريخ المكتوبة باليد
assert.deepEqual(['25,000', '٢٥٠٠٠', '25000 د.ع', '0', '', '25 الف', '-5', null].map(parseMoney), [25000, 25000, 25000, 0, null, null, null, null]);
assert.deepEqual(['07701234567', '7701234567', '+964 770 123 4567', '009647701234567', '96407701234567', '٠٧٧٠١٢٣٤٥٦٧'].map(D.waNumber), Array(6).fill('9647701234567'));
assert.equal(D.parseDisplayDate('٢٥/١١/٢٠٢٦'), '2026-11-25');
assert.deepEqual([D.addMonths('2026-01-31', 1), D.addMonths('2026-11-30', 3), D.addMonths('2026-12-05', 1)], ['2026-02-28', '2027-02-28', '2027-01-05']);
await assert.rejects(D.setOpeningDebt('102', NaN));

// المتبقي على كل عمل: التسديد العام يُحسب على الأقدم أولاً، والدين السابق لا يُحسب تسديداً
const pr = [{ id: 'new', charged: 100, paid: 0 }, { id: 'x', charged: 90, deleted: true }, { id: 'old', charged: 50, paid: 10 }];
assert.deepEqual(F.leftByProc(pr, 140), { old: 40, new: 100 });
assert.deepEqual(F.leftByProc(pr, 70), { old: 0, new: 70 });
assert.deepEqual(F.leftByProc(pr, 500), { old: 40, new: 100 });
assert.deepEqual(F.leftByProc(pr, -20), { old: 0, new: 0 });
assert.deepEqual(F.leftByProc(pr, undefined), { old: 40, new: 100 });

// كشفية قديمة مسجّلة ديناً: تسديدها ينزّل الدين، وإلغاء الدفعة يرجّعه مرة واحدة فقط
const get = async (...p) => (await getDoc(doc(db, ...p))).data(), bal = async (pid) => (await get('patients', pid, 'finance', 'balance')).balance;
const pays = async (pid) => (await getDocs(query(collection(db, 'payments'), where('patientId', '==', pid)))).docs.map((d) => ({ id: d.id, ...d.data() }));
const yest = D.addDays(D.todayKey(), -1);
await setDoc(doc(db, 'visits', '101_' + yest), { patientId: '101', date: yest, consultPaid: false, consultDebt: 5000 });
await D.setOpeningDebt('101', 12000);
assert.ok((await F.receivePayment({ patientId: '101', total: 7000, consult: 5000 })).old);
assert.equal(await bal('101'), 5000);
assert.equal((await get('visits', '101_' + yest)).consultPaid, true);
const cons = (await pays('101')).find((p) => p.kind === 'consult'), work = (await pays('101')).find((p) => p.kind === 'work');
await F.reversePayment(cons);
assert.equal(await bal('101'), 10000); assert.equal((await get('visits', '101_' + yest)).consultDebt, 5000);
await F.reversePayment(work);
assert.equal(await bal('101'), 12000);
await assert.rejects(F.reversePayment(cons)); assert.equal(await bal('101'), 12000);
assert.deepEqual(F.livePayments(await pays('101')), []);
assert.equal(await F.lastPaymentDate('101'), '');

// كشفية اليوم بلا دين سابق: لا تمس الدين. وبعد «انتهى» تنزل ديناً ثم يُسدَّد
await F.receivePayment({ patientId: '103', total: 5000, consult: 5000 });
assert.equal((await get('visits', F.visitId('103'))).consultPaid, true); assert.equal((await get('patients', '103', 'finance', 'balance'))?.balance ?? 0, 0);
await F.chargeUnpaidConsult('102'); const owed = await bal('102');
await F.receivePayment({ patientId: '102', total: F.consultFee(), consult: F.consultFee() });
assert.equal(await bal('102'), owed - Math.min(F.consultFee(), Math.max(0, owed)));

// دفعة على عمل ثم إلغاؤها
const w = await F.addProcedure({ patientId: '103', teeth: [], type: 'قلع', agreedCost: 30000 });
await F.startProcedure(w); await F.recordPayment({ patientId: '103', procedureId: w, amount: 10000 });
assert.equal(await bal('103'), 20000);
await F.reversePayment((await pays('103')).find((p) => p.procedureId === w));
assert.equal(await bal('103'), 30000); assert.equal((await get('procedures', w)).paid, 0);

// عدّاد قديم بعد الاسترجاع: لا يُكتب فوق ملف موجود
await setDoc(doc(db, 'counters', 'patients'), { next: 100 });
assert.equal((await D.createPatient({ name: 'جديد' })).id, '104');
assert.equal((await get('patients', '101')).name, 'جعغر صادق مهدي');

// الموعد الدوري: «وصل» يحجز القادم
(await load('session.js')).state.profile = { role: 'doctor' };
await setDoc(doc(db, 'appointments', 'rec1'), { patientId: '101', patientName: 'س', date: '2026-01-31', time: '10:00', type: 'scheduled', recurrence: '1', status: 'booked' });
assert.equal((await D.arriveAppointment({ id: 'rec1', ...(await get('appointments', 'rec1')) })).date, '2026-02-28');
assert.equal((await get('appointments', 'rec1')).status, 'arrived');
const [nx] = await D.getAppointments('2026-02-28');
assert.equal(nx.status, 'booked'); assert.equal(nx.recurrence, '1'); assert.equal(nx.time, '10:00');

// التواصل: واتساب الأعمال حصراً على الهاتف، والاستقبال اتصال فقط ولا ينفتح له واتساب
const U = await load('ui.js'), C = await load('views/common.js'), { state } = await load('session.js');
const url = (ua, touch = 5) => U.chatUrl('0770 123 4567', 'هلا; #1&', ua, touch), q = 'send?phone=9647701234567&text=' + encodeURIComponent('هلا; #1&');
assert.equal(url('Linux; Android 15'), `intent://${q}#Intent;scheme=whatsapp;package=com.whatsapp.w4b;end`);
assert.equal(url('iPhone'), 'whatsapp-smb://' + q); assert.equal(url('Macintosh'), 'whatsapp-smb://' + q); assert.equal(url('Macintosh', 0), 'https://web.whatsapp.com/' + q);
const btns = (role, p) => { state.profile = { role }; return C.contactBtns({ id: '9', ...p }); };
assert.match(btns('doctor', { phone: '٠٧٧٠ ١' }), /tel:07701"[^]*data-chat="9"/); assert.match(btns('doctor', { phonePrivate: true }), /data-call="9"[^]*data-chat/);
assert.ok(!/data-chat|واتساب/.test(btns('reception', { whatsapp: '0770' }))); assert.match(btns('reception', { whatsapp: '0770' }), /tel:0770/);
assert.equal(btns('reception', { phonePrivate: true }), ''); assert.equal(btns('doctor', {}), '');
state.profile = { role: 'reception' }; assert.equal(await U.openChat('0770', 'x'), false);
const keep = state.settings; state.settings = { permissions: { whatsapp: true } }; // الطبيب سمح للاستقبال
assert.match(btns('reception', { whatsapp: '0770' }), /data-chat="9"/); assert.equal(btns('reception', { phonePrivate: true }), ''); state.settings = keep;

// أقرب موعد: يتجاوز الملغى والفائت
const ap = (id, date, status, time = '10:00') => setDoc(doc(db, 'appointments', id), { patientId: '102', date, time, status });
assert.equal(await D.nextAppointment('102'), undefined);
await ap('n1', yest, 'booked'); await ap('n2', D.addDays(D.todayKey(), 1), 'cancelled'); await ap('n3', D.addDays(D.todayKey(), 9), 'booked'); await ap('n4', D.addDays(D.todayKey(), 3), 'booked');
assert.equal((await D.nextAppointment('102')).id, 'n4');

// التقويم: الشهر يحسب مواعيده فقط، والخميس عطلة، والموعد الدوري لا يقع عليه
state.profile = { role: 'doctor' };
const month = (ym) => new Promise((r) => { const un = D.watchMonth(ym, (l) => { r(l.map((a) => a.id)); setTimeout(() => un?.()); }); });
await ap('m1', '2031-01-31', 'booked'); await ap('m2', '2031-02-01', 'booked'); await ap('m3', '2031-02-28', 'booked', '09:00'); await ap('m4', '2031-03-01', 'booked');
assert.deepEqual(await month('2031-02'), ['m3', 'm2']);
assert.deepEqual(['2026-12-30', '2026-12-31', '2027-01-01'].map(D.isOff), [false, true, false]);
await setDoc(doc(db, 'appointments', 'rec2'), { patientId: '101', patientName: 'س', date: '2026-11-30', time: '10:00', type: 'scheduled', recurrence: '1', status: 'booked' });
assert.equal((await D.arriveAppointment({ id: 'rec2', ...(await get('appointments', 'rec2')), date: '2026-10-31', recurrence: '2' })).date, '2026-12-30');

const P = await load('ptypes.js'), B = await load('views/booking.js');
assert.deepEqual(['RCT', 'حشوة جذر RCT', '1RCT', 'قلع'].map(P.renamed), ['1RCT', '1RCT', '1RCT', 'قلع']);
assert.deepEqual(P.DEFAULT_TYPES.filter((t) => !P.needsNext(t.name)).map((t) => t.id), ['extract', 'crown', 'bridge', 'denture', 'aligner', 'ortho', 'whiten', 'consult']);
assert.deepEqual([B.suggestTime([], '16:00'), B.suggestTime(['10:00', '16:30'], '09:00'), B.suggestTime(['23:50'], '09:00')], ['16:00', '17:00', '23:55']);

// حذف سجل مريض: يختفي ويرجع كاملاً، ولا يُمسح قبل 14 يوماً، وبعد المسح لا يبقى اسمه ولا رقمه وتبقى المبالغ
const X = await load('trash.js'), { _dump } = await vite.ssrLoadModule('/src/demo/mock-firestore.js');
const wait = () => new Promise((r) => setTimeout(r, 20)), all = (c) => getDocs(query(collection(db, c), where('patientId', '==', '3'))).then((s) => s.docs.map((d) => d.data()));
const has3 = (l) => l.some((p) => p.id === '3'), ago = (n) => setDoc(doc(db, 'patients', '3'), { deletedAt: new Date(Date.now() - n * 86400000) }, { merge: true });
await setDoc(doc(db, 'appointments', 't1'), { patientId: '3', patientName: 'مصطفى عدنان', phone: '07723456789', date: D.addDays(D.todayKey(), 2), time: '10:00', status: 'booked' });
await setDoc(doc(db, 'appointments', 't2'), { patientId: '3', patientName: 'مصطفى عدنان', phone: '07723456789', date: yest, time: '10:00', status: 'arrived' });
await setDoc(doc(db, 'media', 't3'), { patientId: '3', url: 'x' });
await setDoc(doc(db, 'patients', '3', 'private', 'contact'), { phone: '0770' });
const before = await get('patients', '3'), sum = await X.deleteSummary('3'), pays3 = await all('payments'), day2 = () => D.getAppointments(D.addDays(D.todayKey(), 2)).then((l) => l.filter((a) => a.patientId === '3').length);
assert.ok(sum.balance > 0); assert.ok(sum.appts.length >= 1);
await X.trashPatient('3'); await wait();
assert.ok(!has3(D.getPatients())); assert.ok(has3(D.getTrash())); assert.equal(await day2(), 0); assert.deepEqual(D.searchPatients('مصطفى عدنان'), []);
await ago(13.9); await X.purgeExpired(); await wait(); assert.ok(has3(D.getTrash()));
await X.restorePatient('3'); await wait();
assert.ok(has3(D.getPatients())); assert.ok(await day2()); assert.equal((await get('patients', '3')).name, before.name);
await ago(20); await X.purgeExpired(); await X.purgePatient('3'); assert.equal((await get('patients', '3')).name, before.name); // غير محذوف: لا يُمسح أبداً
await X.trashPatient('3'); await ago(14.1); await X.purgeExpired(); await wait();
assert.ok(!has3(D.getTrash()) && !has3(D.getPatients()));
assert.deepEqual(await get('patients', '3'), { fileNo: 3, owes: false, trashed: true, purged: true });
assert.ok(!/مصطفى عدنان|07723456789/.test(_dump())); assert.deepEqual(await all('payments'), pays3);
assert.deepEqual([(await all('media')).length, (await all('visits')).length, await get('patients', '3', 'private', 'contact'), await get('patients', '3', 'finance', 'balance')], [0, 0, undefined, undefined]);
assert.deepEqual((await all('appointments')).filter((a) => a.date >= D.todayKey()), []); assert.ok((await all('procedures')).length);
await assert.rejects(X.restorePatient('3'));

// كشفية اليوم لا تتكرر، والكشفية المسجّلة ديناً تُسدَّد على أجزاء ويبقى الباقي ظاهراً
await assert.rejects(F.receivePayment({ patientId: '103', total: 5000, consult: 5000 }), /مسددة/);
assert.equal((await pays('103')).filter((p) => p.kind === 'consult').length, 1); assert.equal((await F.consultDue('103')).paid, true);
await add('105', 'كشفية جزئية'); const V5 = () => get('visits', F.visitId('105')).then((v) => [v.consultPaid, v.consultAmount, v.consultDebt]), part = (n) => F.receivePayment({ patientId: '105', total: n, consult: n });
assert.equal(await F.unpaidConsult('105'), 5000); await F.chargeUnpaidConsult('105'); assert.equal(await F.unpaidConsult('105'), 0);
await part(2000); assert.deepEqual(await V5(), [false, 2000, 3000]); assert.equal(await bal('105'), 3000); assert.equal(F.consultAsk(await F.consultDue('105')), 3000);
await part(3000); assert.deepEqual(await V5(), [true, 5000, 0]); assert.equal(await bal('105'), 0); await assert.rejects(part(1000));
await F.reversePayment((await pays('105')).find((p) => p.amount === 2000)); assert.deepEqual(await V5(), [false, 3000, 2000]); assert.equal(await bal('105'), 2000);
await part(2000); assert.deepEqual(await V5(), [true, 5000, 0]);
// الدين سُدّد من غير الكشفية: لا يبقى باقٍ وهمي
await add('106', 'سدد عام'); await F.chargeUnpaidConsult('106'); await F.receivePayment({ patientId: '106', total: 4000 }); await F.receivePayment({ patientId: '106', total: 1000, consult: 1000 });
assert.equal((await get('visits', F.visitId('106'))).consultPaid, true); assert.equal(await bal('106'), 0);

// الرقم الخاص لا يُحفظ بالبيانات العامة
const priv = await D.createPatient({ name: 'رقمه خاص', phone: '07701234567', whatsapp: '07701234567', phonePrivate: true });
assert.deepEqual([priv.phone, priv.whatsapp], ['', '']); assert.ok(!JSON.stringify(await get('patients', priv.id)).includes('0770'));

// التحقق من الميلاد والهاتف
const y0 = new Date().getFullYear();
assert.deepEqual([`1/1/${y0 + 1}`, `1/1/${y0 - 130}`, '31/2/2000', '25/11/1990', D.keyToDisplay(D.todayKey())].map((x) => !!D.parseBirth(x)), [false, false, false, true, true]);
assert.deepEqual(['07701234567', '٠٧٧٠١٢٣٤٥٦٧', '7701234567', '+964 770 123 4567', '+90 532 123 4567', '0066212345678', '017123456', ''].map(D.okPhone), Array(8).fill(true));
assert.deepEqual(['123', '0770123456', '077012345678', 'abc', '+964770', '+12'].map(D.okPhone), Array(6).fill(false));

// كلفة المختبر: تاريخ واحد بكل الشاشات. والمراحل بالتسلسل
const L = await load('lab.js'), ts = (d) => ({ toDate: () => new Date(d + 'T10:00') });
assert.deepEqual([{ stages: { sentAt: '2026-12-02' }, createdAt: ts('2026-11-26') }, { stages: {}, createdAt: ts('2026-11-26') }, {}].map(L.labDate), ['2026-12-02', '2026-11-26', D.todayKey()]);
const lo = { stages: { sentAt: '2026-01-05', receivedAt: '2026-01-10', fittedAt: null } };
assert.deepEqual([['sentAt', '2026-01-09'], ['receivedAt', '2026-01-05'], ['fittedAt', '2026-01-12']].map(([k, d]) => L.stageError(lo, k, d)), ['', '', '']);
assert.deepEqual([['sentAt', '2026-01-11'], ['receivedAt', '2026-01-04'], ['fittedAt', '2026-01-09'], ['fittedAt', D.addDays(D.todayKey(), 1)]].map(([k, d]) => !!L.stageError(lo, k, d)), Array(4).fill(true));

// الموعد الدوري لا يقع على وقت محجوز، و«تراجع» عن «وصل» يلغي ما حجزه، والموعد غير المسجّل يرتبط بالملف
await ap('busy', '2032-02-10', 'booked'); await ap('busy2', '2032-02-10', 'booked', '10:30'); await ap('free', '2032-02-10', 'cancelled', '11:00');
await setDoc(doc(db, 'appointments', 'rec3'), { patientId: null, patientName: 'غير مسجل', phone: '1', date: '2032-01-10', time: '10:00', type: 'scheduled', recurrence: '1', status: 'booked' });
const r3 = await D.arriveAppointment({ id: 'rec3', ...(await get('appointments', 'rec3')), patientId: '105', patientName: 'كشفية جزئية', phone: '' });
assert.deepEqual([r3.date, r3.time, r3.moved], ['2032-02-10', '11:00', true]);
const g3 = await get('appointments', 'rec3'); assert.deepEqual([g3.status, g3.patientId, g3.patientName, g3.phone], ['arrived', '105', 'كشفية جزئية', '']);
await D.undoArrival({ id: 'rec3', ...g3 }); assert.equal((await get('appointments', 'rec3')).status, 'booked'); assert.equal((await get('appointments', g3.nextId)).status, 'cancelled');
// مواعيد المريض القادمة ومنها اليوم
await setDoc(doc(db, 'appointments', 'td'), { patientId: '106', date: D.todayKey(), time: '00:00', status: 'booked' });
assert.deepEqual((await D.upcoming('106', D.todayKey())).map((a) => a.id), ['td']);

console.log('كل الفحوص نجحت');
process.exit(0);
