# خطوات الإعداد (مرة واحدة)

1. https://console.firebase.google.com → أنشئ مشروعاً (الخطة المجانية Spark، بدون بطاقة).
2. Build → Authentication → Get started → فعّل **Email/Password**.
3. Build → Firestore Database → Create (وضع production) → اختر منطقة قريبة.
4. Firestore → Rules → الصق محتوى `firestore.rules` → Publish.
5. Project settings → Your apps → Web (</>) → انسخ القيم إلى `.env.local` و`.env.production` (نموذجهما `.env.example`؛ قيم عامة وليست أسراراً).
6. `npm run dev` ثم افتح التطبيق → «تهيئة العيادة» لإنشاء حساب الطبيب.
7. من لوحة التحكم أنشئ حساب الاستقبال.
8. للنشر: ارفع المستودع إلى GitHub،
   وفعّل Settings → Pages → Source: GitHub Actions.
9. Authentication → Settings → Authorized domains: أضف نطاق GitHub Pages (`username.github.io`).
