-- 004_soft_delete_money.sql: Soft delete support for fee_invoices and salary_runs

ALTER TABLE fee_invoices ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE salary_runs ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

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
) p ON p.invoice_id = fi.id
WHERE fi.deleted_at IS NULL;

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
    IF EXISTS (
      SELECT 1 FROM fee_invoices
      WHERE student_id = v_student.id AND month = p_month AND (locked = true OR deleted_at IS NOT NULL)
    ) THEN
      CONTINUE;
    END IF;

    SELECT pending_paise INTO v_arrears
    FROM v_invoice_summary
    WHERE student_id = v_student.id AND month = v_prev_month;

    IF NOT FOUND THEN
      v_arrears := COALESCE(v_student.arrears_paise, 0);
    END IF;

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
    WHERE fee_invoices.locked = false AND fee_invoices.deleted_at IS NULL;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$ LANGUAGE plpgsql;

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
    IF EXISTS (
      SELECT 1 FROM salary_runs
      WHERE tutor_id = v_tutor.id AND month = p_month AND (status = 'paid' OR deleted_at IS NOT NULL)
    ) THEN
      CONTINUE;
    END IF;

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
    WHERE salary_runs.status <> 'paid' AND salary_runs.deleted_at IS NULL;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$ LANGUAGE plpgsql;
