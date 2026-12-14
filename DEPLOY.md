# لحظة النشر — قائمة تنفيذ

الملف ده للخطوة الأخيرة بس. الشرح الكامل في `README.md`.

## قبل ما نبدأ (جاهز بالفعل)
- [x] الكود كامل في الريبو (بدون `node_modules` وبدون `data/`)
- [x] `render.yaml` مكتوب: خدمة واحدة، `npm ci --omit=dev`، `npm start`، `healthCheckPath: /healthz`
- [x] `db/schema.sql` بيتشغّل تلقائيًا مع أول تشغيل، والتعبئة الأولى في معاملة واحدة
- [x] الهوية أزرق `#2f5d8a` / حبر `#1b3a5c` (`THEME=blue` هو الافتراضي)
- [x] اختبار آلي 39 فحص (`scripts/smoke-test.js`) بيتشغّل على أي نسخة شغالة

## الخطوات (10 دقايق)
1. **Neon**: مشروع `masarek`، فرع `production`، فرانكفورت → انسخ `DATABASE_URL`
   (لازم يكون فيه `sslmode=require`؛ السيرفر بيفهمه ويظبط SSL لوحده).
2. **Render**: New → Blueprint → اختار الريبو → Render يقرأ `render.yaml`.
3. املأ المتغيرات:
   - `DATABASE_URL` = رابط Neon
   - `ADMIN_PASSWORD` = كلمة سر لوحة المعلم اللي حسام هيستخدمها
   - (`SESSION_SECRET` Render بيولّده، و`ADMIN_CODE` افتراضيًا `HOSAM`)
4. Deploy. أول تشغيل بياخد دقيقة تقريبًا (بناء الجداول + تعبئة 95 حساب).
5. اتأكد إن `https://<الخدمة>.onrender.com/healthz` بيرجّع `{"ok":true,"driver":"postgres"}`.
6. شغّل الاختبار على النسخة المنشورة:
   ```bash
   BASE=https://<الخدمة>.onrender.com ADMIN_PASSWORD=... node scripts/smoke-test.js
   ```
   لازم يطلع 39 ناجح، 0 فاشل.
7. **بعد كده بس**: دخول المعلم بكود `HOSAM` → تغيير كلمة السر → كشف الحسابات → طباعة/CSV.

## ملاحظات تشغيل
- **`DATABASE_URL` من Neon فيه `channel_binding=require`:** الكود (`src/db.js`) بيشيل أي باراميتر مش معروف قبل ما يبعته لـpg، ويسيب بس اللي pg بيفهمه، فالسيرفر مش بيتأثر. لكن لو نسخت الرابط لأداة تانية (`psql`، Prisma، أي ORM، أو لوحة استضافة تانية) شيل `&channel_binding=require` بنفسك، وإلا اسم القاعدة يبقى `neondb&channel_binding=require` والاتصال يفشل برسالة `database ... does not exist` أو timeout.
- الخطة المجانية في Render بتنام بعد 15 دقيقة خمول؛ أول فتح بعد النوم بياخد ~30 ثانية.
- النسخ الاحتياطي = Neon (فيه restore وbranches). مفيش ملفات على السيرفر بتتحفظ، كل حاجة في القاعدة.
- لو احتجنا تحديث مخطط لاحقًا: `db/schema.sql` كله `IF NOT EXISTS`، وأي جدول جديد يتضاف بنفس الأسلوب.
- لتصفير التجربة على قاعدة Neon: `DROP SCHEMA public CASCADE; CREATE SCHEMA public;` وبعدين إعادة تشغيل الخدمة (هيعيد البناء والتعبئة).

## اللي يتسلّم لحسام بعد النشر
- اللينك النضيف (من غير أي شريط حواليه).
- كود المعلم `HOSAM` + كلمة السر اللي اتحددت.
- كشف الحسابات مطبوع أو CSV (كود كل طالب + كلمة السر الأولية).
- سطر واحد: «الطالب يدخل بكوده، أول دخول بيطلب منه يغيّر كلمة السر».

## مزامنة QUREO (اختياري لكن مهم)
1. **مفتاح التشفير:** ولّد مفتاح وحطه في `QUREO_ENC_KEY` على Render (وسيبه ثابت، لأن تغييره بيلغي فك تشفير كلمات السر المحفوظة):
   ```bash
   node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
   ```
2. **بيانات الطلبة:** استورد كود وكلمة سر QUREO لكل طالب (بتتخزن مشفّرة):
   ```bash
   QUREO_ENC_KEY=... node scripts/qureo-credentials.js --file first_secondary_credentials.csv --apply
   QUREO_ENC_KEY=... node scripts/qureo-credentials.js --file passwords_second_secondary.csv --apply
   ```
3. **التشغيل اليدوي:** لوحة المعلم → «تقدم الطلاب» → «حدّث دلوقتي» (بيبدأ بـ 3 طلبة).
4. **التشغيل اليومي من برّه:** حط `SYNC_TOKEN` على Render وبعدين:
   ```bash
   curl -s -X POST "https://<الخدمة>.onrender.com/api/qureo/sync" -H "x-sync-token: $SYNC_TOKEN"
   ```
   بيرجع JSON فيه `ok` و`failed` و`stopped` وتقرير لكل طالب. تقدر تحدد `?limit=25` لو عايز دفعات.

### تحذير مهم قبل الاعتماد عليه
QUREO بتحجب الدول اللي مش مسموح لها (CloudFront). من شبكة أمريكية `me-tp.qureo.education` بيرجّع
`403 The Amazon CloudFront distribution is configured to block access from your country`،
و`me-portal.qureo.education` بيرجّع صفحة HTML بدل الـAPI. **قبل ما تعتمد المزامنة اليومية، جرّب من السيرفر نفسه:**
```bash
curl -s -o /dev/null -w "%{http_code}\n" https://me-tp.qureo.education/api/study/students/me
```
لو رجع 403 يبقى السيرفر في بلد محجوب ولازم المزامنة تشتغل من جهاز/سيرفر في مصر أو من بلد مسموح.
الكود بيكتشف الحالة دي ويسجّلها كسبب فشل واضح (`geo_blocked`) بدل ما يفضل يحاول.
