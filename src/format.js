// تواريخ: أرقام فقط يوم/شهر/سنة
const pad = (n) => String(n).padStart(2, '0');

export function fmtDate(value) {
  const d = value instanceof Date ? value : value?.toDate ? value.toDate() : new Date(value);
  if (isNaN(d)) return '';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

// "14:05" → "2:05 م" (التخزين يبقى 24 ساعة حتى يصح الترتيب)
export function fmt12(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t || '');
  return m ? `${m[1] % 12 || 12}:${m[2]} ${m[1] < 12 ? 'ص' : 'م'}` : t || '';
}

export function fmtTime(value) {
  const d = value instanceof Date ? value : value?.toDate ? value.toDate() : new Date(value);
  if (isNaN(d)) return '';
  return fmt12(`${d.getHours()}:${pad(d.getMinutes())}`);
}

// المبالغ أعداد صحيحة بالدينار العراقي، بفواصل الآلاف
export function fmtMoney(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString('en-US') + ' د.ع';
}

// أرقام عربية (٠-٩) إلى إنجليزية
export const latin = (s) => String(s ?? '').replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 0x660);

// مبلغ مكتوب باليد: يقبل 25,000 و ٢٥٠٠٠. غير المفهوم يرجع null حتى لا يُحفظ صفراً بالغلط
export function parseMoney(s) {
  const t = latin(s).replace(/د\.ع/g, '').replace(/[,،٬\s]/g, '');
  return /^\d+$/.test(t) ? Number(t) : null;
}

const ERRORS = {
  'auth/invalid-credential': 'الإيميل أو كلمة المرور غير صحيحة.',
  'auth/invalid-email': 'صيغة الإيميل غير صحيحة.',
  'auth/user-disabled': 'هذا الحساب موقوف.',
  'auth/too-many-requests': 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.',
  'auth/network-request-failed': 'لا يوجد اتصال بالإنترنت.',
  'auth/weak-password': 'كلمة المرور ضعيفة (6 أحرف على الأقل).',
  'auth/email-already-in-use': 'هذا الإيميل مستخدم مسبقاً.',
  'permission-denied': 'لا توجد صلاحية لهذه العملية.',
  unavailable: 'لا يوجد اتصال بالإنترنت. أعد المحاولة عند رجوعه.',
};
// رسائلنا العربية تظهر كما هي، وغيرها يُعرَّف بأنه خطأ
export const errText = (e) => ERRORS[e?.code] || (/[ء-ي]/.test(e?.message) ? e.message : 'حدث خطأ: ' + (e?.message || e?.code || 'غير معروف'));

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
