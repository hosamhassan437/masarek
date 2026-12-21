<div align="center">

<img src="public/img/logo-hero-transparent.png" alt="مسارك · Masarek" width="380">

# مسارك · Masarek

**منصة تعليمية عربية لطلاب الثانوي: الدروس والكتب والامتحانات والتصحيح الآلي ومتابعة التقدّم، ومعاها مساعد دراسي ذكي بيجاوب من كتب الطالب نفسه.**

[**المنصة اللايف**](https://masarek.onrender.com) · [المميزات](#features--المميزات) · [التقنيات](#tech-stack--التقنيات) · [التشغيل محليًا](#run-locally--التشغيل-محليًا) · [النشر](#deploy--النشر-render--neon)

![Node.js](https://img.shields.io/badge/Node.js-20+-339933?logo=node.js&logoColor=white&style=flat-square)
![Express](https://img.shields.io/badge/Express-4.x-000000?logo=express&logoColor=white&style=flat-square)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon-4169E1?logo=postgresql&logoColor=white&style=flat-square)
![EJS](https://img.shields.io/badge/Views-EJS-A91E50?style=flat-square)
![Deploy](https://img.shields.io/badge/Deploy-Render-46E3B7?logo=render&logoColor=white&style=flat-square)
![Arabic RTL](https://img.shields.io/badge/UI-Arabic%20RTL-2f5d8a?style=flat-square)

<a href="https://masarek.onrender.com"><img src="docs/screenshots/cover.webp" alt="مسارك على اللابتوب والتابلت والموبايل" width="100%"></a>

</div>

---

## Screenshots · لقطات من المنصة

كل اللقطات من الموقع اللايف، ومن غير أي أسماء طلبة أو أكواد.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/dashboard-laptop.webp" alt="لوحة المعلم على اللابتوب">
      <br><sub><b>لابتوب (1440px)</b> · لوحة المعلم: عدّادات الطلاب والفصول والشهادات، وأقسام المنصة كلها في سطر واحد.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/dashboard-tablet.webp" alt="لوحة المعلم على التابلت">
      <br><sub><b>تابلت / آيباد (820px)</b> · نفس اللوحة بتترتب في عمودين، واللوجو بيكبر مكانه في الهيدر.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/dashboard-mobile.webp" alt="لوحة المعلم على الموبايل" width="260">
      <br><sub><b>موبايل (390px)</b> · الأقسام في شبكة، وشريط تنقل سفلي عايم بزجاج مموّه وتفاعل ناعم.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/dashboard-desktop.webp" alt="لوحة المعلم على شاشة كبيرة">
      <br><sub><b>شاشة كبيرة (1920px)</b> · المحتوى بيتمدد لآخر العرض مع حفاظه على هوامش مريحة.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/dashboard-dark.webp" alt="الوضع الليلي">
      <br><sub><b>الوضع الليلي</b> · تبديل فوري بين الفاتح والداكن، والاختيار بيفضل محفوظ للزائر.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/landing.webp" alt="الصفحة التعريفية">
      <br><sub><b>الصفحة التعريفية</b> · أول حاجة بيشوفها الزائر: شرح المنصة ومميزاتها وزرار دخول الطلبة.</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" valign="top">
      <img src="docs/screenshots/projects.webp" alt="إدارة مجموعات المشروعات">
      <br><sub><b>مجموعات المشروعات (لوحة المعلم)</b> · إنشاء المجموعة، توزيع الطلبة عليها، وكتابة اسم المشروع وسؤاله الرئيسي والأسئلة الفرعية. الشاشة لسه من غير مجموعات، وده اللي الطالب بيشوفه من صفحة «المشروعات» بعد التوزيع.</sub>
    </td>
  </tr>
</table>

---

## Features · المميزات

### للطالب
- **الرئيسية:** أقرب المواعيد والامتحانات، آخر الدرجات، وحالة الشهادة في شاشة واحدة.
- **المنهج والدروس:** كل درس بخطواته وأوراق عمله.
- **الكتب:** قراءة PDF جوه المنصة على الموبايل واللابتوب من غير تحميل.
- **الامتحانات:** إجابة أونلاين وتصحيح آلي ودرجة فورية.
- **المواعيد والحصص:** جدول الجلسات والامتحانات، والحصص اللايف وقت ما تبدأ.
- **التقدّم والشهادات:** متابعة اللي خلص واللي فاضل، وعرض الشهادة وتحميلها.
- **حسابي والإشعارات:** بيانات الحساب، وتنبيهات المنصة.
- **عربي/إنجليزي + وضع ليلي** في كل الصفحات.

### للمعلم
- **لوحة تحكم** بعدّادات الطلاب والفصول والشهادات والدرجات، وأقسام المنصة كلها.
- **إدارة الطلاب:** إضافة وتعديل، مسارات ومجموعات، كشف حسابات PDF وCSV، وتوليد كلمات سر.
- **سلة المحذوفين:** حذف الطالب بيوديه السلة (بياناته بتفضل)، مع استرجاع بضغطة وحذف نهائي بتأكيد منفصل.
- **الامتحانات والدرجات:** إنشاء الامتحان، ورصد الدرجات لكل فصل.
- **المحتوى:** المنهج، الكتب، الدروس، المواعيد، الحصص، والإشعارات.
- **تحليلات:** زيارات ودخول وأكثر الصفحات استخدامًا.
- **نسخ احتياطي** للقاعدة من داخل اللوحة.

### فكر (المساعد الدراسي)
- مساعد ذكي بيجاوب **من كتب المنهج نفسها** (فهرسة + بحث دلالي + استرجاع للمقطع المناسب).
- بيشرح على مهلك، وبيفضل في حدود محتوى الكتاب بدل ما يخترع.
- إعداداته في لوحة المعلم، ومحدود على مستوى الطالب نفسه.

### المسارات والمجموعات
- أربع مسارات لكل صف، والطالب بيتحدد له مسار من اللوحة، وتبويب «مش محدد» للي لسه.
- المجموعات بقت أساس شغل المشروعات: مجموعة، أعضاء، وسؤال بحثي.

### المشروعات
- كل مجموعة ليها اسم مشروعها وسؤالها الرئيسي والأسئلة الفرعية و«المطلوب منك» لكل طالب.
- ملفات المشروع (PDF/صور/عروض) محمية: الطالب بيشوف ملفات مجموعته بس.

### الأمان والصلاحيات
- **عزل بيانات:** كل استعلام بيتقيد بحساب الطالب نفسه، ومفيش طالب بيوصل لبيانات طالب تاني.
- **كلمات السر:** scrypt بملح لكل حساب. كلمة السر الأولية بتتحفظ كنص عشان كشف الحسابات، وبتتمسح نهائيًا أول ما الطالب يغيّرها بنفسه.
- **الجلسات:** متخزنة في قاعدة البيانات، وكل جلسة ليها توكن CSRF خاص بيها.
- **حد محاولات الدخول:** قفل مؤقت بعد محاولات فاشلة متكررة.
- **الحذف الآمن:** soft delete مع سلة محذوفين بدل المسح المباشر.

---

## Tech Stack · التقنيات

| الطبقة | التقنية |
| --- | --- |
| التشغيل | Node.js 20+ و Express 4 |
| الواجهات | EJS (Server-side rendering) + CSS متغيرات + JavaScript خفيف من غير أي framework |
| القاعدة | PostgreSQL (Neon) في الإنتاج، و PGlite (Postgres في WASM) محليًا |
| الملفات | تخزين على القرص مع تحقق من النوع والحجم |
| PDF | PDFKit لتوليد الكشوف والشهادات، pdfjs-dist لقراءة الكتب |
| المساعد | فهرسة الكتب + بحث دلالي + مزوّد LLM (Gemini) |
| النشر | Render (خدمة ويب واحدة) + Neon (قاعدة مجانية) |

---

## Project Structure · هيكل المشروع

| المسار | إيه اللي فيه |
| --- | --- |
| `server.js` | كل المسارات: الدخول، صفحات الطالب، لوحة المعلم، الـ API |
| `src/db.js` | الاتصال بالقاعدة + تشغيل المخطط تلقائيًا عند الإقلاع |
| `src/auth.js` | تشفير كلمات السر، الجلسات، CSRF، حد محاولات الدخول |
| `src/students.js` | إضافة الطلاب، توليد الأكواد، كلمات السر الموحدة |
| `src/projects.js` | المجموعات وملفات المشروعات وصلاحياتها |
| `src/qureo-sync.js` | مزامنة تقدّم QUREO |
| `src/assistant*.js` | «فكر»: الفهرسة والبحث والمزوّد |
| `src/analytics.js` | تسجيل الاستخدام وتقاريره |
| `db/schema.sql` | مخطط القاعدة + التحديثات التلقائية (migrations) |
| `views/` | صفحات EJS: `partials` و`student` و`admin` و`landing` |
| `public/` | `style.css` و`tracks.css` و`landing.css` والسكربتات والصور |
| `scripts/` | أدوات: الاختبار السريع، النسخ الاحتياطي، استيراد الشهادات، مزامنة QUREO |
| `docs/screenshots/` | لقطات الـ README |

---

## Run Locally · التشغيل محليًا

```bash
git clone https://github.com/hosamhassan437/masarek.git
cd masarek
npm install
cp .env.example .env      # املا القيم (أو سيبها فاضية للتجربة السريعة)
npm start                 # http://localhost:3000
```

- من غير `DATABASE_URL` السيرفر بيشتغل على **PGlite** في `data/pglite`، نفس SQL بالظبط ومن غير أي تنصيب.
- أول تشغيل بيبني الجداول ويعمل حساب المعلم من `ADMIN_CODE` و`ADMIN_PASSWORD`.
- `npm run dev` بيشتغل مع `--watch` أثناء التطوير.

---

## Environment Variables · متغيرات البيئة

| المتغير | إلزامي | الوصف |
| --- | --- | --- |
| `DATABASE_URL` | في الإنتاج | رابط Postgres/Neon كامل مع `sslmode=require` |
| `SESSION_SECRET` | نعم | سر توقيع الجلسات (32 حرف عشوائي على الأقل) |
| `ADMIN_CODE` | لا | كود حساب المعلم، افتراضي `HOSAM` |
| `ADMIN_PASSWORD` | لا | كلمة سر المعلم، ولو فاضية بتتولد وتتطبع في اللوج أول تشغيل |
| `ADMIN_NAME` | لا | اسم المعلم اللي بيظهر في اللوحة |
| `APP_NAME` | لا | اسم التطبيق، افتراضي «مسارك» |
| `THEME` | لا | اللون الأساسي: `blue` أو `teal` أو `green` أو `violet` |
| `QUREO_ENC_KEY` | لا | مفتاح تشفير بيانات دخول QUREO (AES-256-GCM) |
| `SYNC_TOKEN` | لا | توكن مزامنة QUREO عبر `POST /api/qureo/sync` |
| `APP_TZ` | لا | توقيت العرض، افتراضي `Africa/Cairo` |

---

## Deploy · النشر (Render + Neon)

1. **Neon:** اعمل مشروع جديد وانسخ الـ Connection string كامل.
2. **Render:** `New → Blueprint` واختار الريبو، و Render هيقرا `render.yaml` ويبني الخدمة.
3. املا `DATABASE_URL` و`ADMIN_PASSWORD` و`QUREO_ENC_KEY` و`SYNC_TOKEN` في متغيرات البيئة.
4. أول Deploy بيبني الجداول لوحده من `db/schema.sql` ويعمل حساب المعلم.
5. المنصة بتبقى شغالة على `https://<service>.onrender.com`، والفحص الصحي على `/healthz`.

كل تحديث لاحق للمخطط بيتطبق تلقائيًا عند الإقلاع، من غير خطوات يدوية.

---

## Tests · الاختبارات

```bash
BASE=http://localhost:3000 ADMIN_PASSWORD=... node scripts/smoke-test.js
```

اختبار سريع بيعدّي على **66 فحص**: الصفحة الصحية، تسجيل الدخول والصلاحيات، CSRF، صفحات الطالب والمعلم، الملفات، والتحليلات، وبيطبع PASS/FAIL لكل فحص.

---

## Permissions & Privacy · الصلاحيات والخصوصية

- **كل طالب بيشوف بياناته هو بس:** الدرجات، الشهادات، التقدّم، الإشعارات، وملفات مشروعه. مفيش أي مسار بيرجّع بيانات طالب تاني لحساب طالب.
- **ملفات المشروعات محمية بالمجموعة:** الملف بيتفتح بس لو الطالب عضو في المجموعة المالكة للملف، وأي محاولة بره المجموعة بترجع منع.
- **لوحة المعلم** محمية بدور المعلم على كل مسار، مش مخفية بالواجهة بس.
- **مفيش بيانات حقيقية في الريبو:** لا أسماء طلبة ولا أكواد ولا كلمات سر ولا صور من القاعدة. اللقطات مأخوذة من الموقع اللايف بعد إخفاء أي بيانات شخصية، والصور اللي فيها محتوى تجريبي اتصورت بحساب تجربة واتمسح بعدها.
- **الأسرار مش في الكود:** كل المتغيرات الحساسة من البيئة، وبيانات QUREO متشفرة في القاعدة.

---

<div align="center">

**المطوّر:** مستر حسام حسن · معلم البرمجة والذكاء الاصطناعي

</div>

---

## English (short)

**Masarek** is an Arabic-first learning platform for secondary-school students, built with Node.js, Express, EJS and PostgreSQL (Neon), deployed on Render.

- **Students:** lessons, in-app PDF books, auto-graded online exams, schedule, progress, certificates, notifications, and a study assistant that answers from the course books.
- **Teachers:** dashboard with class and student stats, student management (tracks, groups, account sheets, passwords), exams and grade entry, content management, usage analytics, backups, and a recycle bin so deleted students can be restored.
- **Projects:** each group gets a research project, sub-questions and per-student tasks; project files are readable only by group members.
- **Privacy:** every student query is scoped to that student, the teacher area is role-protected on every route, and no real student data is stored in this repository.

Run it with `npm install && npm start` (falls back to PGlite, no database needed), or deploy with the included `render.yaml` plus a Neon connection string. A smoke test covers 66 checks: `node scripts/smoke-test.js`.

**Developer:** Mr. Hossam Hassan, Computer Science & AI teacher.
