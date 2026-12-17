import { Router } from 'express';
import type ExcelJS from 'exceljs';
import { z } from 'zod';
import { query } from '../config/db.js';
import { requireAuth, requireRole, tutorHasBatch } from '../middleware/auth.js';
import { currentMonthIST, formatDateDDMonYYYY, paiseToRupees } from '../utils/validation.js';

const router = Router();

function styleHeaderRow(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF3455DB' },
  };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
}

function autoFitColumns(sheet: ExcelJS.Worksheet) {
  sheet.columns.forEach((col) => {
    let maxLen = 12;
    col.eachCell?.({ includeEmpty: true }, (cell) => {
      const val = cell.value === null || cell.value === undefined ? '' : String(cell.value);
      if (val.length + 3 > maxLen) maxLen = Math.min(val.length + 3, 42);
    });
    col.width = maxLen;
  });
}

router.get('/export', requireAuth, requireRole('admin', 'tutor'), async (req, res, next) => {
  try {
    const type = z.enum(['attendance', 'fees', 'salaries']).parse(req.query.type);
    const month =
      typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
        ? req.query.month
        : currentMonthIST();
    const batchId =
      typeof req.query.batchId === 'string' && req.query.batchId.length > 0
        ? z.string().uuid().parse(req.query.batchId)
        : null;

    if (req.user!.role === 'tutor' && type !== 'attendance') {
      return res.status(403).json({ error: 'Only Admin can export Fees or Salary reports' });
    }
    if (req.user!.role === 'tutor' && batchId) {
      const ok = await tutorHasBatch(req.user!.tutorId!, batchId);
      if (!ok) return res.status(403).json({ error: 'You do not teach this batch' });
    }

    const excelMod = await import('exceljs');
    const WorkbookCtor =
      excelMod.default?.Workbook ||
      (excelMod as unknown as { Workbook?: typeof ExcelJS.Workbook }).Workbook;
    if (!WorkbookCtor) {
      throw new Error('ExcelJS Workbook constructor unavailable');
    }
    const wb = new WorkbookCtor();
    wb.creator = 'Happy Maths Tuition';
    wb.created = new Date();

    if (type === 'attendance') {
      const ws = wb.addWorksheet(`Attendance ${month}`);

      const studentParams: unknown[] = [];
      let studentFilter = '';
      if (batchId) {
        studentParams.push(batchId);
        studentFilter += ` AND b.id = $${studentParams.length}`;
      }
      if (req.user!.role === 'tutor') {
        studentParams.push(req.user!.tutorId);
        studentFilter += ` AND b.tutor_id = $${studentParams.length}`;
      }

      const { rows: students } = await query<{
        id: string;
        name: string;
        class_level: string;
        batch_name: string | null;
      }>(
        `SELECT s.id, s.name, s.class_level, b.name AS batch_name
         FROM students s
         LEFT JOIN batches b ON b.id = s.batch_id AND b.deleted_at IS NULL
         WHERE s.deleted_at IS NULL ${studentFilter}
         ORDER BY b.name NULLS LAST, s.name`,
        studentParams
      );

      const attParams: unknown[] = [month];
      let attFilter = '';
      if (batchId) {
        attParams.push(batchId);
        attFilter += ` AND b.id = $${attParams.length}`;
      }
      if (req.user!.role === 'tutor') {
        attParams.push(req.user!.tutorId);
        attFilter += ` AND b.tutor_id = $${attParams.length}`;
      }

      const { rows: attRows } = await query<{
        student_id: string;
        attendance_date: string;
        status: string;
      }>(
        `SELECT a.student_id, a.attendance_date::text, a.status
         FROM attendance a
         JOIN students s ON s.id = a.student_id AND s.deleted_at IS NULL
         LEFT JOIN batches b ON b.id = s.batch_id AND b.deleted_at IS NULL
         WHERE to_char(a.attendance_date, 'YYYY-MM') = $1 ${attFilter}
         ORDER BY a.attendance_date`,
        attParams
      );

      const dates = Array.from(new Set(attRows.map((r) => r.attendance_date.slice(0, 10)))).sort();
      const attMap = new Map<string, string>();
      for (const r of attRows) {
        attMap.set(`${r.student_id}:${r.attendance_date.slice(0, 10)}`, r.status);
      }

      const header = [
        'Student Name',
        'Class',
        'Batch',
        ...dates.map((d) => formatDateDDMonYYYY(d)),
        'Total Marked',
        'Attended (Present/Late)',
        'Attendance %',
      ];
      const headerRow = ws.addRow(header);
      styleHeaderRow(headerRow);

      for (const st of students) {
        let marked = 0;
        let attended = 0;
        const dayVals = dates.map((d) => {
          const val = attMap.get(`${st.id}:${d}`);
          if (!val) return '-';
          marked++;
          if (val === 'present' || val === 'late') attended++;
          return val.charAt(0).toUpperCase() + val.slice(1);
        });
        const pct = marked > 0 ? `${Math.round((100 * attended) / marked)}%` : '-';
        ws.addRow([st.name, st.class_level, st.batch_name || 'Unassigned', ...dayVals, marked, attended, pct]);
      }

      autoFitColumns(ws);
    } else if (type === 'fees') {
      await query('SELECT generate_invoices($1)', [month]);
      const ws = wb.addWorksheet(`Fees ${month}`);

      const { rows: invoices } = await query<{
        student_name: string;
        class_level: string;
        batch_name: string | null;
        parent_name: string;
        parent_mobile: string;
        gross_paise: number;
        discount_paise: number;
        arrears_paise: number;
        net_paise: number;
        paid_paise: number;
        pending_paise: number;
        fee_status: string;
        last_payment: string | null;
      }>(
        `SELECT vis.*,
                s.name AS student_name,
                s.class_level,
                b.name AS batch_name,
                f.parent_name,
                f.whatsapp_mobile AS parent_mobile,
                (
                  SELECT string_agg(
                    to_char(p.paid_on, 'DD-Mon-YYYY') || ' (' || p.mode || ': ₹' || ROUND(p.amount_paise / 100.0) || ')',
                    ', ' ORDER BY p.paid_on DESC
                  )
                  FROM payments p WHERE p.invoice_id = vis.id
                ) AS last_payment
         FROM v_invoice_summary vis
         JOIN students s ON s.id = vis.student_id AND s.deleted_at IS NULL
         JOIN families f ON f.id = s.family_id
         LEFT JOIN batches b ON b.id = vis.batch_id
         WHERE vis.month = $1
         ORDER BY vis.pending_paise DESC, s.name`,
        [month]
      );

      const headerRow = ws.addRow([
        'Student Name',
        'Class',
        'Batch',
        'Parent Name',
        'Parent Mobile',
        'Batch Fee (₹)',
        'Discount (₹)',
        'Old Dues (₹)',
        'Net Due (₹)',
        'Collected / Paid (₹)',
        'Pending (₹)',
        'Status',
        'Payment History',
      ]);
      styleHeaderRow(headerRow);

      let totGross = 0;
      let totDisc = 0;
      let totArr = 0;
      let totNet = 0;
      let totPaid = 0;
      let totPending = 0;

      for (const inv of invoices) {
        const g = paiseToRupees(inv.gross_paise);
        const d = paiseToRupees(inv.discount_paise);
        const a = paiseToRupees(inv.arrears_paise);
        const n = paiseToRupees(inv.net_paise);
        const p = paiseToRupees(inv.paid_paise);
        const pen = paiseToRupees(inv.pending_paise);
        totGross += g;
        totDisc += d;
        totArr += a;
        totNet += n;
        totPaid += p;
        totPending += pen;

        ws.addRow([
          inv.student_name,
          inv.class_level,
          inv.batch_name || 'No batch',
          inv.parent_name,
          inv.parent_mobile,
          g,
          d,
          a,
          n,
          p,
          pen,
          inv.fee_status,
          inv.last_payment || '-',
        ]);
      }

      const totalRow = ws.addRow([
        'TOTAL',
        '',
        '',
        '',
        '',
        totGross,
        totDisc,
        totArr,
        totNet,
        totPaid,
        totPending,
        '',
        '',
      ]);
      totalRow.font = { bold: true };
      autoFitColumns(ws);
    } else if (type === 'salaries') {
      await query('SELECT run_salaries($1)', [month]);
      const ws = wb.addWorksheet(`Salaries ${month}`);

      const { rows: salaries } = await query<{
        tutor_name: string;
        tutor_mobile: string;
        pay_type: string;
        hours: number;
        rate_paise: number;
        base_paise: number;
        bonus_paise: number;
        deduction_paise: number;
        net_paise: number;
        status: string;
        paid_on: string | null;
        mode: string | null;
        note: string | null;
      }>(
        `SELECT sr.*, t.name AS tutor_name, t.mobile AS tutor_mobile
         FROM salary_runs sr
         JOIN tutors t ON t.id = sr.tutor_id AND t.deleted_at IS NULL
         WHERE sr.month = $1 AND sr.deleted_at IS NULL
         ORDER BY sr.status, t.name`,
        [month]
      );

      const headerRow = ws.addRow([
        'Tutor Name',
        'Mobile',
        'Pay Type',
        'Hours',
        'Rate (₹)',
        'Base Salary (₹)',
        'Bonus (₹)',
        'Deduction (₹)',
        'Net Salary (₹)',
        'Paid / Collected (₹)',
        'Pending (₹)',
        'Status',
        'Paid On',
        'Payment Mode',
        'Note',
      ]);
      styleHeaderRow(headerRow);

      let totNet = 0;
      let totPaid = 0;
      let totPending = 0;

      for (const s of salaries) {
        const net = paiseToRupees(s.net_paise);
        const isPaid = s.status === 'paid';
        const paid = isPaid ? net : 0;
        const pending = isPaid ? 0 : net;
        totNet += net;
        totPaid += paid;
        totPending += pending;

        ws.addRow([
          s.tutor_name,
          s.tutor_mobile,
          s.pay_type,
          Number(s.hours),
          paiseToRupees(s.rate_paise),
          paiseToRupees(s.base_paise),
          paiseToRupees(s.bonus_paise),
          paiseToRupees(s.deduction_paise),
          net,
          paid,
          pending,
          isPaid ? 'Paid' : 'Pending',
          s.paid_on ? formatDateDDMonYYYY(String(s.paid_on)) : '-',
          s.mode || '-',
          s.note || '-',
        ]);
      }

      const totalRow = ws.addRow([
        'TOTAL',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        totNet,
        totPaid,
        totPending,
        '',
        '',
        '',
        '',
      ]);
      totalRow.font = { bold: true };
      autoFitColumns(ws);
    }

    const fileMap = {
      attendance: `HMT_Attendance_Sheet_${month}.xlsx`,
      fees: `HMT_Fees_Collected_Pending_${month}.xlsx`,
      salaries: `HMT_Salary_Collected_Pending_${month}.xlsx`,
    };

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileMap[type]}"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});

export default router;
