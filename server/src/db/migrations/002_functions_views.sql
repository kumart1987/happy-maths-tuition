-- 002_functions_views.sql: Derived views & atomic database functions (Section 6.2 & 6.4)

-- Derived invoice balance & status view
CREATE OR REPLACE VIEW v_invoice_summary AS
SELECT
  fi.id,
  fi.student_id,
  fi.month,
  fi.batch_id,
  fi.gross_paise,
  fi.discount_paise,
  fi.arrears_paise,
  fi.net_paise,
  fi.hours,
  fi.hours_override,
  fi.locked,
  COALESCE(p.paid_paise, 0)::integer AS paid_paise,
  GREATEST(0, fi.arrears_paise + fi.net_paise - COALESCE(p.paid_paise, 0))::integer AS pending_paise,
  CASE
    WHEN GREATEST(0, fi.arrears_paise + fi.net_paise - COALESCE(p.paid_paise, 0)) = 0 THEN 'Paid'
    WHEN fi.arrears_paise > COALESCE(p.paid_paise, 0) THEN 'Overdue'
    WHEN COALESCE(p.paid_paise, 0) > 0 THEN 'Part paid'
    ELSE 'Due'
  END AS fee_status,
  fi.created_at,
  fi.updated_at
FROM fee_invoices fi
LEFT JOIN (
  SELECT invoice_id, SUM(amount_paise)::integer AS paid_paise
  FROM payments
  GROUP BY invoice_id
) p ON p.invoice_id = fi.id;

-- Derived student attendance percentage view
CREATE OR REPLACE VIEW v_student_attendance_summary AS
SELECT
  student_id,
  COUNT(*)::integer AS total_classes,
  COUNT(*) FILTER (WHERE status IN ('present', 'late'))::integer AS attended_classes,
  CASE
    WHEN COUNT(*) = 0 THEN NULL
    ELSE ROUND(100.0 * COUNT(*) FILTER (WHERE status IN ('present', 'late')) / COUNT(*))::integer
  END AS attendance_pct
FROM attendance
GROUP BY student_id;

-- Atomic save_attendance(batch, date, rows, marked_by)
-- Saves a whole batch atomically; keeps approved leave on that date.
CREATE OR REPLACE FUNCTION save_attendance(
  p_batch_id uuid,
  p_date date,
  p_rows jsonb,
  p_marked_by uuid
)
RETURNS void AS $$
DECLARE
  r jsonb;
  v_student_id uuid;
  v_status text;
  v_hours numeric(5,2);
  v_has_approved_leave boolean;
BEGIN
  FOR r IN SELECT * FROM jsonb_array_elements(p_rows)
  LOOP
    v_student_id := (r->>'student_id')::uuid;
    v_status := lower(r->>'status');
    v_hours := COALESCE((r->>'hours')::numeric, 1);

    SELECT EXISTS (
      SELECT 1 FROM leave_requests lr
      WHERE lr.student_id = v_student_id
        AND lr.status = 'approved'
        AND p_date BETWEEN lr.from_date AND lr.to_date
    ) INTO v_has_approved_leave;

    IF v_has_approved_leave THEN
      v_status := 'leave';
    END IF;

    INSERT INTO attendance (student_id, batch_id, attendance_date, status, hours, marked_by)
    VALUES (v_student_id, p_batch_id, p_date, v_status, v_hours, p_marked_by)
    ON CONFLICT (student_id, batch_id, attendance_date)
    DO UPDATE SET
      status = EXCLUDED.status,
      hours = EXCLUDED.hours,
      marked_by = EXCLUDED.marked_by,
      updated_at = now();
  END LOOP;
END;
$$ LANGUAGE plpgsql;

-- Atomic decide_leave(leave_id, decision, actor_id)
CREATE OR REPLACE FUNCTION decide_leave(
  p_leave_id uuid,
  p_decision text,
  p_actor_id uuid
)
RETURNS leave_requests AS $$
DECLARE
  v_leave leave_requests;
  v_batch_id uuid;
  d date;
BEGIN
  IF lower(p_decision) NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be approved or rejected';
  END IF;

  UPDATE leave_requests
  SET status = lower(p_decision),
      decided_by = p_actor_id,
      decided_at = now()
  WHERE id = p_leave_id
  RETURNING * INTO v_leave;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Leave request not found';
  END IF;

  IF v_leave.status = 'approved' THEN
    SELECT batch_id INTO v_batch_id FROM students WHERE id = v_leave.student_id;
    IF v_batch_id IS NOT NULL THEN
      d := v_leave.from_date;
      WHILE d <= v_leave.to_date LOOP
        INSERT INTO attendance (student_id, batch_id, attendance_date, status, hours, marked_by)
        VALUES (v_leave.student_id, v_batch_id, d, 'leave', 0, p_actor_id)
        ON CONFLICT (student_id, batch_id, attendance_date)
        DO UPDATE SET status = 'leave', marked_by = p_actor_id, updated_at = now();
        d := d + 1;
      END LOOP;
    END IF;
  END IF;

  RETURN v_leave;
