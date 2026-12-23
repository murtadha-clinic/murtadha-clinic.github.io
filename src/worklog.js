// سجل أعمال المريض الذي يراه الاستقبال: نسخة بمستند المريض بلا مبالغ ولا كمبلكيشن.
// procedures للطبيب فقط، وقواعد Firestore لا تخفي حقولاً من مستند، فلا بد من نسخة منفصلة.
import { collection, doc, getDoc, getDocsFromServer, query, where, updateDoc } from 'firebase/firestore';
import { db } from './firebase.js';
import { dateKey } from './data.js';
import { teethSummary } from './teeth.js';
import { renamed } from './ptypes.js';

const day = (t) => (t?.toDate ? dateKey(t.toDate()) : dateKey());

// الحقول تُكتب واحداً واحداً حتى لا يتسرّب حقل جديد، وبترتيب أبجدي لأن Firestore يرجعها هكذا (للمقارنة)
export const toWorkLog = (procs) => procs.filter((x) => !x.deleted).map((x) => ({
  date: day(x.finishedAt || x.startedAt || x.createdAt),
  notes: x.notes || '',
  sessions: Object.entries(x.sessions || {}).filter(([, s]) => s).map(([n, s]) => ({ date: s.date, n, note: s.note || '' })),
  status: x.status,
  teeth: teethSummary(x.teeth),
  type: renamed(x.type),
})).sort((a, b) => b.date.localeCompare(a.date));

const rows = (s) => s.docs.map((d) => d.data({ serverTimestamps: 'estimate' }));

// من السيرفر حصراً: ذاكرة الجهاز قد تكون ناقصة فتمسح أعمالاً من السجل. بالتسلسل حتى لا تكتب نسخة أقدم فوق أحدث.
let chain = Promise.resolve();
export function syncWorkLog(pid) {
  chain = chain.then(async () => {
    const workLog = toWorkLog(rows(await getDocsFromServer(query(collection(db, 'procedures'), where('patientId', '==', pid)))));
    const ref = doc(db, 'patients', pid);
    if (JSON.stringify(workLog) !== JSON.stringify((await getDoc(ref)).data()?.workLog || [])) await updateDoc(ref, { workLog });
  }).catch(() => {}); // بلا إنترنت: يتصحح عند فتح ملف المريض لاحقاً
  return chain;
}

// مرة واحدة للعيادة: الأعمال المسجّلة قبل وجود السجل
export async function backfillWorkLog() {
  const by = {};
  rows(await getDocsFromServer(collection(db, 'procedures'))).forEach((x) => (by[x.patientId] ||= []).push(x));
  for (const [pid, list] of Object.entries(by)) await updateDoc(doc(db, 'patients', pid), { workLog: toWorkLog(list) });
  await updateDoc(doc(db, 'settings', 'app'), { workLogReady: true });
}
