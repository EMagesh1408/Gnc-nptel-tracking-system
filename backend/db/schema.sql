-- =====================================================================================================
-- NPTEL Tracking & Management System : database tables for Supabase (PostgreSQL)
--
-- The server runs this file by itself every time it starts (every statement is safe to repeat), so you
-- normally do nothing. You can also paste the whole file into  Supabase -> SQL Editor -> Run.
-- =====================================================================================================

-- ---- accounts (Admin, HOD, Staff). Only a bcrypt hash of the password is ever stored. ----------------
create table if not exists users (
  id                  uuid primary key default gen_random_uuid(),
  name                text        not null check (char_length(name) between 1 and 80),   -- account label
  full_name           text        not null default '',                                  -- the real person's name
  username            text        unique,                                               -- lower-case sign-in key
  username_display    text        not null default '',                                  -- as typed by the admin
  avatar              text        not null default '',                                  -- small profile photo (data URL)
  email               text,                                                             -- legacy accounts only
  password            text        not null,
  role                text        not null check (role in ('staff', 'hod', 'admin')),
  school              text,
  department          text,
  programme           text,
  active              boolean     not null default true,
  password_changed_at timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists users_email_idx on users (email);
create index if not exists users_org_idx   on users (school, department);

-- ---- NPTEL sessions such as "2026-27 July-December" ---------------------------------------------------
create table if not exists sessions (
  id         uuid primary key default gen_random_uuid(),
  name       text        not null unique,
  created_by uuid        references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---- programmes added by the admin (the built-in ones live in the code) -------------------------------
create table if not exists programmes (
  id         uuid primary key default gen_random_uuid(),
  school     text        not null,
  department text        not null check (char_length(department) <= 90),
  degrees    text[]      not null default '{}',
  created_by uuid        references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school, department)
);

-- ---- course catalogue (drop-down list for Staff / HOD) ------------------------------------------------
create table if not exists courses (
  id         uuid primary key default gen_random_uuid(),
  school     text        not null,
  department text        not null,
  name       text        not null check (char_length(name) <= 120),
  name_key   text        not null,
  created_by uuid        references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school, department, name_key)
);

-- ---- students: one row per person ---------------------------------------------------------------------
create table if not exists students (
  id              uuid primary key default gen_random_uuid(),
  register_number text        not null unique,
  name            text        not null,
  school          text        not null,
  department      text        not null,
  programme       text        not null default '',
  academic_year   text        not null,
  batch           text        not null default '',
  year            text        not null,
  section         text        not null default '',
  created_by      uuid        references users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists students_scope_idx on students (school, department, programme, academic_year, year);
create index if not exists students_created_idx on students (created_at desc);

-- ---- NPTEL course records: many per student -----------------------------------------------------------
create table if not exists nptel_records (
  id                        uuid primary key default gen_random_uuid(),
  seq                       bigint generated always as identity,                      -- keeps the order they were added
  student_id                uuid        not null references students (id) on delete cascade,
  course_name               text        not null,
  course_id                 text        not null default '',
  course_duration           text        not null default '',                          -- always "<n> Weeks"
  session                   text        not null default '',
  online_platform           text        not null default 'SWAYAM-NPTEL',
  semester                  text        not null default '',
  exam_date                 timestamptz,
  credit                    double precision,
  course_start_date         timestamptz,
  course_end_date           timestamptz,
  instructor_institute      text        not null default '',
  enrollment_status         boolean     not null default false,
  assignment_status         text        not null default 'Not Started' check (assignment_status in ('Not Started', 'In Progress', 'Completed')),
  exam_registration_status  boolean     not null default false,
  exam_fee_status           text        not null default '' check (exam_fee_status in ('', 'Paid', 'Not Paid')),
  exam_status               text        not null default '' check (exam_status in ('', 'Attended', 'Absent')),
  certificate_status        text        not null default 'Not Qualified'
                            check (certificate_status in ('Not Qualified', 'Qualified', 'Withheld', 'Exam Passed - Assignment Failed')),
  score                     double precision check (score is null or (score >= 0 and score <= 100)),
  grade                     text        not null default '',
  certificate_doc_url       text        not null default '',                          -- "db:<id>" of certificate_files
  certificate_file_name     text        not null default '',
  certificate_received_date timestamptz,
  verified                  boolean     not null default false,
  verified_at               timestamptz,
  certificate_source        text        not null default '' check (certificate_source in ('', 'staff', 'student')),
  top_performer             boolean     not null default false,
  remarks                   text        not null default '',
  status                    text        not null default 'Not Enrolled'
                            check (status in ('Not Enrolled', 'Enrolled', 'Course Completed', 'Exam Registered', 'Exam Attended', 'Qualified')),
  added_by                  uuid        references users (id) on delete set null,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);
-- National NPTEL rank (1-5). A course is a "top performer" only when it is Qualified AND has a rank from 1 to 5.
alter table nptel_records add column if not exists national_rank smallint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'nptel_records_national_rank_chk') then
    alter table nptel_records add constraint nptel_records_national_rank_chk check (national_rank is null or national_rank between 1 and 5);
  end if;
