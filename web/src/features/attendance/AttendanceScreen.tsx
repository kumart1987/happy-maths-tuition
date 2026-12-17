import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, DatePickerBox } from '../../components/ui/Components';
import { ExcelExportModal } from '../../components/ui/ExcelExportModal';
import { useFeedback } from '../../components/ui/ToastContext';
import { apiFetch } from '../../lib/api';
import { addDays, fmtDate, todayIST } from '../../lib/dates';
import type { AttendanceRow, Batch } from '../../types';
import { useAuth } from '../auth/AuthContext';

type AttStatus = 'present' | 'absent' | 'late' | 'leave';
const CYCLE: AttStatus[] = ['present', 'absent', 'late', 'leave'];
const CHIP_STYLE: Record<string, string> = {
  present: 'g',
  absent: 'r',
  late: 'o',
  leave: 'b',
};

export function AttendanceScreen() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { toast, party } = useFeedback();
  const qc = useQueryClient();
  const maxDate = todayIST();

  const [adate, setAdate] = useState(maxDate);
  const [batchId, setBatchId] = useState('');
  const [draftStatuses, setDraftStatuses] = useState<Record<string, AttStatus | null>>({});
  const [exportOpen, setExportOpen] = useState(false);

  const { data: batchesData } = useQuery({
    queryKey: ['batches'],
    queryFn: () => apiFetch<{ batches: Batch[] }>('/batches'),
  });

  const batches = batchesData?.batches || [];
  useEffect(() => {
    if (batches.length > 0 && !batches.some((b) => b.id === batchId)) {
      setBatchId(batches[0].id);
    }
  }, [batches, batchId]);

  const { data: attData } = useQuery({
    queryKey: ['attendance', batchId, adate],
    queryFn: () =>
      apiFetch<{ students: AttendanceRow[] }>(
        `/attendance?batchId=${batchId}&date=${adate}`
      ),
    enabled: Boolean(batchId),
  });

  const roster = attData?.students || [];

  useEffect(() => {
    const next: Record<string, AttStatus | null> = {};
    for (const r of roster) {
      next[r.student_id] = r.effective_status;
    }
    setDraftStatuses(next);
  }, [attData]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveMut = useMutation({
    mutationFn: () =>
      apiFetch('/attendance', {
        method: 'POST',
        body: JSON.stringify({
          batchId,
          date: adate,
          rows: roster.map((r) => ({
            student_id: r.student_id,
            status: draftStatuses[r.student_id],
            hours: r.hours || 1,
          })),
        }),
      }),
    onSuccess: () => {
      party();
      toast(`Attendance saved for ${fmtDate(adate)}`);
      qc.invalidateQueries({ queryKey: ['attendance', batchId, adate] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to save attendance'),
  });

  const markAllPresent = () => {
    const next: Record<string, AttStatus | null> = { ...draftStatuses };
    for (const r of roster) {
      // Approved leave is never overwritten by Mark all Present (Section 3.5)
      next[r.student_id] = r.has_approved_leave ? 'leave' : 'present';
    }
    setDraftStatuses(next);
  };

  const cycleStudent = (r: AttendanceRow) => {
    const cur = draftStatuses[r.student_id];
    const nextIdx = cur ? (CYCLE.indexOf(cur) + 1) % CYCLE.length : 0;
    setDraftStatuses((prev) => ({ ...prev, [r.student_id]: CYCLE[nextIdx] }));
  };

  const markedCount = roster.filter((r) => Boolean(draftStatuses[r.student_id])).length;
  const absentees = roster.filter((r) => draftStatuses[r.student_id] === 'absent');

  return (
    <>
      <h2>Attendance</h2>
      <div className="row">
        <Button
          variant="alt"
          onClick={() => setAdate((d) => addDays(d, -1))}
          aria-label="Previous day"
        >
          ‹
        </Button>
        <DatePickerBox
          value={adate}
          max={maxDate}
          onChange={(val) => {
            if (val > maxDate) {
              toast('Future dates cannot be marked');
              setAdate(maxDate);
            } else {
              setAdate(val);
            }
          }}
        />
        <Button
          variant="alt"
          onClick={() => {
            const next = addDays(adate, 1);
            if (next <= maxDate) setAdate(next);
            else toast('Future dates cannot be marked');
          }}
          aria-label="Next day"
        >
          ›
        </Button>
      </div>

      <select
        aria-label="Batch"
        value={batchId}
        onChange={(e) => setBatchId(e.target.value)}
      >
        {batches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>

      {batches.length === 0 ? (
        <Card>No batches available yet. Add a batch under People first.</Card>
      ) : (
        <>
          <Button full onClick={markAllPresent}>
            ✓ Mark all Present
          </Button>
          <p className="mute" style={{ margin: '10px 0' }}>
            Then tap a status to change it. {markedCount} of {roster.length} marked.
          </p>

          {roster.length === 0 ? (
            <p className="mute">No students in this batch. Add them under People, Batches.</p>
          ) : (
            roster.map((r) => {
              const st = draftStatuses[r.student_id];
              const label = st ? st.charAt(0).toUpperCase() + st.slice(1) : 'Not marked';
              return (
                <Card key={r.student_id} className="row">
                  <div>
                    <strong>{r.name}</strong>
                    <br />
                    <small>
                      {r.class_level}
                      {r.has_pending_leave ? ', leave requested (see Home)' : ''}
                    </small>
                  </div>
                  <button
                    type="button"
                    className={`chip ${st ? CHIP_STYLE[st] : 'b'}`}
                    onClick={() => cycleStudent(r)}
                  >
                    {label}
                  </button>
                </Card>
              );
            })
          )}

          {roster.length > 0 && (
            <Button
              full
              disabled={saveMut.isPending}
              onClick={() => {
                if (roster.some((r) => !draftStatuses[r.student_id])) {
                  toast('Mark every student first');
                  return;
                }
                saveMut.mutate();
              }}
            >
              {saveMut.isPending ? 'Saving...' : 'Save attendance'}
            </Button>
          )}

          {absentees.map((r) => (
            <Button
              key={r.student_id}
              variant="alt"
              full
              onClick={() =>
                navigate(
                  `/${user?.role}/messages?tpl=absent&studentId=${r.student_id}&date=${adate}`
                )
              }
            >
              WhatsApp {r.parent_name}
            </Button>
          ))}
        </>
      )}

      <Button variant="alt" full onClick={() => setExportOpen(true)}>
        📊 Download Excel report
      </Button>

      <ExcelExportModal
        open={exportOpen}
        defaultType="attendance"
        defaultBatchId={batchId}
        onClose={() => setExportOpen(false)}
      />
    </>
  );
}
