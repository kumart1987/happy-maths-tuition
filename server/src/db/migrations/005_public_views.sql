-- 005_public_views.sql: Read-only views in public schema (hmt_*) for easy viewing in Supabase Dashboard
-- Access is restricted to postgres & service_role (never anon/authenticated).

CREATE OR REPLACE VIEW public.hmt_profiles AS
  SELECT id, role, full_name, mobile, must_change_password, active, created_at, updated_at
  FROM hmt.profiles;

CREATE OR REPLACE VIEW public.hmt_tutors AS SELECT * FROM hmt.tutors;
CREATE OR REPLACE VIEW public.hmt_batches AS SELECT * FROM hmt.batches;
CREATE OR REPLACE VIEW public.hmt_families AS SELECT * FROM hmt.families;
CREATE OR REPLACE VIEW public.hmt_students AS SELECT * FROM hmt.students;
CREATE OR REPLACE VIEW public.hmt_attendance AS SELECT * FROM hmt.attendance;
CREATE OR REPLACE VIEW public.hmt_leave_requests AS SELECT * FROM hmt.leave_requests;
CREATE OR REPLACE VIEW public.hmt_fee_invoices AS SELECT * FROM hmt.v_invoice_summary;
CREATE OR REPLACE VIEW public.hmt_payments AS SELECT * FROM hmt.payments;
CREATE OR REPLACE VIEW public.hmt_salary_runs AS SELECT * FROM hmt.salary_runs;
CREATE OR REPLACE VIEW public.hmt_tests AS SELECT * FROM hmt.tests;
CREATE OR REPLACE VIEW public.hmt_marks AS SELECT * FROM hmt.marks;
CREATE OR REPLACE VIEW public.hmt_homework AS SELECT * FROM hmt.homework;
CREATE OR REPLACE VIEW public.hmt_submissions AS SELECT * FROM hmt.submissions;
CREATE OR REPLACE VIEW public.hmt_message_templates AS SELECT * FROM hmt.message_templates;
CREATE OR REPLACE VIEW public.hmt_message_log AS SELECT * FROM hmt.message_log;
CREATE OR REPLACE VIEW public.hmt_audit_log AS SELECT * FROM hmt.audit_log;

DO $$
DECLARE
  v text;
BEGIN
  FOREACH v IN ARRAY ARRAY[
    'hmt_profiles','hmt_tutors','hmt_batches','hmt_families','hmt_students',
    'hmt_attendance','hmt_leave_requests','hmt_fee_invoices','hmt_payments',
    'hmt_salary_runs','hmt_tests','hmt_marks','hmt_homework','hmt_submissions',
    'hmt_message_templates','hmt_message_log','hmt_audit_log'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', v);
    EXECUTE format('GRANT SELECT ON public.%I TO postgres, service_role', v);
  END LOOP;
END $$;
