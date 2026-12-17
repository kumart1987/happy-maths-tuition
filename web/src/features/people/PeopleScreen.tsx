import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  Chip,
  ConfirmModal,
  IconButton,
} from '../../components/ui/Components';
import { DynamicForm, type FormFieldDef } from '../../components/ui/DynamicForm';
import { useFeedback } from '../../components/ui/ToastContext';
import { apiFetch } from '../../lib/api';
import { todayIST } from '../../lib/dates';
import { isValidPhone10 } from '../../lib/imageCompress';
import { inr, paiseToRupees } from '../../lib/money';
import type { Batch, Student, Tutor } from '../../types';

type PeopleTab = 'Students' | 'Tutors' | 'Batches';

export function PeopleScreen() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as PeopleTab) || 'Students';
  const [subTab, setSubTab] = useState<PeopleTab>(
    ['Students', 'Tutors', 'Batches'].includes(initialTab) ? initialTab : 'Students'
  );
  const [editingStudent, setEditingStudent] = useState<Student | 'new' | null>(null);
  const [editingTutor, setEditingTutor] = useState<Tutor | 'new' | null>(null);
  const [editingBatch, setEditingBatch] = useState<Batch | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'student' | 'tutor' | 'batch';
    id: string;
    name: string;
    extraMsg?: string;
    blockedMsg?: string;
  } | null>(null);

  const { toast, party } = useFeedback();
  const qc = useQueryClient();

  const { data: studentsData } = useQuery({
    queryKey: ['students'],
    queryFn: () => apiFetch<{ students: Student[]; deleted: Student[] }>('/students'),
  });
  const { data: tutorsData } = useQuery({
    queryKey: ['tutors'],
    queryFn: () => apiFetch<{ tutors: Tutor[]; deleted: Tutor[] }>('/tutors'),
  });
  const { data: batchesData } = useQuery({
    queryKey: ['batches'],
    queryFn: () => apiFetch<{ batches: Batch[]; deleted: Batch[] }>('/batches'),
  });

  const students = studentsData?.students || [];
  const deletedStudents = studentsData?.deleted || [];
  const tutors = tutorsData?.tutors || [];
  const deletedTutors = tutorsData?.deleted || [];
  const batches = batchesData?.batches || [];
  const deletedBatches = batchesData?.deleted || [];

  // Handle deep link from Fees "Change discount"
  const editStudentParam = searchParams.get('editStudent');
  React.useEffect(() => {
    if (editStudentParam && students.length > 0) {
      const found = students.find((s) => s.id === editStudentParam);
      if (found) {
        setSubTab('Students');
        setEditingStudent(found);
        setSearchParams({}, { replace: true });
      }
    }
  }, [editStudentParam, students, setSearchParams]);

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['students'] });
    qc.invalidateQueries({ queryKey: ['tutors'] });
    qc.invalidateQueries({ queryKey: ['batches'] });
    qc.invalidateQueries({ queryKey: ['fees'] });
    qc.invalidateQueries({ queryKey: ['salaries'] });
  };

  const saveStudent = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editingStudent && editingStudent !== 'new'
        ? apiFetch(`/students/${editingStudent.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : apiFetch('/students', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      party();
      toast('Student saved');
      setEditingStudent(null);
      invalidateAll();
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to save student'),
  });

  const saveTutor = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editingTutor && editingTutor !== 'new'
        ? apiFetch(`/tutors/${editingTutor.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : apiFetch('/tutors', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      party();
      toast('Tutor saved');
      setEditingTutor(null);
      invalidateAll();
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to save tutor'),
  });

  const deleteMut = useMutation({
    mutationFn: ({ kind, id }: { kind: 'student' | 'tutor' | 'batch'; id: string }) =>
      apiFetch(`/${kind}s${kind === 'batch' ? 'es' : ''}`.replace('batchs', 'batches') + `/${id}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      toast('Deleted');
      setDeleteTarget(null);
      invalidateAll();
    },
    onError: (err) => {
      toast(err instanceof Error ? err.message : 'Delete failed');
      setDeleteTarget(null);
    },
  });

  const restoreMut = useMutation({
    mutationFn: ({ kind, id }: { kind: 'student' | 'tutor' | 'batch'; id: string }) => {
      const base = kind === 'batch' ? 'batches' : `${kind}s`;
      return apiFetch(`/${base}/${id}/restore`, { method: 'POST' });
    },
    onSuccess: () => {
      toast('Restored');
      invalidateAll();
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Restore failed'),
  });

  // Student form definition (Section 3.9: two-per-row)
  const studentFields: FormFieldDef[] = useMemo(
    () => [
      { key: 'name', label: 'Student name *' },
      {
        key: 'classLevel',
        label: 'Class',
        type: 'select',
        options: ['Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10', 'Class 11', 'Class 12'].map(
          (c) => ({ value: c, label: c })
        ),
      },
      { key: 'dob', label: 'Date of birth', type: 'date' },
      { key: 'school', label: 'School' },
      { key: 'studentMobile', label: 'Student mobile', type: 'tel' },
      { key: 'parentName', label: 'Parent / guardian name *' },
      { key: 'parentMobile', label: 'Parent WhatsApp mobile *', type: 'tel' },
      { key: 'address', label: 'Address', type: 'area' },
      { key: 'emergencyName', label: 'Emergency contact name' },
      { key: 'emergencyMobile', label: 'Emergency contact mobile', type: 'tel' },
      { key: 'healthNotes', label: 'Health or other notes', type: 'area' },
      { key: 'joiningDate', label: 'Joining date', type: 'date' },
      {
        key: 'batchId',
        label: 'Batch (sets the fee)',
        type: 'select',
        options: [
          { value: '', label: 'Unassigned' },
          ...batches.map((b) => ({
            value: b.id,
            label: `${b.name}: ${inr(b.fee_amount_paise)} ${b.fee_type.toLowerCase()}`,
          })),
        ],
      },
      {
        key: 'discountType',
        label: 'Discount type',
        type: 'select',
        options: [
          { value: '₹', label: '₹' },
          { value: '%', label: '%' },
        ],
      },
      { key: 'discountValue', label: 'Discount value', type: 'number' },
      { key: 'discountReason', label: 'Discount reason' },
      { key: 'hoursThisMonth', label: 'Hours this month (hourly batch only)', type: 'number' },
    ],
    [batches]
  );

  // Tutor form definition (Section 3.9: two-per-row)
  const tutorFields: FormFieldDef[] = useMemo(
    () => [
      { key: 'name', label: 'Tutor name *' },
      { key: 'mobile', label: 'Mobile *', type: 'tel' },
      { key: 'email', label: 'Email', type: 'email' },
      { key: 'dob', label: 'Date of birth', type: 'date' },
      { key: 'address', label: 'Address', type: 'area' },
      { key: 'qualification', label: 'Qualification' },
      { key: 'experience', label: 'Experience' },
      { key: 'subjects', label: 'Subjects' },
      { key: 'joiningDate', label: 'Joining date', type: 'date' },
      { key: 'emergencyName', label: 'Emergency contact name' },
      { key: 'emergencyMobile', label: 'Emergency contact mobile', type: 'tel' },
      { key: 'paymentDetails', label: 'UPI ID or bank details' },
      {
        key: 'payType',
        label: 'Salary type',
        type: 'select',
        options: [
          { value: 'Monthly', label: 'Monthly' },
          { value: 'Hourly', label: 'Hourly' },
        ],
      },
      { key: 'rateRupees', label: 'Salary: ₹ per month, or ₹ per hour *', type: 'number' },
      { key: 'hoursThisMonth', label: 'Hours this month (hourly only)', type: 'number' },
    ],
    []
  );

  if (subTab === 'Students' && editingStudent) {
    const s = editingStudent === 'new' ? null : editingStudent;
    return (
      <DynamicForm
        title={s ? 'Edit student' : 'Add student'}
        fields={studentFields}
        saving={saveStudent.isPending}
        initialValues={{
          name: s?.name || '',
          classLevel: s?.class_level || 'Class 6',
          dob: s?.dob?.slice(0, 10) || '',
          school: s?.school || '',
          studentMobile: s?.student_mobile || '',
          parentName: s?.parent_name || '',
          parentMobile: s?.parent_mobile || '',
          address: s?.address || '',
          emergencyName: s?.emergency_name || '',
          emergencyMobile: s?.emergency_mobile || '',
          healthNotes: s?.health_notes || '',
          joiningDate: s?.joining_date?.slice(0, 10) || todayIST(),
          batchId: s?.batch_id || batches[0]?.id || '',
          discountType: s?.discount_type || '₹',
          discountValue: String(s?.discount_value ?? 0),
          discountReason: s?.discount_reason || '',
          hoursThisMonth: String(s?.hours_this_month ?? 0),
        }}
        onCancel={() => setEditingStudent(null)}
        onSubmit={(v) => {
          if (!v.name.trim() || !v.parentName.trim() || !v.parentMobile.trim()) {
            toast('Enter the student, parent name and parent mobile');
            return;
          }
          if (
            !isValidPhone10(v.parentMobile) ||
            (v.studentMobile && !isValidPhone10(v.studentMobile)) ||
            (v.emergencyMobile && !isValidPhone10(v.emergencyMobile))
          ) {
            toast('Mobile numbers need 10 digits');
            return;
          }
          const dVal = Math.max(0, Number(v.discountValue || 0));
          if (dVal > 0 && !v.discountReason.trim()) {
            toast('Enter a reason for the discount');
            return;
          }
          if (v.discountType === '%' && dVal > 100) {
            toast('Discount cannot exceed 100%');
            return;
          }
          saveStudent.mutate({
            ...v,
            batchId: v.batchId || null,
            discountValue: dVal,
            hoursThisMonth: Number(v.hoursThisMonth || 0),
          });
        }}
      />
    );
  }

  if (subTab === 'Tutors' && editingTutor) {
    const t = editingTutor === 'new' ? null : editingTutor;
    return (
      <DynamicForm
        title={t ? 'Edit tutor' : 'Add tutor'}
        fields={tutorFields}
        saving={saveTutor.isPending}
        initialValues={{
          name: t?.name || '',
          mobile: t?.mobile || '',
          email: t?.email || '',
          dob: t?.dob?.slice(0, 10) || '',
          address: t?.address || '',
          qualification: t?.qualification || '',
          experience: t?.experience || '',
          subjects: t?.subjects || '',
          joiningDate: t?.joining_date?.slice(0, 10) || todayIST(),
          emergencyName: t?.emergency_name || '',
          emergencyMobile: t?.emergency_mobile || '',
          paymentDetails: t?.payment_details || '',
          payType: t?.pay_type || 'Monthly',
          rateRupees: t ? String(paiseToRupees(t.rate_paise)) : '',
          hoursThisMonth: String(t?.hours_this_month ?? 0),
        }}
        onCancel={() => setEditingTutor(null)}
        onSubmit={(v) => {
          if (!v.name.trim() || !v.mobile.trim() || !(Number(v.rateRupees) > 0)) {
            toast('Enter name, mobile and salary');
            return;
          }
          if (
            !isValidPhone10(v.mobile) ||
            (v.emergencyMobile && !isValidPhone10(v.emergencyMobile))
          ) {
            toast('Mobile numbers need 10 digits');
            return;
          }
          saveTutor.mutate({
            ...v,
            rateRupees: Number(v.rateRupees),
            hoursThisMonth: Number(v.hoursThisMonth || 0),
          });
        }}
      />
    );
  }

  const filteredStudents = students.filter((s) =>
    `${s.name} ${s.class_level} ${s.parent_name} ${s.batch_name || ''}`
      .toLowerCase()
      .includes(searchQuery.toLowerCase())
  );

  return (
    <>
      <div className="row">
        {(['Students', 'Tutors', 'Batches'] as PeopleTab[]).map((tab) => (
          <Button
            key={tab}
            variant={subTab === tab ? 'primary' : 'alt'}
            full
            onClick={() => {
              setSubTab(tab);
              setSearchParams({ tab }, { replace: true });
            }}
          >
            {tab}
          </Button>
        ))}
      </div>

      {subTab === 'Students' && (
        <>
          <Button full onClick={() => setEditingStudent('new')}>
            + Add student
          </Button>
          <h2>Students</h2>
          <input
            aria-label="Search students"
            placeholder="Search by name"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ marginBottom: 12 }}
          />
          {filteredStudents.map((s) => (
            <Card key={s.id} className="row">
              <div>
                <strong>{s.name}</strong>
                <br />
                <small>
                  {s.class_level}, {s.batch_name || 'no batch'}. Parent: {s.parent_name},{' '}
                  {s.parent_mobile}
                </small>
              </div>
              <div className="acts">
                <Chip status={s.fee_status || 'Due'} />
                <IconButton
                  kind="edit"
                  label={`Edit ${s.name}`}
                  onClick={() => setEditingStudent(s)}
                />
                <IconButton
                  kind="del"
                  label={`Delete ${s.name}`}
                  onClick={() =>
                    setDeleteTarget({
                      kind: 'student',
                      id: s.id,
                      name: s.name,
                      extraMsg:
                        (s.pending_paise || 0) > 0
                          ? `Fees of ${inr(s.pending_paise)} are still pending. `
                          : '',
                    })
                  }
                />
              </div>
            </Card>
          ))}

          {deletedStudents.length > 0 && (
            <>
              <h2>Deleted</h2>
              {deletedStudents.map((s) => (
                <Card key={s.id} className="row">
                  <div>
                    <strong>{s.name}</strong>
                    <br />
                    <small>Hidden from lists</small>
                  </div>
                  <Button
                    variant="alt"
                    onClick={() => restoreMut.mutate({ kind: 'student', id: s.id })}
                  >
                    Restore
                  </Button>
                </Card>
              ))}
            </>
          )}
        </>
      )}

      {subTab === 'Tutors' && (
        <>
          <Button full onClick={() => setEditingTutor('new')}>
            + Add tutor
          </Button>
          <h2>Tutors</h2>
          {tutors.map((t) => (
            <Card key={t.id} className="row">
              <div>
                <strong>{t.name}</strong>
                <br />
                <small>
                  {[
                    t.qualification,
                    t.mobile,
                    `${t.pay_type}: ${inr(t.rate_paise)}${t.pay_type === 'Hourly' ? ' per hour' : ''}`,
                  ]
                    .filter(Boolean)
                    .join('. ')}
                </small>
              </div>
              <div className="acts">
                <IconButton
                  kind="edit"
                  label={`Edit ${t.name}`}
                  onClick={() => setEditingTutor(t)}
                />
                <IconButton
                  kind="del"
                  label={`Delete ${t.name}`}
                  onClick={() =>
                    setDeleteTarget({
                      kind: 'tutor',
                      id: t.id,
                      name: t.name,
                      blockedMsg:
                        (t.batch_count || 0) > 0
                          ? `Reassign this tutor’s ${t.batch_count} batch(es) to another tutor first.`
                          : undefined,
                    })
                  }
                />
              </div>
            </Card>
          ))}

          {deletedTutors.length > 0 && (
            <>
              <h2>Deleted</h2>
              {deletedTutors.map((t) => (
                <Card key={t.id} className="row">
                  <div>
                    <strong>{t.name}</strong>
                    <br />
                    <small>Hidden from lists</small>
                  </div>
                  <Button
                    variant="alt"
                    onClick={() => restoreMut.mutate({ kind: 'tutor', id: t.id })}
                  >
                    Restore
                  </Button>
                </Card>
              ))}
            </>
          )}
        </>
      )}

      {subTab === 'Batches' && (
        <BatchesSection
          batches={batches}
          deletedBatches={deletedBatches}
          tutors={tutors}
          students={students}
          editingBatch={editingBatch}
          setEditingBatch={setEditingBatch}
          onAskDelete={(b) =>
            setDeleteTarget({
              kind: 'batch',
              id: b.id,
              name: b.name,
              blockedMsg:
                (b.students?.length || 0) > 0
                  ? `Move its ${b.students!.length} student${b.students!.length > 1 ? 's' : ''} to another batch first.`
                  : undefined,
            })
          }
          onRestore={(id) => restoreMut.mutate({ kind: 'batch', id })}
          onSaved={invalidateAll}
        />
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.blockedMsg
            ? `Cannot delete ${deleteTarget.name}`
            : `Delete ${deleteTarget?.name || ''}?`
        }
        message={
          deleteTarget?.blockedMsg ||
          `${deleteTarget?.extraMsg || ''}You can restore it later from the Deleted list.`
        }
        singleOk={Boolean(deleteTarget?.blockedMsg)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget && !deleteTarget.blockedMsg) {
            deleteMut.mutate({ kind: deleteTarget.kind, id: deleteTarget.id });
          }
        }}
      />
    </>
  );
}

function BatchesSection({
  batches,
  deletedBatches,
  tutors,
  students,
  editingBatch,
  setEditingBatch,
  onAskDelete,
  onRestore,
  onSaved,
}: {
  batches: Batch[];
  deletedBatches: Batch[];
  tutors: Tutor[];
  students: Student[];
  editingBatch: Batch | null;
  setEditingBatch: (b: Batch | null) => void;
  onAskDelete: (b: Batch) => void;
  onRestore: (id: string) => void;
  onSaved: () => void;
}) {
  const { toast, party } = useFeedback();
  const [name, setName] = useState('');
  const [days, setDays] = useState('');
  const [timeLabel, setTimeLabel] = useState('');
  const [tutorId, setTutorId] = useState(tutors[0]?.id || '');
  const [feeType, setFeeType] = useState<'Monthly' | 'Hourly'>('Monthly');
  const [feeAmountRupees, setFeeAmountRupees] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  React.useEffect(() => {
    if (editingBatch) {
      setName(editingBatch.name);
      setDays(editingBatch.days);
      setTimeLabel(editingBatch.time_label);
      setTutorId(editingBatch.tutor_id || tutors[0]?.id || '');
      setFeeType(editingBatch.fee_type);
      setFeeAmountRupees(String(paiseToRupees(editingBatch.fee_amount_paise)));
      setSelectedStudentIds((editingBatch.students || []).map((s) => s.id));
    } else {
      setName('');
      setDays('');
      setTimeLabel('');
      setTutorId(tutors[0]?.id || '');
      setFeeType('Monthly');
      setFeeAmountRupees('');
      setSelectedStudentIds([]);
    }
  }, [editingBatch, tutors]);

  const saveBatch = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editingBatch
        ? apiFetch(`/batches/${editingBatch.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : apiFetch('/batches', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      party();
      toast('Batch saved');
      setEditingBatch(null);
      setName('');
      setDays('');
      setTimeLabel('');
      setFeeAmountRupees('');
      setSelectedStudentIds([]);
      onSaved();
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to save batch'),
  });

  const toggleStudent = (id: string) =>
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );

  return (
    <>
      <h2>Batches</h2>
      {batches.map((b) => (
        <Card key={b.id} className="row">
          <div>
            <strong>{b.name}</strong>
            <br />
            <small>
              {[b.days, b.time_label, b.tutor_name].filter(Boolean).join(', ')}. Fee:{' '}
              {inr(b.fee_amount_paise)} {b.fee_type.toLowerCase()}. Students:{' '}
              {b.students?.length ? b.students.map((s) => s.name).join(', ') : 'none yet'}
            </small>
          </div>
          <div className="acts">
            <IconButton
              kind="edit"
              label={`Edit ${b.name}`}
              onClick={() => setEditingBatch(b)}
            />
            <IconButton
              kind="del"
              label={`Delete ${b.name}`}
              onClick={() => onAskDelete(b)}
            />
          </div>
        </Card>
      ))}

      {deletedBatches.length > 0 && (
        <>
          <h2>Deleted</h2>
          {deletedBatches.map((b) => (
            <Card key={b.id} className="row">
              <div>
                <strong>{b.name}</strong>
                <br />
                <small>Hidden from lists</small>
              </div>
              <Button variant="alt" onClick={() => onRestore(b.id)}>
                Restore
              </Button>
            </Card>
          ))}
        </>
      )}

      <h2>{editingBatch ? 'Edit batch' : 'Add batch'}</h2>
      <Card>
        <input
          aria-label="Batch name"
          placeholder="Batch name *"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="two">
          <input
            aria-label="Days"
            placeholder="Days, e.g. Mon, Wed"
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
          <input
            aria-label="Time"
            placeholder="Time, e.g. 5 to 6 pm"
            value={timeLabel}
            onChange={(e) => setTimeLabel(e.target.value)}
          />
        </div>
        <label className="field-label">
          Tutor *
          <select
            aria-label="Tutor"
            value={tutorId}
            onChange={(e) => setTutorId(e.target.value)}
          >
            {tutors.length === 0 ? (
              <option value="">Add a tutor first</option>
            ) : (
              tutors.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))
            )}
          </select>
        </label>
        <div className="two">
          <label className="field-label">
            Tuition fee type
            <select
              aria-label="Tuition fee type"
              value={feeType}
              onChange={(e) => setFeeType(e.target.value as 'Monthly' | 'Hourly')}
            >
              <option value="Monthly">Monthly</option>
              <option value="Hourly">Hourly</option>
            </select>
          </label>
          <label className="field-label">
            Fee amount (₹) *
            <input
              type="number"
              min="0"
              aria-label="Fee amount"
              value={feeAmountRupees}
              onChange={(e) => setFeeAmountRupees(e.target.value)}
            />
          </label>
        </div>
        <p className="mute" style={{ marginTop: 12 }}>
          Students (each belongs to one batch)
        </p>
        {students.map((s) => (
          <label key={s.id} className="pick-row">
            <input
              type="checkbox"
              checked={selectedStudentIds.includes(s.id)}
              onChange={() => toggleStudent(s.id)}
            />
            <span>{s.name}</span>
            <small>
              {s.class_level}, now in {s.batch_name || 'no batch'}
            </small>
          </label>
        ))}

        <Button
          full
          disabled={saveBatch.isPending}
          onClick={() => {
            if (!tutorId) {
              toast('Add a tutor first');
              return;
            }
            if (!name.trim() || !(Number(feeAmountRupees) > 0)) {
              toast('Enter a batch name and fee');
              return;
            }
            saveBatch.mutate({
              name: name.trim(),
              days: days.trim(),
              timeLabel: timeLabel.trim(),
              tutorId,
              feeType,
              feeAmountRupees: Number(feeAmountRupees),
              studentIds: selectedStudentIds,
            });
          }}
        >
          {saveBatch.isPending ? 'Saving...' : editingBatch ? 'Save batch' : 'Add batch'}
        </Button>
        {editingBatch && (
          <Button variant="alt" full onClick={() => setEditingBatch(null)}>
            Cancel
          </Button>
        )}
      </Card>
    </>
  );
}
