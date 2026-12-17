import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, OwlMascot, Tiles } from '../../components/ui/Components';
import { ExcelExportModal } from '../../components/ui/ExcelExportModal';
import { useFeedback } from '../../components/ui/ToastContext';
import { apiFetch } from '../../lib/api';
import { currentMonthIST, fmtDate, fmtTodayHeading } from '../../lib/dates';
import { inr } from '../../lib/money';
import type {
  Batch,
  FamilyHomeworkItem,
  FeeInvoice,
  HomeworkItem,
  LeaveRequest,
  MarkEntry,
  SalaryRun,
  Student,
  Tutor,
} from '../../types';
import { useAuth } from '../auth/AuthContext';

function LeaveRequestsPanel() {
  const { user } = useAuth();
  const { toast } = useFeedback();
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ['leave', user?.role],
    queryFn: () => apiFetch<{ requests: LeaveRequest[] }>('/leave'),
  });

  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approved' | 'rejected' }) =>
      apiFetch(`/leave/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      }),
    onSuccess: (_, vars) => {
      toast(`Leave ${vars.decision}`);
      qc.invalidateQueries({ queryKey: ['leave'] });
      qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to update leave'),
  });

  const pending = (data?.requests || []).filter((r) => r.status === 'pending');
  if (pending.length === 0) return null; // Disappears when nothing is waiting (Section 3.2)

  return (
    <>
      <h2>Leave requests</h2>
      {pending.map((l) => {
        const range =
          l.from_date.slice(0, 10) === l.to_date.slice(0, 10)
            ? fmtDate(l.from_date)
            : `${fmtDate(l.from_date)} to ${fmtDate(l.to_date)}`;
        return (
          <Card key={l.id} className="row">
            <div>
              <strong>{l.student_name}</strong>
              <br />
              <small>
                {range}. {l.reason}
              </small>
            </div>
            <div className="acts">
              <Button
                disabled={decide.isPending}
                onClick={() => decide.mutate({ id: l.id, decision: 'approved' })}
              >
                Approve
              </Button>
              <Button
                variant="alt"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ id: l.id, decision: 'rejected' })}
              >
                Reject
              </Button>
            </div>
          </Card>
        );
      })}
    </>
  );
}

export function AdminHome() {
  const navigate = useNavigate();
  const month = currentMonthIST();
  const [exportOpen, setExportOpen] = useState(false);

  const { data: studentsData } = useQuery({
    queryKey: ['students'],
    queryFn: () => apiFetch<{ students: Student[] }>('/students'),
  });
  const { data: tutorsData } = useQuery({
    queryKey: ['tutors'],
    queryFn: () => apiFetch<{ tutors: Tutor[] }>('/tutors'),
  });
  const { data: batchesData } = useQuery({
    queryKey: ['batches'],
    queryFn: () => apiFetch<{ batches: Batch[] }>('/batches'),
  });
  const { data: feesData } = useQuery({
    queryKey: ['fees', month],
    queryFn: () => apiFetch<{ summary: { pending_paise: number } }>(`/fees?month=${month}`),
  });
  const { data: hwData } = useQuery({
    queryKey: ['homework'],
    queryFn: () => apiFetch<{ homework: HomeworkItem[] }>('/homework'),
  });

  const toReview = useMemo(() => {
    let n = 0;
    for (const h of hwData?.homework || []) {
      for (const s of h.submissions || []) {
        if (s.status === 'submitted' || s.status === 'late') n++;
      }
    }
    return n;
  }, [hwData]);

  const batches = batchesData?.batches || [];

  return (
    <>
      <LeaveRequestsPanel />
      <h2>{fmtTodayHeading()}</h2>
      <Tiles
        items={[
          {
            count: studentsData?.students.length ?? 0,
            label: 'Students',
            onClick: () => navigate('/admin/people?tab=Students'),
          },
          {
            count: tutorsData?.tutors.length ?? 0,
            label: 'Tutors',
            onClick: () => navigate('/admin/people?tab=Tutors'),
          },
          {
            count: inr(feesData?.summary.pending_paise ?? 0),
            label: 'Fees to collect',
            onClick: () => navigate('/admin/money'),
          },
          {
            count: toReview,
            label: 'Homework to review',
            onClick: () => navigate('/admin/homework'),
          },
        ]}
      />

      <h2>Batches</h2>
      {batches.length === 0 ? (
        <p className="mute">Start by adding a tutor, then a batch, then students (under People).</p>
      ) : (
        batches.map((b) => (
          <Card key={b.id} className="row">
            <div>
              <strong>{b.name}</strong>
              <br />
              <small>
                {[b.days, b.time_label, b.tutor_name].filter(Boolean).join(', ')}
              </small>
            </div>
          </Card>
        ))
      )}

      <Button variant="alt" full onClick={() => setExportOpen(true)}>
        📊 Download Excel report
      </Button>

      <ExcelExportModal
        open={exportOpen}
        defaultType="fees"
        onClose={() => setExportOpen(false)}
      />
    </>
  );
}

export function TutorHome() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const month = currentMonthIST();

  const { data: batchesData } = useQuery({
    queryKey: ['batches'],
    queryFn: () => apiFetch<{ batches: Batch[] }>('/batches'),
  });
  const { data: hwData } = useQuery({
    queryKey: ['homework'],
    queryFn: () => apiFetch<{ homework: HomeworkItem[] }>('/homework'),
  });
  const { data: marksData } = useQuery({
    queryKey: ['marks'],
    queryFn: () => apiFetch<{ marks: MarkEntry[] }>('/marks'),
  });
  const { data: salData } = useQuery({
    queryKey: ['salaries', month],
    queryFn: () => apiFetch<{ salaries: SalaryRun[] }>(`/salaries?month=${month}`),
  });

  const toReview = useMemo(() => {
    let n = 0;
    for (const h of hwData?.homework || []) {
      for (const s of h.submissions || []) {
        if (s.status === 'submitted' || s.status === 'late') n++;
      }
    }
    return n;
  }, [hwData]);

  const mySalary = salData?.salaries[0];

  return (
    <>
      <LeaveRequestsPanel />
      <div className="hero">
        <OwlMascot />
      </div>
      <h2>Hello, {user?.fullName}</h2>
      <Tiles
        items={[
          {
            count: batchesData?.batches.length ?? 0,
            label: 'My batches',
            onClick: () => navigate('/tutor/attendance'),
          },
          {
            count: toReview,
            label: 'To review',
            onClick: () => navigate('/tutor/homework'),
          },
          {
            count: marksData?.marks.length ?? 0,
            label: 'Marks entered',
            onClick: () => navigate('/tutor/marks'),
          },
          {
            count: inr(mySalary?.net_paise ?? 0),
            label: 'Salary this month',
            onClick: () => navigate('/tutor/salary'),
          },
        ]}
      />
      <Button full onClick={() => navigate('/tutor/attendance')}>
        Mark attendance
      </Button>
      <Button
        variant="alt"
        full
        onClick={() => navigate('/tutor/messages?tpl=holiday_notice')}
      >
        Apply leave and inform parents
      </Button>
    </>
  );
}

export function FamilyHome() {
  const { childrenList, selectedChildId, setSelectedChildId } = useAuth();
  const navigate = useNavigate();
  const month = currentMonthIST();

  const { data: hwData } = useQuery({
    queryKey: ['homework', 'family', selectedChildId],
    queryFn: () =>
      apiFetch<{ items: FamilyHomeworkItem[] }>(
        `/homework${selectedChildId ? `?studentId=${selectedChildId}` : ''}`
      ),
    enabled: Boolean(selectedChildId),
  });

  const { data: marksData } = useQuery({
    queryKey: ['marks', 'family', selectedChildId],
    queryFn: () => apiFetch<{ marks: MarkEntry[] }>(`/marks?studentId=${selectedChildId}`),
    enabled: Boolean(selectedChildId),
  });

  const { data: attData } = useQuery({
    queryKey: ['attendance', 'student', selectedChildId],
    queryFn: () =>
      apiFetch<{ summary: { attendance_pct: number | null } }>(
        `/attendance/student/${selectedChildId}`
      ),
    enabled: Boolean(selectedChildId),
  });

  const { data: feeData } = useQuery({
    queryKey: ['fees', 'family', month],
    queryFn: () => apiFetch<{ invoices: FeeInvoice[] }>(`/fees?month=${month}`),
    enabled: Boolean(selectedChildId),
  });

  if (childrenList.length === 0) {
    return (
      <Card>
        No student linked yet. Please ask the tuition Admin to add your child under People.
      </Card>
    );
  }

  const hwToDo = (hwData?.items || []).filter(
    (h) => h.status === 'assigned' || h.status === 'redo'
  ).length;
  const latestMark = marksData?.marks[0];
  const latestScore = latestMark
    ? latestMark.absent
      ? 'Absent'
      : `${latestMark.marks}/${latestMark.max_marks}`
    : '-';
  const attPct =
    attData?.summary.attendance_pct !== null && attData?.summary.attendance_pct !== undefined
      ? `${attData.summary.attendance_pct}%`
      : '-';
  const childInv = (feeData?.invoices || []).find((i) => i.student_id === selectedChildId);

  return (
    <>
      {childrenList.length > 1 && (
        <select
          aria-label="Switch child"
          value={selectedChildId}
          onChange={(e) => setSelectedChildId(e.target.value)}
        >
          {childrenList.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}, {c.class_level}
            </option>
          ))}
        </select>
      )}
      <div className="hero">
        <OwlMascot />
      </div>
      <h2>Hello!</h2>
      <Tiles
        items={[
          { count: hwToDo, label: 'Homework to do', onClick: () => navigate('/family/homework') },
          { count: latestScore, label: 'Latest score', onClick: () => navigate('/family/progress') },
          { count: attPct, label: 'Attendance', onClick: () => navigate('/family/progress') },
          {
            count: childInv?.fee_status || 'Due',
            label: 'Fee status',
            onClick: () => navigate('/family/fees'),
          },
        ]}
      />
    </>
  );
}
