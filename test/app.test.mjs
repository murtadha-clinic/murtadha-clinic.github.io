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

console.log('كل الفحوص نجحت');
process.exit(0);
