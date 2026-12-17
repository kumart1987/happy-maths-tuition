-- 001_init.sql: Core schema for Happy Maths Tuition (HMT)
-- Conventions: UUID primary keys, created_at & updated_at on every table,
-- money in paise (integers), dates as date, timestamps as timestamptz, soft delete via deleted_at.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Automatic updated_at trigger function
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL CHECK (role IN ('admin', 'tutor', 'family')),
  full_name text NOT NULL,
  mobile text NOT NULL,
  password_hash text NOT NULL,
  must_change_password boolean NOT NULL DEFAULT true,
  failed_login_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (role, mobile)
);

CREATE TABLE IF NOT EXISTS tutors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  name text NOT NULL,
  mobile text NOT NULL,
  email text,
  dob date,
  address text,
  qualification text,
  experience text,
  subjects text,
  joining_date date,
  emergency_name text,
  emergency_mobile text,
  payment_details text,
  pay_type text NOT NULL DEFAULT 'Monthly' CHECK (pay_type IN ('Monthly', 'Hourly')),
  rate_paise integer NOT NULL DEFAULT 0 CHECK (rate_paise >= 0),
  hours_this_month numeric(6,2) NOT NULL DEFAULT 0 CHECK (hours_this_month >= 0),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tutor_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id uuid NOT NULL REFERENCES tutors(id) ON DELETE CASCADE,
  pay_type text NOT NULL CHECK (pay_type IN ('Monthly', 'Hourly')),
  amount_paise integer NOT NULL CHECK (amount_paise >= 0),
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  days text NOT NULL DEFAULT '',
  time_label text NOT NULL DEFAULT '',
  tutor_id uuid REFERENCES tutors(id) ON DELETE RESTRICT,
  fee_type text NOT NULL DEFAULT 'Monthly' CHECK (fee_type IN ('Monthly', 'Hourly')),
  fee_amount_paise integer NOT NULL DEFAULT 0 CHECK (fee_amount_paise >= 0),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS families (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  parent_name text NOT NULL,
  whatsapp_mobile text NOT NULL UNIQUE,
  address text,
  consent_at timestamptz,
  consent_method text,
  opted_out boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id uuid NOT NULL REFERENCES families(id) ON DELETE RESTRICT,
  batch_id uuid REFERENCES batches(id) ON DELETE SET NULL,
  name text NOT NULL,
  class_level text NOT NULL DEFAULT 'Class 6',
  dob date,
  school text,
  student_mobile text,
  address text,
  emergency_name text,
  emergency_mobile text,
  health_notes text,
  joining_date date,
  discount_type text NOT NULL DEFAULT '₹' CHECK (discount_type IN ('₹', '%')),
  discount_value numeric(10,2) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  discount_reason text,
  hours_this_month numeric(6,2) NOT NULL DEFAULT 0 CHECK (hours_this_month >= 0),
  arrears_paise integer NOT NULL DEFAULT 0 CHECK (arrears_paise >= 0),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  attendance_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('present', 'absent', 'late', 'leave')),
  hours numeric(5,2) NOT NULL DEFAULT 1 CHECK (hours >= 0),
  marked_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, batch_id, attendance_date)
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  from_date date NOT NULL,
  to_date date NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (to_date >= from_date)
);

CREATE TABLE IF NOT EXISTS fee_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  month char(7) NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  batch_id uuid REFERENCES batches(id) ON DELETE SET NULL,
  gross_paise integer NOT NULL DEFAULT 0 CHECK (gross_paise >= 0),
  discount_paise integer NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  arrears_paise integer NOT NULL DEFAULT 0 CHECK (arrears_paise >= 0),
  net_paise integer NOT NULL DEFAULT 0 CHECK (net_paise >= 0),
  hours numeric(6,2) NOT NULL DEFAULT 0 CHECK (hours >= 0),
  hours_override numeric(6,2) CHECK (hours_override >= 0),
  locked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, month)
);

CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES fee_invoices(id) ON DELETE CASCADE,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  paid_on date NOT NULL DEFAULT CURRENT_DATE,
  mode text NOT NULL CHECK (mode IN ('UPI', 'Cash', 'Bank transfer')),
  recorded_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS salary_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id uuid NOT NULL REFERENCES tutors(id) ON DELETE CASCADE,
  month char(7) NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  pay_type text NOT NULL CHECK (pay_type IN ('Monthly', 'Hourly')),
  hours numeric(6,2) NOT NULL DEFAULT 0 CHECK (hours >= 0),
  rate_paise integer NOT NULL DEFAULT 0 CHECK (rate_paise >= 0),
  base_paise integer NOT NULL DEFAULT 0 CHECK (base_paise >= 0),
  bonus_paise integer NOT NULL DEFAULT 0 CHECK (bonus_paise >= 0),
  deduction_paise integer NOT NULL DEFAULT 0 CHECK (deduction_paise >= 0),
  net_paise integer NOT NULL DEFAULT 0 CHECK (net_paise >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
  paid_on date,
  mode text CHECK (mode IN ('UPI', 'Cash', 'Bank transfer')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tutor_id, month)
);

CREATE TABLE IF NOT EXISTS tests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid REFERENCES batches(id) ON DELETE SET NULL,
  name text NOT NULL,
  test_date date NOT NULL DEFAULT CURRENT_DATE,
  max_marks numeric(6,2) NOT NULL CHECK (max_marks > 0),
  created_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS marks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id uuid NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  marks numeric(6,2) CHECK (marks >= 0),
  absent boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (test_id, student_id)
);

CREATE TABLE IF NOT EXISTS homework (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid REFERENCES batches(id) ON DELETE SET NULL,
  title text NOT NULL,
  instructions text NOT NULL DEFAULT '',
  due_date date NOT NULL,
  attachment_path text,
  created_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  homework_id uuid NOT NULL REFERENCES homework(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'submitted', 'late', 'redo', 'completed')),
  remarks text,
  submitted_at timestamptz,
  reviewed_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (homework_id, student_id)
);

CREATE TABLE IF NOT EXISTS submission_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  original_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS message_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  name text NOT NULL,
  body text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  meta_template_name text,
  meta_status text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS message_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  audience text NOT NULL,
  recipient_type text NOT NULL,
  recipient_id uuid,
  recipient_name text,
  recipient_mobile text,
  template_id uuid REFERENCES message_templates(id) ON DELETE SET NULL,
  body text NOT NULL,
  mode text NOT NULL DEFAULT 'click_to_send',
  status text NOT NULL DEFAULT 'opened_whatsapp',
  sent_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  from_date date NOT NULL,
  to_date date NOT NULL,
  resume_date date NOT NULL,
  created_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (to_date >= from_date)
);

CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  table_name text NOT NULL,
  record_id uuid,
  before_data jsonb,
  after_data jsonb,
  at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_students_family ON students(family_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_students_batch ON students(batch_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_attendance_date_batch ON attendance(attendance_date, batch_id);
CREATE INDEX IF NOT EXISTS idx_leave_status ON leave_requests(status, student_id);
CREATE INDEX IF NOT EXISTS idx_fee_invoices_month ON fee_invoices(month, student_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_submissions_hw ON submissions(homework_id, student_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_at ON audit_log(at DESC);

-- Attach updated_at triggers
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'profiles','tutors','tutor_rates','batches','families','students',
    'attendance','leave_requests','fee_invoices','payments','salary_runs',
    'tests','marks','homework','submissions','submission_files',
    'message_templates','message_log','holidays','settings'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON %I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t, t);
  END LOOP;
END $$;
