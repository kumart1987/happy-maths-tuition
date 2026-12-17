import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { API_URL, apiFetch, getToken } from '../../lib/api';
import { currentMonthIST } from '../../lib/dates';
import type { Batch } from '../../types';
import { useAuth } from '../../features/auth/AuthContext';
import { Button } from './Components';
import { useFeedback } from './ToastContext';

export type ReportType = 'attendance' | 'fees' | 'salaries';

export function ExcelExportModal({
  open,
  defaultType = 'attendance',
  defaultBatchId = '',
  onClose,
}: {
  open: boolean;
  defaultType?: ReportType;
  defaultBatchId?: string;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const { toast, party } = useFeedback();
  const isAdmin = user?.role === 'admin';

  const [reportType, setReportType] = useState<ReportType>(
    !isAdmin ? 'attendance' : defaultType
  );
  const [month, setMonth] = useState(currentMonthIST());
  const [batchId, setBatchId] = useState(defaultBatchId);
  const [downloading, setDownloading] = useState(false);

  const { data: batchesData } = useQuery({
    queryKey: ['batches'],
    queryFn: () => apiFetch<{ batches: Batch[] }>('/batches'),
    enabled: open,
  });

  if (!open) return null;

  const options: Array<{ key: ReportType; label: string }> = isAdmin
    ? [
        { key: 'attendance', label: 'Attendance sheet' },
        { key: 'fees', label: 'Fees collected and pending' },
        { key: 'salaries', label: 'Salary collected and pending' },
      ]
    : [{ key: 'attendance', label: 'Attendance sheet' }];

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const params = new URLSearchParams({ type: reportType, month });
      if (reportType === 'attendance' && batchId) {
        params.set('batchId', batchId);
      }

      const token = getToken();
      const res = await fetch(`${API_URL}/reports/export?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        const text = await res.text();
        let msg = 'Failed to export Excel report';
        try {
          msg = JSON.parse(text).error || msg;
        } catch {
          // keep default message
        }
        throw new Error(msg);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const nameMap: Record<ReportType, string> = {
        attendance: `HMT_Attendance_Sheet_${month}.xlsx`,
        fees: `HMT_Fees_Collected_Pending_${month}.xlsx`,
        salaries: `HMT_Salary_Collected_Pending_${month}.xlsx`,
      };
      a.href = url;
      a.download = nameMap[reportType];
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      party();
      toast('Excel report downloaded');
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Download Excel report"
        onClick={(e) => e.stopPropagation()}
        style={{ textAlign: 'left', maxWidth: 400 }}
      >
        <h2 style={{ marginTop: 0, textAlign: 'center' }}>Download Excel report</h2>
        <p className="mute" style={{ marginBottom: 10, textAlign: 'center' }}>
          Choose which report to export
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {options.map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={`chip ${reportType === opt.key ? 'b' : ''}`}
              aria-pressed={reportType === opt.key}
              style={{
                minHeight: 44,
                justifyContent: 'flex-start',
                padding: '8px 14px',
                borderRadius: 16,
              }}
              onClick={() => setReportType(opt.key)}
            >
              {reportType === opt.key ? '✓ ' : ''}
              {opt.label}
            </button>
          ))}
        </div>

        <label className="field-label">
          Month
          <input
            type="month"
            aria-label="Report month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </label>

        {reportType === 'attendance' && (
          <label className="field-label">
            Batch
            <select
              aria-label="Report batch"
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
            >
              <option value="">All batches</option>
              {(batchesData?.batches || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="row" style={{ marginTop: 16 }}>
          <Button variant="alt" onClick={onClose} disabled={downloading}>
            Cancel
          </Button>
          <Button onClick={handleDownload} disabled={downloading}>
            {downloading ? 'Preparing...' : 'Download .xlsx'}
          </Button>
        </div>
      </div>
    </div>
  );
}
