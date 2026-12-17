import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Chip, DatePickerBox } from '../../components/ui/Components';
import { useFeedback } from '../../components/ui/ToastContext';
import { apiFetch } from '../../lib/api';
import { fmtDate, todayIST } from '../../lib/dates';
import type { LeaveRequest, MarkEntry, Student } from '../../types';
import { useAuth } from '../auth/AuthContext';

export function TutorMarksScreen() {
  const [testName, setTestName] = useState('');
  const [maxMarks, setMaxMarks] = useState('50');
  const [scores, setScores] = useState<Record<string, string>>({});
  const { toast, party } = useFeedback();
  const qc = useQueryClient();

  const { data: studentsData } = useQuery({
    queryKey: ['students'],
    queryFn: () => apiFetch<{ students: Student[] }>('/students'),
  });
  const { data: marksData } = useQuery({
    queryKey: ['marks'],
    queryFn: () => apiFetch<{ marks: MarkEntry[] }>('/marks'),
  });

  const students = studentsData?.students || [];
  const marks = marksData?.marks || [];

  const saveMut = useMutation({
    mutationFn: () => {
      const max = Number(maxMarks);
      const entries = students
        .filter((s) => (scores[s.id] ?? '').trim() !== '')
        .map((s) => ({
          studentId: s.id,
          marks: Number(scores[s.id]),
          absent: false,
        }));
      return apiFetch('/marks', {
        method: 'POST',
        body: JSON.stringify({
          testName: testName.trim(),
          maxMarks: max,
          entries,
        }),
      });
    },
    onSuccess: () => {
      party();
      toast('Marks saved');
      setTestName('');
      setScores({});
      qc.invalidateQueries({ queryKey: ['marks'] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to save marks'),
  });

  return (
    <>
      <h2>Marks</h2>
      {marks.length === 0 ? (
        <p className="mute">No marks yet.</p>
      ) : (
        marks.map((m) => (
          <Card key={m.id}>
            <div className="row">
              <strong>
                {m.test_name}, {m.student_name}
              </strong>
              <span>
                {m.absent ? 'Absent' : `${m.marks}/${m.max_marks}`}
              </span>
            </div>
            <div className="bar">
              <span
                style={{
                  width: `${m.absent || m.marks === null ? 0 : (100 * Number(m.marks)) / Number(m.max_marks)}%`,
                }}
              />
            </div>
          </Card>
        ))
      )}

      <h2>Enter marks</h2>
      <Card>
        <input
          aria-label="Test name"
          placeholder="Test name"
          value={testName}
          onChange={(e) => setTestName(e.target.value)}
        />
        <input
          type="number"
          aria-label="Maximum marks"
          placeholder="Maximum marks"
          value={maxMarks}
          onChange={(e) => setMaxMarks(e.target.value)}
        />
        {students.map((s) => (
          <div key={s.id} className="row" style={{ marginTop: 8 }}>
            <span>{s.name}</span>
            <input
              type="number"
              aria-label={`Marks for ${s.name}`}
              style={{ width: 96, marginTop: 0 }}
              value={scores[s.id] ?? ''}
              onChange={(e) => setScores((p) => ({ ...p, [s.id]: e.target.value }))}
            />
          </div>
        ))}
        <Button
          full
          disabled={saveMut.isPending}
          onClick={() => {
            const max = Number(maxMarks);
            const entered = students.filter((s) => (scores[s.id] ?? '').trim() !== '');
            if (
              !testName.trim() ||
              !(max > 0) ||
              entered.length === 0 ||
              entered.some((s) => Number(scores[s.id]) < 0 || Number(scores[s.id]) > max)
            ) {
              toast('Enter a test name and marks within the maximum');
              return;
            }
            saveMut.mutate();
          }}
        >
          {saveMut.isPending ? 'Saving...' : 'Save marks'}
        </Button>
      </Card>
    </>
  );
}

export function FamilyProgressScreen() {
  const { selectedChildId } = useAuth();
  const { toast, party } = useFeedback();
  const qc = useQueryClient();

  const [fromDate, setFromDate] = useState(todayIST());
  const [toDate, setToDate] = useState(todayIST());
  const [reason, setReason] = useState('');

  const { data: marksData } = useQuery({
    queryKey: ['marks', 'family', selectedChildId],
    queryFn: () => apiFetch<{ marks: MarkEntry[] }>(`/marks?studentId=${selectedChildId}`),
    enabled: Boolean(selectedChildId),
  });

  const { data: attData } = useQuery({
    queryKey: ['attendance', 'student', selectedChildId],
    queryFn: () =>
      apiFetch<{
        records: Array<{ id: string; attendance_date: string; status: string; batch_name?: string }>;
      }>(`/attendance/student/${selectedChildId}`),
    enabled: Boolean(selectedChildId),
  });

  const { data: leaveData } = useQuery({
    queryKey: ['leave', 'family'],
    queryFn: () => apiFetch<{ requests: LeaveRequest[] }>('/leave'),
    enabled: Boolean(selectedChildId),
  });

  const sendLeave = useMutation({
    mutationFn: () =>
      apiFetch('/leave', {
        method: 'POST',
        body: JSON.stringify({
          studentId: selectedChildId,
          fromDate,
          toDate,
          reason: reason.trim(),
        }),
      }),
    onSuccess: () => {
      party();
      toast('Leave request sent to tutor');
      setReason('');
      qc.invalidateQueries({ queryKey: ['leave'] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to send leave request'),
  });

  const marks = marksData?.marks || [];
  const records = attData?.records || [];
  const myLeave = (leaveData?.requests || []).filter((l) => l.student_id === selectedChildId);

  return (
    <>
      <h2>Marks</h2>
      {marks.length === 0 ? (
        <p className="mute">No marks yet.</p>
      ) : (
        marks.map((m) => (
          <Card key={m.id}>
            <div className="row">
              <strong>{m.test_name}</strong>
              <span>{m.absent ? 'Absent' : `${m.marks}/${m.max_marks}`}</span>
            </div>
            <div className="bar">
              <span
                style={{
                  width: `${m.absent || m.marks === null ? 0 : (100 * Number(m.marks)) / Number(m.max_marks)}%`,
                }}
              />
            </div>
          </Card>
        ))
      )}

      <h2>Attendance</h2>
      {records.length === 0 ? (
        <p className="mute">No attendance marked yet.</p>
      ) : (
        records.map((r) => (
          <Card key={r.id} className="row">
            <div>
              <strong>{fmtDate(r.attendance_date)}</strong>
              <br />
              <small>{r.batch_name || 'Class'}</small>
            </div>
            <Chip status={r.status} />
          </Card>
        ))
      )}

      <h2>Request leave</h2>
      <Card>
        <div className="two">
          <label className="field-label">
            From
            <DatePickerBox
              value={fromDate}
              onChange={(v) => {
                setFromDate(v);
                if (toDate < v) setToDate(v);
              }}
            />
          </label>
          <label className="field-label">
            To
            <DatePickerBox
              value={toDate}
              min={fromDate}
              onChange={(v) => setToDate(v < fromDate ? fromDate : v)}
            />
          </label>
        </div>
        <input
          aria-label="Reason"
          placeholder="Reason for leave"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <Button
          full
          disabled={sendLeave.isPending}
          onClick={() => {
            if (!reason.trim()) {
              toast('Enter a reason for leave');
              return;
            }
            sendLeave.mutate();
          }}
        >
          {sendLeave.isPending ? 'Sending...' : 'Send leave request'}
        </Button>
      </Card>

      {myLeave.map((l) => {
        const range =
          l.from_date.slice(0, 10) === l.to_date.slice(0, 10)
            ? fmtDate(l.from_date)
            : `${fmtDate(l.from_date)} to ${fmtDate(l.to_date)}`;
        return (
          <Card key={l.id} className="row">
            <div>
              <strong>{range}</strong>
              <br />
              <small>{l.reason}</small>
            </div>
            <Chip status={l.status} />
          </Card>
        );
      })}
    </>
  );
}
