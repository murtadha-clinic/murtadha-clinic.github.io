// وحدات التطبيق الحقيقية على القاعدة الوهمية (بلا Java ولا إنترنت): node test/app.test.mjs
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ configFile: 'vite.demo.config.js', mode: 'demo', server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
const load = (f) => vite.ssrLoadModule('/src/' + f);
const { auth, db } = await load('firebase.js');
const { signInWithEmailAndPassword } = await vite.ssrLoadModule('/src/demo/mock-auth.js');
const { doc, getDoc, setDoc } = await vite.ssrLoadModule('/src/demo/mock-firestore.js');
const { fmt12 } = await load('format.js'), F = await load('finance.js'), W = await load('worklog.js');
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
assert.equal(x.type, 'RCT'); assert.equal(x.status, 'started'); assert.equal(x.sessions[0].note, 'ج1');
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

console.log('كل الفحوص نجحت');
process.exit(0);
