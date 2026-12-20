/* مسارك — تبديل اللغة (عربي / إنجليزي)
 *
 * الفكرة: الصفحات بتترندر من السيرفر بالعربي، والملف ده بيترجم نصوص الواجهة في
 * المتصفح من قاموس ثابت (عربي -> إنجليزي) + قواعد للأرقام والتواريخ.
 * أي محتوى بيدخله المعلم (أسماء الطلبة، عناوين الدروس، أسماء الكتب) مش في القاموس،
 * فبيفضل زي ما هو — وده المطلوب.
 *
 * الاختيار بيتحفظ في localStorage باسم masarek-lang، والاتجاه (rtl/ltr) بيتظبط
 * على <html> قبل أول رسم من سكريبت صغير في الهيد.
 */
(function () {
  'use strict';

  var KEY = 'masarek-lang';

  /* ------------------------------- القاموس ------------------------------- */
  var DICT = {
    /* التنقل والهيدر */
    'الرئيسية': 'Home',
    'المنهج': 'Curriculum',
    'الدروس': 'Lessons',
    'الدروس والفيديوهات': 'Lessons & videos',
    'الكتب': 'Books',
    'المواعيد': 'Dates',
    'الامتحانات': 'Exams',
    'التقدم': 'Progress',
    'شهادتي': 'My certificate',
    'كلمة السر': 'Password',
    'خروج': 'Sign out',
    'لوحة المعلم': 'Teacher panel',
    'الإحصائيات': 'Statistics',
    'الطلاب': 'Students',
    'كشف الحسابات': 'Account list',
    'الثقافة المالية': 'Financial Literacy',
    'أقسام المنصة': 'Platform sections',
    'تبديل الوضع الفاتح والداكن': 'Switch light / dark mode',
    'الوضع الفاتح / الداكن': 'Light / dark mode',
    'منصة طلاب الثانوي': 'High school platform',
    'مسارك': 'Masarek',
    'مسارك · منصة طلاب الثانوي': 'Masarek · high school platform',

    /* الدخول */
    'تسجيل الدخول': 'Sign in',
    'تسجيل الدخول بكود الطالب': 'Sign in with your student code',
    'كود الطالب': 'Student code',
    'دخول': 'Sign in',
    'الكود وكلمة السر من المستر. المعلم بيدخل بكوده ويشوف كل الطلاب والدرجات.': 'Your code and password come from the teacher. The teacher signs in with their own code and sees every student and grade.',
    '// منصة طلاب الثانوي': '// High school platform',
    '// اللغات': '// Languages',
    'لغات المسار': 'Track languages',
    '4 لغات': '4 languages',
    '// اللي جوه': '// Inside',
    'المنصة بتعمل إيه': 'What the platform does',
    'خريطة المنهج': 'Curriculum map',
    'كل مادة ومرجعها وحالتها': 'Every subject, its source and status',
    'المواعيد والتقييمات': 'Dates and assessments',
    'جلسات المشروع البحثي وجدول الحصص': 'Research project sessions and the timetable',
    'امتحانات الشهر': 'Monthly exams',
    'الموعد والحالة ودرجتك': 'Date, status and your score',
    'تقدّم QUREO': 'QUREO progress',
    'الفصول المكتملة والشهادة': 'Completed chapters and the certificate',
    'الصفحة مش موجودة.': 'Page not found.',

    /* الحالة والفصول */
    'مكتمل': 'Completed',
    'جارٍ': 'In progress',
    'لم يبدأ': 'Not started',
    'لم يُحدد': 'Not set',
    'قادم': 'Upcoming',
    'قريبًا': 'Soon',
    'تم': 'Done',
    'حذف': 'Delete',
    'إضافة': 'Add',
    'رصد': 'Grade',
    'الفصل': 'Class',
    'الصف': 'Grade',
    'المادة': 'Subject',
    'النوع': 'Type',
    'التاريخ': 'Date',
    'الحالة': 'Status',
    'الاسم': 'Name',
    'الكود': 'Code',
    'العنوان': 'Title',
    'المرجع': 'Source',
    'الحجم': 'Size',
    'ملاحظة': 'Note',
    'الترتيب': 'Sort',
    'اعرض': 'Show',
    'فصول': 'chapters',
    'مسح': 'Clear',
    'حفظ': 'Save',
    'أخرى': 'Other',
    'جلسة': 'Session',
    'تسليم': 'Submission',
    'بحث': 'Research',
    'حاسب آلي': 'Computer',
    'برمجة': 'Programming',
    'ثقافة مالية': 'Financial Literacy',
    'البرمجة والذكاء الاصطناعي': 'Programming & AI',
    'الأمن السيبراني': 'Cybersecurity',
    '// حسابي': '// My account',
    'حسابي': 'My account',
    'بياناتك': 'Your details',
    'مجموعة المشروع': 'Project group',
    'من غير مجموعة': 'No group',
    'كلمة السر من المستر — مش بتتغير من هنا. لو نسيتها كلّم المستر.': 'Your password comes from the teacher — it can\'t be changed here. If you forget it, ask the teacher.',
    'طالبًا': 'students',
    'حصة': 'session',
    'كل الأقسام': 'All sections',
    'مفيش مجموعة لسه': 'No group yet',
    'افتح القائمة': 'Open list',
    'المشروعات': 'Projects',
    'المشروعات البحثية': 'Research projects',
    'أولى ثانوي': 'First Secondary',
    'ثانية ثانوي': 'Second Secondary',
    '· أولى ثانوي': '· First Secondary',
    '· ثانية ثانوي': '· Second Secondary',
    'أولى ثانوي ·': 'First Secondary ·',
    'الصف الأول الثانوي': 'First Secondary',
    'الصف الثاني الثانوي': 'Second Secondary',
    'أولى ثانوي — الصف الأول الثانوي': 'First Secondary',
    'ثانية ثانوي — الصف الثاني الثانوي': 'Second Secondary',
    'كل الفصول': 'All classes',
    'كل الصفوف': 'All grades',
    'منصة QUREO': 'QUREO platform',
    'منصة SPRIX': 'SPRIX platform',
    'منصة QUREO، مسار جافاسكريبت · 42 فصلًا في 5 وحدات': 'QUREO platform, JavaScript track · 42 chapters in 5 units',
    'منصة SPRIX · 6 فصول، نحو 135 جزءًا': 'SPRIX platform · 6 chapters, about 135 parts',
    '42 فصلًا': '42 chapters',

    /* الكتب */
    '// الكتب': '// Books',
    'كتب الصفوف': 'Grade books',
    'رفع كتاب': 'Upload a book',
    'اختار الصف واسم الكتاب والملف (PDF لحد 12 ميجا). لو رفعت كتاب بنفس الاسم في نفس الصف، الملف القديم بيستبدل بالجديد على طول.': 'Pick the grade, the book name and the file (PDF up to 12 MB). Uploading a book with the same name in the same grade replaces the old file right away.',
    'اسم الكتاب': 'Book name',
    'الملف (PDF)': 'File (PDF)',
    'لحد 12 ميجا.': 'Up to 12 MB.',
    'ارفع الكتاب': 'Upload the book',
    'مفيش كتب مرفوعة لسه.': 'No books uploaded yet.',

    /* المنهج */
    'مواد كل فصل ومرجعها وحالتها.': 'Each class subjects, their source and status.',
    'مواد كل فصل (إعداد)': 'Class subjects (setup)',
    'اللي بيتشيّك هنا بيظهر للطالب في صفحاته وكروت التقدّم. شيل العلامة عشان المادة تختفي من الفصل ده.': 'What is checked here shows up for the student on their pages and progress cards. Uncheck to hide the subject from this class.',
    'حفظ مواد أولى ثانوي': 'Save First Secondary subjects',
    'حفظ مواد ثانية ثانوي': 'Save Second Secondary subjects',
    'مذكرة المادة · ملزمة من 66 صفحة': 'Subject booklet · 66 pages',
    'مشروعات PBL · 10 مشروعات في 5 مجموعات': 'PBL projects · 10 projects in 5 groups',
    'إضافة مادة': 'Add a subject',

    /* الدروس */
    '// الدروس': '// Lessons',
    'إضافة درس جديد': 'Add a new lesson',
    'عنوان الدرس': 'Lesson title',
    'الوحدة / رقم الحصة': 'Unit / session number',
    'فيديو يوتيوب': 'YouTube video',
    'ملف PDF': 'PDF file',
    'لينك خارجي': 'External link',
    'لينك الفيديو أو اللينك الخارجي': 'Video or external link',
    'يوتيوب بأي شكل: youtu.be أو watch?v= أو shorts أو embed.': 'YouTube in any form: youtu.be, watch?v=, shorts or embed.',
    'ملف PDF (حد أقصى 12 ميجا)': 'PDF file (12 MB max)',
    'وصف قصير': 'Short description',
    'منشور للطلبة': 'Published to students',
    'انشر الدرس': 'Publish the lesson',
    'لسه مفيش دروس. أضف أول درس من الفورم فوق.': 'No lessons yet. Add the first one from the form above.',
    'مثال: مقدمة في المتغيرات — جافاسكريبت': 'e.g. Introduction to variables — JavaScript',
    'مثال: الوحدة 2 — الحصة 3': 'e.g. Unit 2 — Session 3',
    'سطرين عن الدرس': 'A line or two about the lesson',
    'ترتيب العرض': 'Display order',

    /* المواعيد */
    '// المواعيد': '// Dates',
    'أقرب المواعيد': 'Next dates',
    'إدارة المواعيد': 'Manage dates',
    'جلسات المشروع البحثي والتسليمات وأي موعد يظهر للطلاب.': 'Research project sessions, submissions and any date shown to students.',
    'إضافة موعد': 'Add a date',
    'جدول الحصص الأسبوعي (يظهر للطلاب)': 'Weekly timetable (shown to students)',
    'رجّعه قادم': 'Mark as upcoming',
    'علّمه تم': 'Mark as done',
    'التسليم النهائي للمشروع البحثي': 'Final research project submission',

    /* الامتحانات */
    '// الدرجات': '// Grades',
    'الامتحانات ورصد الدرجات': 'Exams and grading',
    'إدارة الامتحانات': 'Manage exams',
    'قائمة الطلاب': 'Student list',
    'أضف امتحان، وارصد الدرجات لكل فصل.': 'Add an exam and grade it for each class.',
    'إضافة امتحان': 'Add an exam',
    'عنوان الامتحان': 'Exam title',
    'الساعة': 'Time',
    'المدة (دقيقة)': 'Duration (minutes)',
    'الدرجة النهائية': 'Max score',
    'تفاصيل تظهر للطالب': 'Details shown to the student',
    'رصد الدرجات': 'Grade students',
    '30 سؤالًا في 30 دقيقة': '30 questions in 30 minutes',

    /* لوحة المعلم */
    '// لوحة المعلم': '// Teacher panel',
    '// اختار الصف': '// Pick a grade',
    'طلبة كل صف': 'Students in each grade',
    'الفصول': 'Classes',
    'شهادات QUREO': 'QUREO certificates',
    'درجات مرصودة': 'Grades recorded',
    '// الفصول': '// Classes',
    'فصولك': 'Your classes',
    '// النسخ الاحتياطي': '// Backup',
    'نسخة احتياطية من قاعدة البيانات': 'Database backup',
    'النسخ الاحتياطي مش متظبط على السيرفر. لازم تضيف': 'Backup is not configured on the server. Add',
    'في إعدادات البيئة، وبعدها النسخ يشتغل لوحده.': 'in the environment settings, then backups run on their own.',
    'اعمل نسخة احتياطية دلوقتي': 'Back up now',
    '// المزامنة': '// Sync',
    'توكن المزامنة': 'Sync token',
    'التوكن مش متظبط على السيرفر. لازم تضيف': 'The token is not configured on the server. Add',
    'في إعدادات البيئة الأول، وبعدها يظهر هنا.': 'in the environment settings first, then it shows up here.',

    /* الطلاب */
    'تحديث الأسماء من قائمة': 'Update names from a list',
    'بحث بالاسم أو الكود': 'Search by name or code',
    'إضافة طالب جديد': 'Add a new student',
    'هيتولّد كود دخول وكلمة سر أولية، وتظهر لك مرة واحدة في كشف الحسابات.': 'A login code and an initial password are generated and shown to you once in the account list.',
    'اسم أو كود أو كود QUREO': 'Name, code or QUREO code',
    'مثال: مريم أو S1-05': 'e.g. Mariam or S1-05',
    'مثال: الثقافة المالية — الصف الثاني بكالوريا': 'e.g. Financial Literacy — Grade 2',

    /* التقدم */
    'تقدم الطلاب': 'Student progress',
    'فصول QUREO المكتملة وآخر نشاط لكل طالب، وتقدّم الثقافة المالية لتانية ثانوي. الأرقام بتيجي من حسابات الطلبة على QUREO نفسه.': 'Completed QUREO chapters and the last activity for each student, plus Financial Literacy progress for Second Secondary. The numbers come from the students own QUREO accounts.',
    'مفتاح التشفير': 'Encryption key',
    'مش متظبط على السيرفر، فمفيش بيانات دخول محفوظة ولا مزامنة.': 'is not configured on the server, so no credentials are stored and sync is off.',
    'مزامنة QUREO': 'QUREO sync',
    'بيدخل بحساب كل طالب عنده بيانات دخول، بيقرأ الفصول والألماس وآخر نشاط، وبيحدّث الأرقام اللي الطالب شايفها.': 'Signs in with each student account that has credentials, reads chapters, diamonds and last activity, and updates the numbers the student sees.',
    'بيتابع واحد ورا التاني بتأخير بينهم، وبيقف فورًا لو QUREO رجّع تحدي أو 429.': 'It goes one by one with a delay between them, and stops at once if QUREO returns a challenge or 429.',
    'عدد الطلبة في التشغيل ده': 'Students in this run',
    'ابدأ بـ 3 لحد ما نتأكد إن كل حاجة تمام.': 'Start with 3 until we know everything is fine.',
    'حدّث دلوقتي': 'Update now',
    'للمزامنة اليومية من برّه:': 'For the daily sync from outside:',
    'بهيدر': 'with header',
    '(SYNC_TOKEN لسه مش متظبط).': '(SYNC_TOKEN is not set yet).',
    'عدد الطلبة اللي عندهم بيانات دخول:': 'Students with stored credentials:',
    'في العرض الحالي.': 'in the current view.',
    'أكتر فصول مكتملة': 'Most chapters completed',
    'تقدّم الثقافة المالية': 'Financial Literacy progress',
    'الطلاب اللي عندهم «خطأ» في عمود QUREO: افتح صفحة الطالب تشوف سبب الفشل، أو شغّل المزامنة تاني.': 'Students with an error in the QUREO column: open the student page to see why, or run the sync again.',
    'آخر نشاط': 'Last activity',

    /* كشف الحسابات */
    '// كشف الحسابات': '// Account list',
    'أكواد الطلاب وكلمات السر': 'Student codes and passwords',
    'اختار الصف': 'Pick a grade',
    'اختار الصف فوق عشان تشوف أكواد وكلمات سر طلبته بس.': 'Pick a grade above to see only that grade codes and passwords.',

    /* الإحصائيات */
    '// الإحصائيات': '// Statistics',
    'إحصائيات المنصة': 'Platform statistics',
    'من المنصة نفسها': 'From the platform itself',
    'الأرقام دي بتتسجل من المنصة نفسها أول ما الطالب بيدخل أو بيفتح صفحة.': 'These numbers are recorded by the platform itself when a student signs in or opens a page.',
    'الحساب بدأ من دلوقتي، فمفيش بيانات قديمة قبل كده — الأرقام هتكبر يوم ورا يوم.': 'Counting starts now, so there is no older data — the numbers will grow day by day.',
    'طالبًا دخلوا النهاردة': 'students signed in today',
    'طالبًا دخلوا آخر 7 أيام': 'students signed in, last 7 days',
    'طالبًا دخلوا آخر 30 يوم': 'students signed in, last 30 days',
    'زيارة صفحات النهاردة': 'page views today',
    'درسًا منشورًا': 'published lessons',
    'كتابًا في المكتبة': 'books in the library',
    'امتحانًا': 'exams',
    'طالبًا مسجلًا': 'registered students',
    'الزيارات اليومية — آخر 14 يوم': 'Daily visits — last 14 days',
    'إجمالي آخر 7 أيام:': 'Last 7 days total:',
    'زيارة · أعلى يوم:': 'views · busiest day:',
    'زيارة · الأرقام تحت الأعمدة هي يوم الشهر.': 'views · the numbers under the bars are the day of the month.',
    'أكثر الصفحات استخدامًا — آخر 30 يوم': 'Most used pages — last 30 days',
    'أكثر الطلبة نشاطًا — آخر 7 أيام': 'Most active students — last 7 days',
    'آخر عمليات تسجيل الدخول': 'Latest sign-ins',
    'المعلم': 'Teacher',
    'المعلم ·': 'Teacher ·',
    'لسه مفيش زيارات مسجلة. أول ما الطلبة يفتحوا المنصة هتبدأ الأرقام تظهر هنا.': 'No visits recorded yet. As soon as students open the platform the numbers will start showing here.',
    'مفيش صفحات متسجلة لسه.': 'No pages recorded yet.',
    'مفيش نشاط طلبة في آخر 7 أيام.': 'No student activity in the last 7 days.',
    'مفيش عمليات دخول متسجلة لسه.': 'No sign-ins recorded yet.',
    'بدون فصل': 'No class',
    'لسه مفيش دروس.': 'No lessons yet.',

    /* فكر */
    'فكر': 'Fikr',
    'مساعدك الدراسي': 'Your study assistant',
    'اسأل فكر': 'Ask Fikr',
    'اكتب سؤالك…': 'Type your question…',
    'إرسال': 'Send',
    'إغلاق': 'Close',
    'الحد اليومي': 'Daily limit',

    /* عام */
    'حفظ': 'Save',
    'رجوع': 'Back',
    'فتح': 'Open',
    'تحميل': 'Download',
    'تنزيل': 'Download',
    'شهادة': 'Certificate',
    'الشهادة': 'Certificate',
    '// الإشعارات': '// Notifications',
    'الإشعارات': 'Notifications',
    'مفيش إشعارات لسه. أول ما المعلم ينشر درس أو كتاب أو امتحان هتلاقيه هنا.': 'No notifications yet. As soon as the teacher publishes a lesson, book or exam it shows up here.',
    'تعليم الكل كمقروء': 'Mark all as read',
    'كله مقروء': 'All read',
    'غير مقروء': 'unread',
    'اتعلّم الكل كمقروء.': 'All marked as read.',
    'إرسال إشعار': 'Send a notification',
    'للطلبة': 'to students',
    'إشعار يدوي (إعلان)': 'Manual notification (announcement)',
    'العنوان': 'Title',
    'النص': 'Text',
    'لينك داخلي (اختياري)': 'Internal link (optional)',
    'ابعت الإشعار': 'Send notification',
    'الإشعارات بتوصل كمان تلقائيًا لما تنشر درس، أو ترفع كتاب، أو تضيف امتحان/موعد/حصة — لكل طلبة الفصل المستهدف.': 'Notifications are also sent automatically when you publish a lesson, upload a book, or add an exam, date or session — to every student in the target class.',
    'آخر الإعلانات': 'Latest announcements',
    'مفيش إعلانات مبعوتة لسه.': 'No announcements sent yet.',
    'مثال: مراجعة يوم الخميس': 'e.g. Thursday review',
    'تفاصيل قصيرة للطلبة': 'Short details for students',
    '// الحصص': '// Sessions',
    'حصة شغالة دلوقتي': 'Session live now',
    'الحصة الجاية الساعة ': 'Next session at ',
    'التفاصيل': 'Details',
    'الحصص': 'Sessions',
    'الحصص المباشرة': 'Live sessions',
    'إضافة حصة جديدة': 'Add a new session',
    'تعديل الحصة: ': 'Edit session: ',
    'عنوان الحصة': 'Session title',
    'المدة (دقيقة)': 'Duration (minutes)',
    'الوقت': 'Time',
    'لينك الميتنج': 'Meeting link',
    'Google Meet أو Zoom أو Teams — أي لينك بيبدأ بـ https. نفس اللينك ينفع لحصص كتير.': 'Google Meet, Zoom or Teams — any link starting with https. The same link works for many sessions.',
    'ملاحظة (اختياري)': 'Note (optional)',
    'مثال: مراجعة الفصل الثالث': 'e.g. Chapter three review',
    'مثال: هنحل امتحان الشهر': 'e.g. We will solve the monthly exam',
    'حفظ التعديل': 'Save changes',
    'إضافة الحصة': 'Add session',
    'إلغاء': 'Cancel',
    'كل الحصص (': 'All sessions (',
    'مفيش حصص لسه. أضف أول حصة من الفورم فوق.': 'No sessions yet. Add the first one from the form above.',
    'شغالة دلوقتي': 'Live now',
    'لسه جاية': 'Upcoming',
    'خلصت': 'Ended',
    'دقيقة': 'minutes',
    'تعديل': 'Edit',
    'تحذف الحصة دي؟': 'Delete this session?',
    'مفيش حصص جاية دلوقتي.': 'No upcoming sessions right now.',
    'ادخل الحصة': 'Join session',
    'هتفتح الساعة': 'Opens at',
    'حصص خلصت (': 'Past sessions (',
    'الحساب': 'Account',
    'بدون شهادة': 'no certificate',
    '// تجربة': '// Trial',
    'حصة مباشرة (تجربة)': 'Live session (trial)',
    'الغرفة:': 'Room:',
    'حصة مباشرة': 'Live session',
    'تجربة': 'Trial',
    'تجربة الحصة المباشرة': 'Live session trial',
    'دي صفحة تجربة بس — مفيش أي بيانات محفوظة. الميتنج شغال بـ Jitsi جوه المنصة، واسمك بيتحط تلقائيًا. لو مش عاجبك، الصفحة كلها بتتمسح بكوميت واحد.': 'This is a trial page only — nothing is saved. The meeting runs on Jitsi inside the platform, and your name is filled in automatically. If you do not like it, the whole page goes away in one commit.',
    'لو الصفحة طلبت منك إذن الكاميرا والمايك، اقبل — ده المطلوب للدخول للحصة. ولو ظهرت رسالة «moderator»، معناها إن السيرفر العام بيطلب تسجيل دخول وهنغيّره.': 'If the page asks for camera and microphone permission, accept it — that is what joining the session needs. If a moderator message appears, the public server is asking for a sign-in and we will switch it.',
    'لم يُحدد اليوم بعد': 'Date not set yet',
    'لم يُحدد اليوم': 'Date not set',
    'أولى ثانوي ١': 'First Secondary 1',
    'أولى ثانوي ٢': 'First Secondary 2',
    'ثانية ثانوي ٢': 'Second Secondary 2',
    'ثانية إعدادي ٣': 'Second Preparatory 3',
    'أولى إعدادي ٣': 'First Preparatory 3',
    'المشروع البحثي': 'research project',
    /* --- دفعة تغطية صفحات الطالب --- */
    'تقدّمك في QUREO': 'Your QUREO progress',
    'متوسط درجاتك': 'Your average score',
    'أقرب موعد': 'Next date',
    'شهادتك جاهزة': 'Your certificate is ready',
    'صادرة': 'issued',
    '— تقدر تنزّلها على جهازك.': '— you can download it to your device.',
    'شهادة إتمام مسار QUREO صادرة': 'QUREO track completion certificate issued',
    'تحميل الشهادة': 'Download certificate',
    'مفيش مواد مسجّلة.': 'No subjects registered.',
    'JavaScript هي لغة مسار QUREO على المنصة.': 'JavaScript is the language of the QUREO track on the platform.',
    'مفيش مواعيد قادمة مسجّلة.': 'No upcoming dates.',
    'كل المواعيد': 'All dates',
    'مفيش امتحانات مسجّلة لفصلك.': 'No exams for your class yet.',
    'كل الامتحانات ودرجاتي': 'All exams and my scores',
    'الحصة الجاية الساعة': 'Next session at',
    'فصلك': 'your class',
    'فصل': 'chapter',
    'شهادة QUREO': 'QUREO certificate',
    'شهادة QUREO لسه': 'QUREO certificate pending',
    'مفيش موعد': 'No dates',
    '// تقدّمك': '// Your progress',
    'تقدّمك في كل مادة': 'Your progress in each subject',
    'مواد': 'subjects',
    '// المواد': '// Subjects',
    'موادك': 'Your subjects',
    '// الامتحانات': '// Exams',
    'امتحاناتك': 'Your exams',
    '// التقدّم': '// Progress',
    'كتب فصلك لسه مش مرفوعة. أول ما تنزل هتلاقيها هنا على طول.': 'Your class books are not uploaded yet. As soon as they are, you will find them here.',
    'ميجا': 'MB',
    '· آخر تحديث': '· last updated',
    'اقرأ': 'Read',
    'نزّل الكتاب': 'Download book',
    'كتبك': 'Your books',
    'كتاب': 'book',
    '— نزّلها على جهازك بضغطة واحدة.': '— download it to your device in one tap.',
    'حمّل الشهادة': 'Download certificate',
    'الضغط على الزرار بينزّل صورة الشهادة على جهازك على طول — على الموبايل هتلاقيها في «التنزيلات» أو في «الصور».': 'The button downloads the certificate image straight to your device — on mobile you will find it in Downloads or Photos.',
    'كود الطالب:': 'Student code:',
    'شهادة إتمام': 'Certificate of completion',
    'تُمنح هذه الشهادة إلى الطالب': 'This certificate is awarded to',
    'لإتمامه بنجاح مسار البرمجة والذكاء الاصطناعي على منصة QUREO': 'for successfully completing the programming and AI track on the QUREO platform',
    'بإجمالي': 'with a total of',
    'فصلًا مكتملًا من أصل': 'chapters completed out of',
    'فصلًا': 'chapters',
    'صادرة في': 'Issued on',
    'حمّل الشهادة (PDF)': 'Download certificate (PDF)',
    'الضغط على الزرار بينزّل الملف على جهازك على طول — على الموبايل هتلاقيه في «التنزيلات» أو في «الملفات».': 'The button downloads the file straight to your device — on mobile you will find it in Downloads or Files.',
    'الشهادة لسه مش صادرة': 'Certificate not issued yet',
    'شهادتك هتظهر هنا أول ما تصدر. المعلم هو اللي بيصدرها من لوحة المعلم.': 'Your certificate appears here once issued. The teacher issues it from the teacher panel.',
    '، ومرجع كل مادة وحجمها وحالتها.': ', with each subject\'s source, size and status.',
    'الكتب المدرسية': 'Textbooks',
    'كتب فصلك اللي المستر رفعها، تقراها أو تنزلها من المنصة.': 'The books your teacher uploaded for your class — read or download them from the platform.',
    'افتح الكتب': 'Open books',
    'كتب فصلك': 'Your class books',
    'جلسات المشروع البحثي والتسليم النهائي، وجدول الحصص الأسبوعي.': 'Research project sessions, the final submission, and the weekly timetable.',
    'أقرب موعد لفصلك': 'Next date for your class',
    'مفيش مواعيد مسجّلة لفصلك لحد دلوقتي.': 'No dates for your class yet.',
    '· تمت': '· done',
    'حصص': 'Sessions',
    'رقم الحصة من بداية اليوم الدراسي.': 'Session number from the start of the school day.',
    'مواعيد فصلك': 'Your class dates',
    'مواعيد': 'Dates',
    '// الأسبوع': '// The week',
    'جدول حصص المستر': 'Teacher\'s timetable',
    'امتحانات': 'Exams',
    'ودرجاتك اللي اتسجلت.': 'and the scores recorded for you.',
    'مفيش امتحانات مسجّلة لفصلك لحد دلوقتي.': 'No exams for your class yet.',
    'لم تُرصد بعد': 'Not graded yet',
    'درجة الامتحان بتظهر هنا أول ما المستر يرصدها. لو الدرجة مش ظاهرة بعد الامتحان، اسأل المستر.': 'Your exam score appears here as soon as the teacher records it. If it is still missing after the exam, ask the teacher.',
    'تبويب الثقافة المالية هيفتح منصة الثقافة المالية في تاب جديد على طول، عشان تدخل عليها من غير ما تسيب المنصة.': 'The financial literacy tab opens the financial literacy platform in a new tab, so you can get there without leaving the platform.',
    'الرابط لسه مش متوصّل عند المستر. أول ما يتظبط، التبويب هيشتغل لوحده وهتفتح المنصة بضغطة واحدة.': 'The teacher has not connected the link yet. Once it is set, the tab works and opens the platform in one tap.',
    '// الثقافة المالية': '// Financial literacy',
    'منصة الثقافة المالية': 'Financial literacy platform',
    'افتح الملف': 'Open file',
    'افتح اللينك': 'Open link',
    'دروس وفيديوهات': 'Lessons & videos',
    'درس': 'lesson',
    'مفيش درس فيه «': 'No lesson containing "',
    'لسه مفيش دروس متنزّلة لفصلك. المعلم هيضيفها قريبًا.': 'No lessons for your class yet. The teacher will add them soon.',
    'دروس عامة': 'General lessons',
    '// مادة': '// Subject',
    'بدون وحدة': 'No unit',
    'فيديو': 'Video',
    'تقدّمي': 'My progress',
    'تقدّمك في مواد فصلك ودرجاتك.': 'Your progress in your class subjects and your scores.',
    '· الشهادة صادرة': '· certificate issued',
    '· بيتحدّث بعد ما تحل على': '· updates after you solve on',
    'لسه مفيش درجات مرصودة.': 'No scores recorded yet.',
    'المنصة': 'the platform',
    'مواد فصلك': 'Your class subjects',
    'درجاتي': 'My scores',
    'امتحان': 'exam',
    'مسار البرمجة والذكاء الاصطناعي — تحل الفصول من هنا.': 'Programming and AI track — solve the chapters here.',
    'الشهادة صادرة': 'Certificate issued',
    'التقدّم بيتحدّث هنا بعد ما تحل على منصة QUREO.': 'Progress updates here after you solve on the QUREO platform.',
    'حمّل شهادتك (PDF)': 'Download your certificate (PDF)',
    'افتح منصة QUREO': 'Open QUREO',
    'اضغط الزرار وادخل بكودك وكلمة السر بتوع QUREO.': 'Tap the button and sign in with your QUREO code and password.',
    'لو نسيتهم، ارجع للمستر وهو هيديهملك.': 'If you forgot them, ask the teacher.',
    'QUREO — مسار جافاسكريبت': 'QUREO — JavaScript track',
    'زرار «ادخل الحصة» بيفتح قبل الميعاد بـ': 'The "Join session" button opens',
    'دقايق ويفضل شغال لحد آخر الحصة.': 'minutes before the start and stays open until the session ends.',
    'حصة': 'session',
    'مفيش حصص مجدولة لحد دلوقتي.': 'No sessions scheduled yet.',
    'اشرحلي درس صعب': 'Explain a hard lesson',
    'امتحنّي في اللي درسته': 'Quiz me on what I studied',
    'إيه اللي واقف معايا؟': 'What am I stuck on?',
    'راجعلي قبل الامتحان': 'Review with me before the exam',
    '١٥ رسالة في اليوم — اسأل في المنهج وأنا معاك.': '15 messages a day — ask about the curriculum and I am with you.',
    'مساعد الدراسة': 'Study assistant',
    'محتاج مساعدة في الدرس؟ اسألني 👋': 'Need help with a lesson? Ask me 👋',
    'يا بطل': 'Champ',
    'متصل': 'Online',
    'مش متاح دلوقتي': 'Not available now',
    'ابعت': 'Send',
    '· منصة طلاب الثانوي': '· high school platform',
    'لسه مش متاح': 'Not available yet',
    'لغات': 'Languages',
    'الصفحة دي مش متاحة لحسابك.': 'This page isn\'t available for your account.',
    'رجوع للرئيسية': 'Back to home',

    'تمت': 'Done',
    'مسار جافاسكريبت': 'JavaScript track',
    'جافاسكريبت': 'JavaScript',

    'فيسبوك': 'Facebook',
    'واتساب': 'WhatsApp',
    'يوتيوب': 'YouTube',

    'جيميل': 'Gmail',

  };

  /* قواعد للأرقام والتواريخ (بعد القاموس) */
  var MONTHS = {
    'يناير': 'January', 'فبراير': 'February', 'مارس': 'March', 'أبريل': 'April',
    'مايو': 'May', 'يونيو': 'June', 'يوليو': 'July', 'أغسطس': 'August',
    'سبتمبر': 'September', 'أكتوبر': 'October', 'نوفمبر': 'November', 'ديسمبر': 'December'
  };
  var DAYS = {
    'الأحد': 'Sunday', 'الاثنين': 'Monday', 'الثلاثاء': 'Tuesday', 'الأربعاء': 'Wednesday',
    'الخميس': 'Thursday', 'الجمعة': 'Friday', 'السبت': 'Saturday'
  };

  var RULES = [
    [/\b(\d{1,2})\s+يناير\b/, '$1 January'],
    [/\b(\d{1,2})\s+فبراير\b/, '$1 February'],
    [/\b(\d{1,2})\s+مارس\b/, '$1 March'],
    [/\b(\d{1,2})\s+أبريل\b/, '$1 April'],
    [/\b(\d{1,2})\s+مايو\b/, '$1 May'],
    [/\b(\d{1,2})\s+يونيو\b/, '$1 June'],
    [/\b(\d{1,2})\s+يوليو\b/, '$1 July'],
    [/\b(\d{1,2})\s+أغسطس\b/, '$1 August'],
    [/\b(\d{1,2})\s+سبتمبر\b/, '$1 September'],
    [/\b(\d{1,2})\s+أكتوبر\b/, '$1 October'],
    [/\b(\d{1,2})\s+نوفمبر\b/, '$1 November'],
    [/\b(\d{1,2})\s+ديسمبر\b/, '$1 December'],
    [/^(\d+)\/(\d+) فصل$/, '$1/$2 chapters'],
    [/^(\d+) فصل من (\d+)$/, '$1 of $2 chapters'],
    [/^دروس وفيديوهات (.+)$/, 'Lessons & videos for $1'],
    [/^([\d.]+) ميجا$/, '$1 MB'],
    [/^آخر تحديث (.+)$/, 'last updated $1'],
    [/^(\d+) مواعيد$/, '$1 dates'],
    [/^(\d+) جزء من (\d+)$/, '$1 of $2 parts'],
    [/^امتحانات (.+) ودرجاتك اللي اتسجلت\.$/, 'Exams for $1 and the scores recorded for you.'],
    [/^(.+) — لم يُحدد اليوم بعد$/, '$1 — date not set yet'],
    [/^(.+) ديسمبر (\d{4}) — لم يُحدد اليوم بعد$/, '$1 December $2 — date not set yet'],
    [/^(\d+) ديسمبر (\d{4})$/, '$1 December $2'],
    [/^(\d+) يناير (\d{4})$/, '$1 January $2'],
    [/^(\d+) فبراير (\d{4})$/, '$1 February $2'],
    [/^(\d+) مارس (\d{4})$/, '$1 March $2'],
    [/^(\d+) أبريل (\d{4})$/, '$1 April $2'],
    [/^(\d+) مايو (\d{4})$/, '$1 May $2'],
    [/^(\d+) يونيو (\d{4})$/, '$1 June $2'],
    [/^(\d+) يوليو (\d{4})$/, '$1 July $2'],
    [/^(\d+) أغسطس (\d{4})$/, '$1 August $2'],
    [/^(\d+) سبتمبر (\d{4})$/, '$1 September $2'],
    [/^(\d+) أكتوبر (\d{4})$/, '$1 October $2'],
    [/^(\d+) نوفمبر (\d{4})$/, '$1 November $2'],
    [/^(\d+) ديسمبر$/, '$1 December'],
    [/^الشهادة صادرة (.+)$/, 'Certificate issued $1'],
    [/^شهادتك صادرة (.+)$/, 'certificate issued $1'],
    [/^شهادة QUREO (.+)$/, 'QUREO certificate $1'],
    [/^شهادة (.+) صادرة (.+) — تقدر تنزّلها على جهازك\.$/, '$1 certificate issued $2 — you can download it to your device.'],
    [/^شهادة (.+) — نزّلها على جهازك بضغطة واحدة\.$/, '$1 certificate — download it to your device in one tap.'],
    [/^بيتحدّث بعد ما تحل على منصة (.+)$/, 'updates after you solve on the $1 platform'],
    [/^مواد (.+)، ومرجع كل مادة وحجمها وحالتها\.$/, 'Subjects for $1, with each subject\'s source, size and status.'],
    [/^أهلًا،\s*(.+)$/, 'Welcome, $1'],
    [/^(\d+) فصل مكتمل من (\d+)$/, '$1 of $2 chapters done'],
    [/^فصل مكتمل من (\d+)$/, 'of $1 chapters done'],
    [/^(\d+) من (\d+)$/, '$1 of $2'],
    [/^(\d+) فصل$/, '$1 chapters'],
    [/^(\d+) مواد$/, '$1 subjects'],
    [/^(\d+) لغات$/, '$1 languages'],
    [/^(\d+) طالب$/, '$1 student'],
    [/^· باقي (\d+) يوم$/, '· $1 days left'],
    [/^باقي (\d+) يوم$/, '$1 days left'],
    [/^· باقي يوم$/, '· 1 day left'],
    [/^(\d+) دقيقة$/, '$1 min'],
    [/^(\d+) دقايق$/, '$1 min'],
    [/^حصة (\d+)$/, 'Session $1'],
    [/^امتحان (.+)$/, 'Exam $1'],
    [/^درس (.+)$/, 'Lesson $1'],
    [/^(\d+) ديسمبر$/, '$1 December'],
    [/^النهاردة\s+(\d{1,2}:\d{2})\s*م$/, 'Today $1 PM'],
    [/^النهاردة\s+(\d{1,2}:\d{2})\s*ص$/, 'Today $1 AM'],
    [/^أمس\s+(\d{1,2}:\d{2})\s*م$/, 'Yesterday $1 PM'],
    [/^أمس\s+(\d{1,2}:\d{2})\s*ص$/, 'Yesterday $1 AM'],
    [/^النهاردة\s+(.+)$/, 'Today $1'],
    [/^أمس\s+(.+)$/, 'Yesterday $1'],
    [/(\d{1,2}:\d{2})\s*م$/, '$1 PM'],
    [/(\d{1,2}:\d{2})\s*ص$/, '$1 AM'],
    [/^(\d+)\s*طالبًا$/, '$1 students'],
    [/^(\d+)\s*طالب$/, '$1 student'],
    [/^(\d+)\s*طلبة$/, '$1 students'],
    [/^(\d+)\s*زيارة$/, '$1 views'],
    [/^(\d+)\s*فصول$/, '$1 chapters'],
    [/^(\d+)\s*فصلًا$/, '$1 chapters'],
    [/^(\d+)\s*فصل$/, '$1 chapter'],
    [/^(\d+)\s*كتاب$/, '$1 books'],
    [/^(\d+)\s*درس$/, '$1 lessons'],
    [/^(\d+)\s*شهادة$/, '$1 certificates'],
    [/^(\d+)\s*امتحان$/, '$1 exams'],
    [/^(\d+)\s*لغات$/, '$1 languages'],
    [/^(\d+)\s*أسئلة في (\d+)\s*(?:دقيقة|دقائق)$/, '$1 questions in $2 minutes'],
    [/^(\d+)\s*سؤالًا في (\d+)\s*(?:دقيقة|دقائق)$/, '$1 questions in $2 minutes'],
    [/^(\d+)\s*طالب في القائمة الحالية\.$/, '$1 students in the current list.'],
    [/^الطلاب \((\d+)\)$/, 'Students ($1)'],
    [/^(\d+) حصة$/, '$1 sessions'],
    [/^كل الحصص \((\d+)\)$/, 'All sessions ($1)'],
    [/^حصص خلصت \((\d+)\)$/, 'Past sessions ($1)'],
    [/^(\d+) دقيقة$/, '$1 minutes'],
    [/^تعديل الحصة: (.+)$/, 'Edit session: $1'],
    [/^زرار «ادخل الحصة» بيفتح قبل الميعاد بـ(\d+) دقايق ويفضل شغال لحد آخر الحصة\.$/, 'The join button opens $1 minutes before the start and stays active until the end of the session.'],
    [/^هتفتح الساعة (.+)$/, 'Opens at $1'],
    [/^(\d+) غير مقروء$/, '$1 unread'],
    [/^(\d+) \/ (\d+) قرأوه$/, '$1 / $2 read'],
    [/^اتبعت الإشعار لـ(\d+) طالب\.$/, 'Notification sent to $1 students.'],
    [/^الحصة الجاية الساعة (.+)$/, 'Next session at $1'],
    [/^من (\d+) في العرض الحالي\.$/, 'out of $1 in the current view.'],
    [/^رصد (\d+) من (\d+)$/, 'graded $1 of $2'],
    [/^·\s*رصد (\d+) من (\d+)$/, '· graded $1 of $2'],
    [/^·\s*بدون شهادة$/, '· no certificate'],
    [/^·\s*(\d+) ديسمبر$/, '· $1 December'],
    [/^·\s*لم يُحدد$/, '· not set'],
    [/^(\d+)\s*طالبًا · افتح الكشف$/, '$1 students · open the list'],
    [/^(\d+)\s*طالبًا · افتح القائمة$/, '$1 students · open the list'],
    [/^(\d+)\s*طالبًا · افتح الكشف$/, '$1 students · open the list'],
    [/^·\s*(\d+)\s*طالب$/, '· $1 student'],
    [/^الحصة\s*([0-9–-]+)\s*·\s*(.+)$/, 'Session $1 · $2'],
    [/^(\d+) ديسمبر — (\d+) زيارة · (\d+) طالب$/, '$1 December — $2 views · $3 student'],
    [/^آخر نشاط النهاردة\s+(.+)$/, 'Last activity today $1']
  ];

  function norm(text) {
    return String(text == null ? '' : text)
      .replace(/[\u00A0\u2007\u202F]/g, ' ')      // مسافات غير قابلة للكسر
      .replace(/[\u200B\u200C\u200D\u200E\u200F\uFEFF]/g, '')  // محارف اتجاه مخفية
      .replace(/\s+/g, ' ')
      .trim();
  }

  function translate(raw) {
    var t = norm(raw);
    if (!t) return null;
    if (Object.prototype.hasOwnProperty.call(DICT, t)) return DICT[t];

    // عنوان الصفحة: "الإحصائيات — مسارك"
    var titleMatch = t.match(/^(.+?)\s*—\s*مسارك$/);
    if (titleMatch) {
      var head = translate(titleMatch[1]) || titleMatch[1];
      return head + ' — Masarek';
    }

    // أيام وأشهر: "الثلاثاء 8 ديسمبر 2026"
    var withDate = t;
    var changed = false;
    Object.keys(DAYS).forEach(function (k) {
      if (withDate.indexOf(k) === 0) { withDate = withDate.replace(k, DAYS[k]); changed = true; }
    });
    Object.keys(MONTHS).forEach(function (k) {
      if (withDate.indexOf(k) !== -1) { withDate = withDate.split(k).join(MONTHS[k]); changed = true; }
    });
    if (changed && !/[\u0600-\u06FF]/.test(withDate)) return withDate;

    // نص فيه أكتر من جملة: نترجم كل جملة لوحدها
    if (t.indexOf('. ') !== -1) {
      var sentences = t.split(/(?<=\.)\s+/);
      var done = sentences.map(function (one) { return translate(one); });
      if (done.every(function (x) { return x != null; })) return done.join(' ');
    }

    for (var i = 0; i < RULES.length; i += 1) {
      if (RULES[i][0].test(t)) {
        var out = t.replace(RULES[i][0], RULES[i][1]);
        if (Object.prototype.hasOwnProperty.call(DICT, out)) return DICT[out];
        // لو فاضل جزء عربي في الناتج، نجرّب نترجمه كمان مرة (زي «Session 1 · أولى ثانوي ٢»)
        if (/[\u0600-\u06FF]/.test(out) && out !== t) {
          var again = translate(out);
          if (again && again !== out) return again;
        }
        return out;
      }
    }

    // "16 زيارة · 1 طالب" وأمثالها: ترجمة أجزاء
    if (/·/.test(t)) {
      var parts = t.split('·').map(function (p) { return norm(p); });
      var translatedParts = parts.map(function (p) {
        if (!p) return '';
        var single = translate(p);
        return single || p;
      });
      var joined = translatedParts.filter(function (p) { return p !== ''; }).join(' · ');
      if (joined !== t) return joined;
    }
    // آخر محاولة: تواريخ فيها رقم + شهر جوه نص مختلط
    var fixed = t.replace(/(\d{1,2})\s+(يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر)/g, function (m, d, mon) {
      return d + ' ' + (MONTHS[mon] || mon);
    });
    if (fixed !== t && !/\d{1,2}\s+(يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر)/.test(fixed)) return fixed;
    return null;
  }

  /* ------------------------------- التطبيق ------------------------------- */

  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, CODE: 1, PRE: 1 };
  var ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'data-confirm'];

  function translateNode(node) {
    var parent = node.parentElement;
    if (!parent) return;
    if (SKIP_TAGS[parent.tagName]) return;
    if (parent.closest('[data-i18n-skip]')) return;
    var value = node.nodeValue;
    if (!value || !/[\u0600-\u06FF]/.test(value)) return;
    var out = translate(value);
    if (out != null && out !== norm(value)) {
      // نحافظ على المسافات حول النص
      var lead = value.match(/^\s*/)[0];
      var tail = value.match(/\s*$/)[0];
      node.nodeValue = lead + out + tail;
    }
  }

  function walk(root) {
    if (!root) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(translateNode);
  }

  function translateAttrs(root) {
    var els = root.querySelectorAll('[placeholder], [title], [aria-label], [alt], [data-confirm]');
    for (var i = 0; i < els.length; i += 1) {
      for (var a = 0; a < ATTRS.length; a += 1) {
        var attr = ATTRS[a];
        var val = els[i].getAttribute(attr);
        if (!val || !/[\u0600-\u06FF]/.test(val)) continue;
        var out = translate(val);
        if (out != null) els[i].setAttribute(attr, out);
      }
    }
  }

  function current() {
    try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'ar'; } catch (e) { return 'ar'; }
  }

  function setDir(lang) {
    var html = document.documentElement;
    html.setAttribute('lang', lang === 'en' ? 'en' : 'ar');
    html.setAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
    html.setAttribute('data-lang', lang);
  }

  function label(lang) {
    var btn = document.getElementById('lang-toggle');
    if (!btn) return;
    btn.textContent = lang === 'en' ? 'ع' : 'EN';
    btn.setAttribute('aria-label', lang === 'en' ? 'التبديل إلى العربية' : 'Switch to English');
    btn.setAttribute('title', lang === 'en' ? 'التبديل إلى العربية' : 'Switch to English');
  }

  function apply(lang) {
    setDir(lang);
    label(lang);
    document.documentElement.setAttribute('data-i18n', '1');
    if (lang !== 'en') return;
    if (document.title) {
      var titleOut = translate(document.title);
      if (titleOut) document.title = titleOut;
    }
    walk(document.body);
    translateAttrs(document.body);
  }

  function boot() {
    apply(current());
    document.addEventListener('click', function (event) {
      var btn = event.target && event.target.closest ? event.target.closest('#lang-toggle') : null;
      if (!btn) return;
      var next = current() === 'en' ? 'ar' : 'en';
      try { localStorage.setItem(KEY, next); } catch (e) {}
      if (next === 'ar') { window.location.reload(); return; }
      apply('en');
    });
  }

  window.MasarekI18n = { apply: apply, translate: translate, current: current };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
