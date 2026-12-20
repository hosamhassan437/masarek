-- مسارك — مخطط قاعدة البيانات (Postgres / Neon)
-- كل الجداول idempotent: التشغيل أكتر من مرة آمن.

CREATE TABLE IF NOT EXISTS classes (
  id        SERIAL PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,
  grade     TEXT NOT NULL DEFAULT '',
  sort      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS users (
  id                    SERIAL PRIMARY KEY,
  code                  TEXT NOT NULL UNIQUE,
  name                  TEXT NOT NULL,
  role                  TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student','teacher')),
  class_id              INTEGER REFERENCES classes(id) ON DELETE SET NULL,
  password_hash         TEXT NOT NULL,
  -- كلمة السر الأولية تتحفظ كنص لغاية أول دخول ناجح بس (عشان المعلم يطبع كشف الحسابات)، وبعدها تتمسح.
  initial_password      TEXT,
  must_change_password  BOOLEAN NOT NULL DEFAULT TRUE,
  active                BOOLEAN NOT NULL DEFAULT TRUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_class_idx ON users (class_id);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,           -- sha256 للتوكن (التوكن نفسه في الكوكي بس)
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS courses (
  id        SERIAL PRIMARY KEY,
  class_id  INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  subject   TEXT NOT NULL,
  source    TEXT NOT NULL DEFAULT '',
  size      TEXT NOT NULL DEFAULT '',
  status    TEXT NOT NULL DEFAULT 'جارٍ',
  sort      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS exams (
  id           SERIAL PRIMARY KEY,
  class_id     INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  subject      TEXT NOT NULL DEFAULT '',
  details      TEXT NOT NULL DEFAULT '',
  exam_date    DATE,
  starts_at    TIME,
  duration_min INTEGER,
  status       TEXT NOT NULL DEFAULT 'لم يُحدد',   -- تم | قريبًا | لم يُحدد
  max_score    INTEGER NOT NULL DEFAULT 10,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS exams_class_idx ON exams (class_id);

CREATE TABLE IF NOT EXISTS grades (
  id          SERIAL PRIMARY KEY,
  exam_id     INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score       NUMERIC(5,2),
  note        TEXT NOT NULL DEFAULT '',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (exam_id, student_id)
);

CREATE TABLE IF NOT EXISTS events (
  id         SERIAL PRIMARY KEY,
  title      TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'جلسة',     -- جلسة | تسليم | أخرى
  event_date DATE NOT NULL,
  class_id   INTEGER REFERENCES classes(id) ON DELETE SET NULL,  -- فاضي = كل الفصول
  done       BOOLEAN NOT NULL DEFAULT FALSE,
  note       TEXT NOT NULL DEFAULT '',
  sort       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS events_date_idx ON events (event_date);

CREATE TABLE IF NOT EXISTS qureo_progress (
  student_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  track           TEXT NOT NULL DEFAULT 'QUREO — مسار جافاسكريبت',
  chapters_done   INTEGER NOT NULL DEFAULT 0,
  chapters_total  INTEGER NOT NULL DEFAULT 42,
  certificate_on  DATE,
  status          TEXT NOT NULL DEFAULT 'جارٍ',   -- مكتمل | جارٍ | لم يبدأ
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS timetable (
  id          SERIAL PRIMARY KEY,
  weekday     INTEGER NOT NULL,          -- 0=الأحد 1=الاثنين 2=الثلاثاء 3=الأربعاء 4=الخميس
  period      TEXT NOT NULL,
  subject     TEXT NOT NULL,
  class_label TEXT NOT NULL DEFAULT '',
  sort        INTEGER NOT NULL DEFAULT 0
);

-- اختياري: حساب الطالب على منصة QUREO (بيتضاف لو الجدول موجود بالفعل).
-- تحذير: qureo_password بيتخزن كنص. ما تحطش فيه أي كلمة سر قبل ما نتفق على تشفيرها
-- (أو نستخدمها لحظة الدخول بس وتمسح بعدها).
ALTER TABLE users ADD COLUMN IF NOT EXISTS qureo_username TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS qureo_password TEXT;

-- مواد كل فصل: إعداد في القاعدة (مش hardcoded) — بيتظبط من صفحة «المنهج» في لوحة المعلم.
CREATE TABLE IF NOT EXISTS class_subjects (
  id           SERIAL PRIMARY KEY,
  class_id     INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  subject_key  TEXT NOT NULL,                 -- qureo | sprix | ...
  name         TEXT NOT NULL,
  platform     TEXT NOT NULL DEFAULT '',
  unit_label   TEXT NOT NULL DEFAULT 'فصل',
  units_total  INTEGER NOT NULL DEFAULT 0,
  enabled      BOOLEAN NOT NULL DEFAULT TRUE,
  sort         INTEGER NOT NULL DEFAULT 0,
  UNIQUE (class_id, subject_key)
);
CREATE INDEX IF NOT EXISTS class_subjects_class_idx ON class_subjects (class_id);

-- تقدّم الطالب في أي مادة مش QUREO (QUREO ليه جدول qureo_progress زي ما هو).
CREATE TABLE IF NOT EXISTS subject_progress (
  student_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_key  TEXT NOT NULL,
  done         INTEGER NOT NULL DEFAULT 0,
  total        INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'لم يبدأ',
  note         TEXT NOT NULL DEFAULT '',
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, subject_key)
);

-- مزامنة تقدّم QUREO: أعمدة إضافية على qureo_progress + جدول تقارير التشغيل.
ALTER TABLE qureo_progress ADD COLUMN IF NOT EXISTS diamonds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE qureo_progress ADD COLUMN IF NOT EXISTS diamonds_total INTEGER NOT NULL DEFAULT 0;
ALTER TABLE qureo_progress ADD COLUMN IF NOT EXISTS last_activity TIMESTAMPTZ;
ALTER TABLE qureo_progress ADD COLUMN IF NOT EXISTS synced_at TIMESTAMPTZ;
ALTER TABLE qureo_progress ADD COLUMN IF NOT EXISTS sync_error TEXT;
ALTER TABLE qureo_progress ADD COLUMN IF NOT EXISTS section_id INTEGER;
ALTER TABLE qureo_progress ADD COLUMN IF NOT EXISTS course_code TEXT;

-- كلمة سر QUREO مشفّرة (AES-256-GCM بمفتاح من QUREO_ENC_KEY). عمود qureo_password القديم مش بنستخدمه.
ALTER TABLE users ADD COLUMN IF NOT EXISTS qureo_password_enc TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS qureo_sync_disabled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS qureo_sync_runs (
  id           SERIAL PRIMARY KEY,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ,
  trigger_by   TEXT NOT NULL DEFAULT 'admin',   -- admin | token | cli
  requested    INTEGER NOT NULL DEFAULT 0,
  ok_count     INTEGER NOT NULL DEFAULT 0,
  fail_count   INTEGER NOT NULL DEFAULT 0,
  skipped      INTEGER NOT NULL DEFAULT 0,
  stopped      TEXT NOT NULL DEFAULT '',        -- سبب التوقف لو حصل
  report       JSONB NOT NULL DEFAULT '[]'::jsonb
);

-- شهادة الطالب كصورة محفوظة عندنا (ملف واحد لكل طالب)، بتتقدّم من غير أي اعتماد على QUREO.
CREATE TABLE IF NOT EXISTS certificates (
  student_id  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  filename    TEXT NOT NULL DEFAULT '',
  mime_type   TEXT NOT NULL DEFAULT 'image/png',
  byte_size   INTEGER NOT NULL DEFAULT 0,
  sha256      TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL DEFAULT 'import',
  uploaded_by TEXT NOT NULL DEFAULT '',
  image_data  BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- مساعد «فكر»: محادثة كل طالب مع المساعد الدراسي
CREATE TABLE IF NOT EXISTS assistant_messages (
  id          SERIAL PRIMARY KEY,
  student_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content     TEXT NOT NULL,
  tokens_in   INTEGER NOT NULL DEFAULT 0,
  tokens_out  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_messages_student_idx ON assistant_messages (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS assistant_messages_day_idx ON assistant_messages (created_at) WHERE role = 'user';

-- الكتب المدرسية: ملف PDF لكل فصل، محفوظ في القاعدة (خطة Render المجانية مالهاش قرص دائم)
CREATE TABLE IF NOT EXISTS books (
  id          SERIAL PRIMARY KEY,
  class_id    INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  filename    TEXT NOT NULL,
  mime_type   TEXT NOT NULL DEFAULT 'application/pdf',
  byte_size   INTEGER NOT NULL DEFAULT 0,
  sha256      TEXT NOT NULL DEFAULT '',
  sort        INTEGER NOT NULL DEFAULT 0,
  data        BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS books_class_idx ON books (class_id, sort, id);


-- نصوص الكتب المدرسية مقسّمة لمقاطع، عشان «فكر» يجاوب من الكتاب نفسه (بحث محلي بالكلمات، من غير embeddings)
CREATE TABLE IF NOT EXISTS public.book_chunks (
  id         SERIAL PRIMARY KEY,
  book_id    INTEGER NOT NULL,
  class_id   INTEGER NOT NULL,
  book_title TEXT NOT NULL DEFAULT '',
  idx        INTEGER NOT NULL DEFAULT 0,
  heading    TEXT NOT NULL DEFAULT '',
  content    TEXT NOT NULL,
  norm       TEXT NOT NULL,
  fts        tsvector GENERATED ALWAYS AS (to_tsvector('simple', norm)) STORED
);
CREATE INDEX IF NOT EXISTS book_chunks_fts_idx ON public.book_chunks USING gin (fts);
CREATE INDEX IF NOT EXISTS book_chunks_class_idx ON public.book_chunks (class_id, book_id);

-- مسارات الصف الثاني (هندسة / علوم طبية / فنون / أدب / إدارة أعمال ...) — المعلم بيضيف ويعدّل من اللوحة
CREATE TABLE IF NOT EXISTS public.tracks (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  sort       INTEGER NOT NULL DEFAULT 0,
  subject    TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS track_id INTEGER REFERENCES public.tracks(id) ON DELETE SET NULL;
-- الأسماء الرسمية من الأستاذ حسام (الترتيب مهم). الجدول مرن: أي مسار جديد يتضاف من اللوحة.
INSERT INTO public.tracks (name, sort) VALUES
  ('مسار الطب وعلوم الحياة', 10),
  ('مسار الهندسة وعلوم الحاسب', 20),
  ('مسار الأعمال', 30),
  ('مسار الآداب والفنون', 40)
ON CONFLICT (name) DO NOTHING;

-- الدروس والفيديوهات: المعلم بيرفع بنفسه (يوتيوب لينك / PDF مرفوع / لينك خارجي)
CREATE TABLE IF NOT EXISTS public.lessons (
  id          SERIAL PRIMARY KEY,
  title       TEXT NOT NULL,
  class_id    INTEGER REFERENCES public.classes(id) ON DELETE CASCADE,
  subject     TEXT NOT NULL DEFAULT '',
  unit        TEXT NOT NULL DEFAULT '',
  kind        TEXT NOT NULL DEFAULT 'youtube' CHECK (kind IN ('youtube','pdf','link')),
  url         TEXT NOT NULL DEFAULT '',
  file_name   TEXT NOT NULL DEFAULT '',
  mime_type   TEXT NOT NULL DEFAULT '',
  data        BYTEA,
  description TEXT NOT NULL DEFAULT '',
  sort        INTEGER NOT NULL DEFAULT 0,
  published   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lessons_class_idx ON public.lessons (class_id, published, sort);

-- إحصائيات الاستخدام: تسجيل الدخول وزيارات الصفحات (أرقام حقيقية من المنصة، مش زوار عشوائيين).
-- الكتابة بتحصل في الخلفية على دفعات (src/analytics.js)، والأقدم من 90 يوم بيتمسح تلقائيًا.
CREATE TABLE IF NOT EXISTS public.analytics_events (
  id         BIGSERIAL PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('login','page_view')),
  user_id    INTEGER REFERENCES public.users(id) ON DELETE SET NULL,
  path       TEXT NOT NULL DEFAULT '',
  status     INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS analytics_events_created_idx ON public.analytics_events (created_at DESC);
CREATE INDEX IF NOT EXISTS analytics_events_kind_idx ON public.analytics_events (kind, created_at DESC);
CREATE INDEX IF NOT EXISTS analytics_events_user_idx ON public.analytics_events (user_id, created_at DESC);

-- الحصص المباشرة: المعلم بيلصق لينك الميتنج (Google Meet / Zoom / Teams)، والطالب بيدخل من تاب الحصص.
-- اللينك بيتخزن زي ما هو (https بس)، ونفس اللينك ينفع يتكرر على حصص كتير.
CREATE TABLE IF NOT EXISTS public.live_sessions (
  id           SERIAL PRIMARY KEY,
  title        TEXT NOT NULL,
  class_id     INTEGER REFERENCES public.classes(id) ON DELETE CASCADE,  -- فاضي = كل الفصول
  starts_at    TIMESTAMPTZ NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 60,
  join_url     TEXT NOT NULL,
  note         TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_sessions_starts_idx ON public.live_sessions (starts_at);
CREATE INDEX IF NOT EXISTS live_sessions_class_idx ON public.live_sessions (class_id, starts_at);

-- إشعارات داخل المنصة: بتتولد تلقائيًا لما المعلم ينشر درس/كتاب/امتحان/موعد/حصة، أو يدويًا كإعلان.
CREATE TABLE IF NOT EXISTS public.notifications (
  id          SERIAL PRIMARY KEY,
  student_id  INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL DEFAULT 'announce',   -- lesson | book | exam | event | session | announce
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  link        TEXT NOT NULL DEFAULT '',
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  dedupe_key  TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_idx ON public.notifications (student_id, dedupe_key) WHERE dedupe_key <> '';
CREATE INDEX IF NOT EXISTS notifications_student_idx ON public.notifications (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_unread_idx ON public.notifications (student_id) WHERE read_at IS NULL;

-- مفاتيح مزوّدي «فكر» (مشفّرة) — بتتضاف من لوحة المعلم ومش بتتطبع في أي لوج.
CREATE TABLE IF NOT EXISTS public.assistant_keys (
  provider    TEXT PRIMARY KEY,               -- gemini | openai | anthropic
  key_enc     TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- عدّاد استخدام بسيط لكل مزوّد (عدد الطلبات والتوكنز) عشان نعرف نقرب من الحد.
CREATE TABLE IF NOT EXISTS public.assistant_usage (
  id          SERIAL PRIMARY KEY,
  provider    TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT 'student',
  tokens_in   INTEGER NOT NULL DEFAULT 0,
  tokens_out  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_usage_day_idx ON public.assistant_usage (created_at DESC, provider);

-- ============================================================
-- [20261221] سلة محذوفين: حذف الطالب بقى soft delete (deleted_at)
-- بدل المسح النهائي، عشان يقدر يرجّعه من تاب «المحذوفين».
-- ============================================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
-- الكود كان UNIQUE على مستوى الجدول. بقى فريد بين الطلبة اللي مش محذوفين بس،
-- عشان لو طالب اتمسح نقدر نضيف طالب جديد بنفس الكود من غير تعارض.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_code_key;
CREATE UNIQUE INDEX IF NOT EXISTS users_code_live_uniq ON users (code) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS users_deleted_idx ON users (deleted_at) WHERE deleted_at IS NOT NULL;