END;
$$ LANGUAGE plpgsql;

-- Atomic record_payment(invoice_id, amount_paise, mode, paid_on, recorded_by, note)
CREATE OR REPLACE FUNCTION record_payment(
  p_invoice_id uuid,
  p_amount_paise integer,
  p_mode text,
  p_paid_on date,
  p_recorded_by uuid,
  p_note text DEFAULT NULL
)
RETURNS payments AS $$
DECLARE
  v_pending integer;
  v_payment payments;
BEGIN
  IF p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  SELECT pending_paise INTO v_pending
  FROM v_invoice_summary
  WHERE id = p_invoice_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found';
  END IF;

  IF p_amount_paise > v_pending THEN
    RAISE EXCEPTION 'Payment amount (%) exceeds pending balance (%)', p_amount_paise, v_pending;
  END IF;

  INSERT INTO payments (invoice_id, amount_paise, paid_on, mode, recorded_by, note)
  VALUES (p_invoice_id, p_amount_paise, COALESCE(p_paid_on, CURRENT_DATE), p_mode, p_recorded_by, p_note)
  RETURNING * INTO v_payment;

  RETURN v_payment;
END;
$$ LANGUAGE plpgsql;

-- Generate monthly invoices for all active students
CREATE OR REPLACE FUNCTION generate_invoices(p_month char(7))
RETURNS integer AS $$
DECLARE
  v_student record;
  v_month_start date;
  v_month_end date;
  v_prev_month char(7);
  v_hours numeric(6,2);
  v_gross integer;
  v_discount integer;
  v_net integer;
  v_arrears integer;
  v_count integer := 0;
BEGIN
  v_month_start := to_date(p_month || '-01', 'YYYY-MM-DD');
  v_month_end := (v_month_start + INTERVAL '1 month - 1 day')::date;
  v_prev_month := to_char(v_month_start - INTERVAL '1 month', 'YYYY-MM');

  FOR v_student IN
    SELECT s.*, b.fee_type, b.fee_amount_paise
    FROM students s
    LEFT JOIN batches b ON b.id = s.batch_id AND b.deleted_at IS NULL
    WHERE s.deleted_at IS NULL
  LOOP
    -- Skip if invoice already locked
    IF EXISTS (SELECT 1 FROM fee_invoices WHERE student_id = v_student.id AND month = p_month AND locked = true) THEN
      CONTINUE;
    END IF;

    -- Previous unpaid balance carries forward as arrears (or initial student.arrears_paise if no prior invoice)
    SELECT pending_paise INTO v_arrears
    FROM v_invoice_summary
    WHERE student_id = v_student.id AND month = v_prev_month;

    IF NOT FOUND THEN
      v_arrears := COALESCE(v_student.arrears_paise, 0);
    END IF;

    -- Hours attended in month (from saved attendance, fallback to hours_this_month)
    SELECT COALESCE(SUM(hours), 0) INTO v_hours
    FROM attendance
    WHERE student_id = v_student.id
      AND attendance_date BETWEEN v_month_start AND v_month_end
      AND status IN ('present', 'late');

    IF v_hours = 0 THEN
      v_hours := COALESCE(v_student.hours_this_month, 0);
    END IF;

    IF v_student.batch_id IS NULL THEN
      v_gross := 0;
    ELSIF v_student.fee_type = 'Hourly' THEN
      v_gross := ROUND(v_student.fee_amount_paise * v_hours)::integer;
    ELSE
      v_gross := COALESCE(v_student.fee_amount_paise, 0);
    END IF;

    IF v_student.discount_type = '%' THEN
      v_discount := LEAST(v_gross, ROUND(v_gross * COALESCE(v_student.discount_value, 0) / 100.0)::integer);
    ELSE
      v_discount := LEAST(v_gross, ROUND(COALESCE(v_student.discount_value, 0) * 100)::integer);
    END IF;

    v_net := GREATEST(0, v_gross - v_discount);

    INSERT INTO fee_invoices (student_id, month, batch_id, gross_paise, discount_paise, arrears_paise, net_paise, hours)
    VALUES (v_student.id, p_month, v_student.batch_id, v_gross, v_discount, v_arrears, v_net, v_hours)
    ON CONFLICT (student_id, month)
    DO UPDATE SET
      batch_id = EXCLUDED.batch_id,
      gross_paise = CASE
        WHEN fee_invoices.hours_override IS NOT NULL AND v_student.fee_type = 'Hourly'
          THEN ROUND(v_student.fee_amount_paise * fee_invoices.hours_override)::integer
        ELSE EXCLUDED.gross_paise
      END,
      discount_paise = EXCLUDED.discount_paise,
      arrears_paise = EXCLUDED.arrears_paise,
      net_paise = GREATEST(0, (
        CASE
          WHEN fee_invoices.hours_override IS NOT NULL AND v_student.fee_type = 'Hourly'
            THEN ROUND(v_student.fee_amount_paise * fee_invoices.hours_override)::integer
          ELSE EXCLUDED.gross_paise
        END
      ) - EXCLUDED.discount_paise),
      hours = COALESCE(fee_invoices.hours_override, EXCLUDED.hours),
      updated_at = now()
    WHERE fee_invoices.locked = false;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$ LANGUAGE plpgsql;