end $$;
-- Exam fees ("Paid" = registered for the exam, "Not Paid" = not registered yet, '' = not decided).
-- Existing rows: a record already marked exam-registered must have paid, so backfill it as Paid.
alter table nptel_records add column if not exists exam_fee_status text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'nptel_records_exam_fee_status_chk') then
    alter table nptel_records add constraint nptel_records_exam_fee_status_chk check (exam_fee_status in ('', 'Paid', 'Not Paid'));
  end if;
end $$;
update nptel_records set exam_fee_status = 'Paid' where exam_fee_status = '' and exam_registration_status;
create index if not exists nptel_records_student_idx on nptel_records (student_id, seq);
create index if not exists nptel_records_session_idx on nptel_records (session);
-- The same course cannot be recorded twice for one student in the same session (capitals and extra spaces are
-- ignored). The same course in a different session is fine.
create unique index if not exists nptel_records_course_session_uniq on nptel_records (
  student_id,
  lower(regexp_replace(btrim(course_name), '\s+', ' ', 'g')),
  lower(regexp_replace(btrim(session), '\s+', ' ', 'g'))
);

-- ---- certificate files (10-100 KB each) kept inside the database ---------------------------------------
create table if not exists certificate_files (
  id            uuid primary key default gen_random_uuid(),
  data          bytea       not null,
  content_type  text        not null,
  size          integer     not null,
  original_name text        not null default '',
  student_id    uuid        references students (id) on delete cascade,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists certificate_files_student_idx on certificate_files (student_id);

-- ---- audit log: who changed what (entries older than one year are removed automatically) --------------
create table if not exists audit_logs (
  id         uuid primary key default gen_random_uuid(),
  at         timestamptz not null default now(),
  actor      uuid,
  actor_name text not null default '',
  role       text not null default '',
  action     text not null,
  target     text not null default '',
  detail     text not null default '',
  ip         text not null default ''
);
create index if not exists audit_logs_at_idx on audit_logs (at desc);

-- ---- keep updated_at correct on every change ----------------------------------------------------------
create or replace function set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['users', 'sessions', 'programmes', 'courses', 'students', 'nptel_records', 'certificate_files']
  loop
    execute format('drop trigger if exists %I on %I', t || '_set_updated_at', t);
    execute format('create trigger %I before update on %I for each row execute function set_updated_at()', t || '_set_updated_at', t);
  end loop;
end $$;

-- ---- SECURITY: Supabase publishes every table in the "public" schema through its web API, readable with the
-- public "anon" key. These tables hold student data and password hashes, so they are locked completely:
-- row level security is ON with no policies, and the API roles get no rights. Only this server (which connects
-- with the database password) can read or write them.
do $$
declare t text;
begin
  foreach t in array array['users', 'sessions', 'programmes', 'courses', 'students', 'nptel_records', 'certificate_files', 'audit_logs']
  loop
    execute format('alter table %I enable row level security', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on table %I from anon', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on table %I from authenticated', t);
    end if;
  end loop;
end $$;