-- Run salaries for a month (drafts)
CREATE OR REPLACE FUNCTION run_salaries(p_month char(7))
RETURNS integer AS $$
DECLARE
  v_tutor record;
  v_month_start date;
  v_month_end date;
  v_rate integer;
  v_pay_type text;
  v_hours numeric(6,2);
  v_base integer;
  v_count integer := 0;
BEGIN
  v_month_start := to_date(p_month || '-01', 'YYYY-MM-DD');
  v_month_end := (v_month_start + INTERVAL '1 month - 1 day')::date;

  FOR v_tutor IN SELECT * FROM tutors WHERE deleted_at IS NULL
  LOOP
    IF EXISTS (SELECT 1 FROM salary_runs WHERE tutor_id = v_tutor.id AND month = p_month AND status = 'paid') THEN
      CONTINUE;
    END IF;

    -- Use latest rate effective on or before month end
    SELECT pay_type, amount_paise INTO v_pay_type, v_rate
    FROM tutor_rates
    WHERE tutor_id = v_tutor.id AND effective_from <= v_month_end
    ORDER BY effective_from DESC, created_at DESC
    LIMIT 1;

    IF NOT FOUND THEN
      v_pay_type := v_tutor.pay_type;
      v_rate := v_tutor.rate_paise;
    END IF;

    v_hours := COALESCE(v_tutor.hours_this_month, 0);
    IF v_pay_type = 'Hourly' THEN
      v_base := ROUND(v_rate * v_hours)::integer;
    ELSE
      v_base := v_rate;
    END IF;

    INSERT INTO salary_runs (tutor_id, month, pay_type, hours, rate_paise, base_paise, net_paise, status)
    VALUES (v_tutor.id, p_month, v_pay_type, v_hours, v_rate, v_base, v_base, 'draft')
    ON CONFLICT (tutor_id, month)
    DO UPDATE SET
      pay_type = EXCLUDED.pay_type,
      hours = EXCLUDED.hours,
      rate_paise = EXCLUDED.rate_paise,
      base_paise = EXCLUDED.base_paise,
      net_paise = GREATEST(0, EXCLUDED.base_paise + salary_runs.bonus_paise - salary_runs.deduction_paise),
      updated_at = now()
    WHERE salary_runs.status <> 'paid';

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$ LANGUAGE plpgsql;

-- Approve and pay salary (locks the month)
CREATE OR REPLACE FUNCTION approve_salary(
  p_salary_id uuid,
  p_bonus_paise integer DEFAULT 0,
  p_deduction_paise integer DEFAULT 0,
  p_mode text DEFAULT 'UPI',
  p_note text DEFAULT NULL
)
RETURNS salary_runs AS $$
DECLARE
  v_run salary_runs;
BEGIN
  UPDATE salary_runs
  SET bonus_paise = COALESCE(p_bonus_paise, bonus_paise),
      deduction_paise = COALESCE(p_deduction_paise, deduction_paise),
      net_paise = GREATEST(0, base_paise + COALESCE(p_bonus_paise, bonus_paise) - COALESCE(p_deduction_paise, deduction_paise)),
      status = 'paid',
      paid_on = CURRENT_DATE,
      mode = COALESCE(p_mode, 'UPI'),
      note = COALESCE(p_note, note)
  WHERE id = p_salary_id AND status <> 'paid'
  RETURNING * INTO v_run;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Salary run not found or already paid';
  END IF;

  RETURN v_run;
END;
$$ LANGUAGE plpgsql;

-- Soft delete batch (enforces Section 3.10: batch with active students cannot be deleted)
CREATE OR REPLACE FUNCTION delete_batch(p_batch_id uuid)
RETURNS void AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM students
  WHERE batch_id = p_batch_id AND deleted_at IS NULL;

  IF v_count > 0 THEN
    RAISE EXCEPTION 'Cannot delete batch with % active student(s). Move students first.', v_count;
  END IF;

  UPDATE batches SET deleted_at = now() WHERE id = p_batch_id AND deleted_at IS NULL;
END;
$$ LANGUAGE plpgsql;

-- Soft delete tutor (enforces Section 3.10: tutor with active batches cannot be deleted)
CREATE OR REPLACE FUNCTION delete_tutor(p_tutor_id uuid)
RETURNS void AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM batches
  WHERE tutor_id = p_tutor_id AND deleted_at IS NULL;

  IF v_count > 0 THEN
    RAISE EXCEPTION 'Cannot delete tutor with % active batch(es). Reassign batches first.', v_count;
  END IF;

  UPDATE tutors SET deleted_at = now() WHERE id = p_tutor_id AND deleted_at IS NULL;
END;
$$ LANGUAGE plpgsql;
