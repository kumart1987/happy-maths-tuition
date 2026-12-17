import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  Chip,
  ConfirmModal,
  DatePickerBox,
  IconButton,
  Line,
} from '../../components/ui/Components';
import { ExcelExportModal } from '../../components/ui/ExcelExportModal';
import { useFeedback } from '../../components/ui/ToastContext';
import { apiFetch } from '../../lib/api';
import { currentMonthIST, fmtDate, fmtMonth, todayIST } from '../../lib/dates';
import { inr, paiseToRupees } from '../../lib/money';
import type { FeeInvoice, Payment, SalaryRun } from '../../types';
import { useAuth } from '../auth/AuthContext';

interface DeletedInvoice {
  id: string;
  student_name: string;
  class_level: string;
  batch_name?: string | null;
}

export function MoneyScreen() {
  const [tab, setTab] = useState<'Fees' | 'Salaries'>('Fees');
  const [month] = useState(currentMonthIST());
  const [filter, setFilter] = useState<'All' | 'Pending' | 'Paid'>('All');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'UPI' | 'Cash' | 'Bank transfer'>('UPI');
  const [payDate, setPayDate] = useState(todayIST());

  // Invoice edit modal state
  const [editingInvoice, setEditingInvoice] = useState<FeeInvoice | null>(null);
  const [invGross, setInvGross] = useState('');
  const [invDiscount, setInvDiscount] = useState('');
  const [invArrears, setInvArrears] = useState('');
  const [invHours, setInvHours] = useState('');

  // Payment edit modal state
  const [editingPayment, setEditingPayment] = useState<Payment | null>(null);
  const [editPayAmt, setEditPayAmt] = useState('');
  const [editPayMode, setEditPayMode] = useState<'UPI' | 'Cash' | 'Bank transfer'>('UPI');
  const [editPayDate, setEditPayDate] = useState('');
  const [editPayNote, setEditPayNote] = useState('');

  // Salary approve/edit modal state
  const [slipRun, setSlipRun] = useState<SalaryRun | null>(null);
  const [editingSalary, setEditingSalary] = useState<SalaryRun | null>(null);
  const [salHours, setSalHours] = useState('0');
  const [salRate, setSalRate] = useState('0');
  const [bonusRupees, setBonusRupees] = useState('0');
  const [deductionRupees, setDeductionRupees] = useState('0');
  const [salStatus, setSalStatus] = useState<'draft' | 'approved' | 'paid'>('draft');
  const [salaryMode, setSalaryMode] = useState<'UPI' | 'Cash' | 'Bank transfer'>('UPI');
  const [salNote, setSalNote] = useState('');

  // Delete confirm & Excel export state
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'invoice' | 'payment' | 'salary';
    id: string;
    label: string;
  } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const navigate = useNavigate();
  const { toast, party } = useFeedback();
  const qc = useQueryClient();

  const { data: feesData } = useQuery({
    queryKey: ['fees', month],
    queryFn: () =>
      apiFetch<{
        summary: {
          total_due_paise: number;
          discounts_paise: number;
          paid_paise: number;
          pending_paise: number;
        };
        invoices: FeeInvoice[];
        deletedInvoices?: DeletedInvoice[];
      }>(`/fees?month=${month}`),
  });

  const { data: salData } = useQuery({
    queryKey: ['salaries', month],
    queryFn: () =>
      apiFetch<{ salaries: SalaryRun[]; deletedSalaries?: SalaryRun[] }>(
        `/salaries?month=${month}`
      ),
  });

  const invoices = feesData?.invoices || [];
  const deletedInvoices = feesData?.deletedInvoices || [];
  const salaries = salData?.salaries || [];
  const deletedSalaries = salData?.deletedSalaries || [];
  const selectedInv = invoices.find((i) => i.student_id === selectedStudentId) || null;

  useEffect(() => {
    if (selectedInv) {
      setPayAmount(String(paiseToRupees(selectedInv.pending_paise)));
    }
  }, [selectedInv?.id, selectedInv?.pending_paise]); // eslint-disable-line react-hooks/exhaustive-deps

  const invalidateMoney = () => {
    qc.invalidateQueries({ queryKey: ['fees'] });
    qc.invalidateQueries({ queryKey: ['salaries'] });
    qc.invalidateQueries({ queryKey: ['students'] });
  };

  const payMut = useMutation({
    mutationFn: () =>
      apiFetch('/fees/pay', {
        method: 'POST',
        body: JSON.stringify({
          invoiceId: selectedInv!.id,
          amountRupees: Number(payAmount),
          mode: payMode,
          paidOn: payDate,
        }),
      }),
    onSuccess: () => {
      party();
      toast('Payment recorded');
      invalidateMoney();
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to record payment'),
  });

  const updateInvoiceMut = useMutation({
    mutationFn: () =>
      apiFetch(`/fees/invoice/${editingInvoice!.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          grossRupees: Number(invGross || 0),
          discountRupees: Number(invDiscount || 0),
          arrearsRupees: Number(invArrears || 0),
          hours: Number(invHours || 0),
        }),
      }),
    onSuccess: () => {
      party();
      toast('Fee invoice updated');
      setEditingInvoice(null);
      invalidateMoney();
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to update invoice'),
  });

  const updatePaymentMut = useMutation({
    mutationFn: () =>
      apiFetch(`/fees/payment/${editingPayment!.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          amountRupees: Number(editPayAmt),
          mode: editPayMode,
          paidOn: editPayDate,
          note: editPayNote.trim() || null,
        }),
      }),
    onSuccess: () => {
      party();
      toast('Payment updated');
      setEditingPayment(null);
      invalidateMoney();
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to update payment'),
  });

  const approveSalMut = useMutation({
    mutationFn: () =>
      apiFetch(`/salaries/${slipRun!.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          bonusRupees: Number(bonusRupees || 0),
          deductionRupees: Number(deductionRupees || 0),
          mode: salaryMode,
        }),
      }),
    onSuccess: () => {
      party();
      toast('Salary marked as paid');
      setSlipRun(null);
      invalidateMoney();
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to pay salary'),
  });

  const updateSalaryMut = useMutation({
    mutationFn: () =>
      apiFetch(`/salaries/${editingSalary!.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          hours: Number(salHours || 0),
          rateRupees: Number(salRate || 0),
          bonusRupees: Number(bonusRupees || 0),
          deductionRupees: Number(deductionRupees || 0),
          status: salStatus,
          mode: salaryMode,
          note: salNote.trim() || null,
        }),
      }),
    onSuccess: () => {
      party();
      toast('Salary updated');
      setEditingSalary(null);
      invalidateMoney();
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to update salary'),
  });

  const deleteMut = useMutation({
    mutationFn: ({ kind, id }: { kind: 'invoice' | 'payment' | 'salary'; id: string }) => {
      if (kind === 'invoice') return apiFetch(`/fees/invoice/${id}`, { method: 'DELETE' });
      if (kind === 'payment') return apiFetch(`/fees/payment/${id}`, { method: 'DELETE' });
      return apiFetch(`/salaries/${id}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      toast('Deleted');
      setDeleteTarget(null);
      invalidateMoney();
    },
    onError: (err) => {
      toast(err instanceof Error ? err.message : 'Delete failed');
      setDeleteTarget(null);
    },
  });

  const restoreMut = useMutation({
    mutationFn: ({ kind, id }: { kind: 'invoice' | 'salary'; id: string }) =>
      apiFetch(
        kind === 'invoice' ? `/fees/invoice/${id}/restore` : `/salaries/${id}/restore`,
        { method: 'POST' }
      ),
    onSuccess: () => {
      toast('Restored');
      invalidateMoney();
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Restore failed'),
  });

  const filteredInvoices = invoices.filter((inv) => {
    if (inv.student_id === selectedStudentId) return true;
    if (filter === 'Paid') return inv.pending_paise === 0;
    if (filter === 'Pending') return inv.pending_paise > 0;
    return true;
  });

  return (
    <>
      <div className="row">
        {(['Fees', 'Salaries'] as const).map((m) => (
          <Button
            key={m}
            variant={tab === m ? 'primary' : 'alt'}
            full
            onClick={() => setTab(m)}
          >
            {m}
          </Button>
        ))}
      </div>

      <Button variant="alt" full onClick={() => setExportOpen(true)}>
        📊 Download Excel report
      </Button>

      {tab === 'Fees' ? (
        <>
          <h2>{fmtMonth(month)} fees</h2>
          <Card>
            <Line label="Total due (incl. old dues)" value={inr(feesData?.summary.total_due_paise)} />
            <Line label="Discounts given" value={inr(feesData?.summary.discounts_paise)} />
            <Line label="Paid" value={inr(feesData?.summary.paid_paise)} />
            <Line label="Pending" value={inr(feesData?.summary.pending_paise)} />
          </Card>

          <div className="row">
            {(['All', 'Pending', 'Paid'] as const).map((f) => (
              <Button
                key={f}
                variant={filter === f ? 'primary' : 'alt'}
                full
                onClick={() => {
                  setFilter(f);
                  setSelectedStudentId('');
                }}
              >
                {f}
              </Button>
            ))}
          </div>

          <label className="field-label">
            Student
            <select
              aria-label="Student"
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
            >
              <option value="">Select a student</option>
              {filteredInvoices.map((inv) => (
                <option key={inv.id} value={inv.student_id}>
                  {inv.student_name} ({inv.class_level})
                </option>
              ))}
            </select>
          </label>

          {!selectedInv ? (
            <p className="mute" style={{ marginTop: 12 }}>
              Choose a student to see fee details.
            </p>
          ) : (
            <Card style={{ marginTop: 12 }}>
              <div className="row">
                <div>
                  <strong>{selectedInv.student_name}</strong>
                  <br />
                  <small>{selectedInv.batch_name || 'No batch'}</small>
                </div>
                <div className="acts">
                  <Chip status={selectedInv.fee_status} />
                  <IconButton
                    kind="edit"
                    label={`Edit fee for ${selectedInv.student_name}`}
                    onClick={() => {
                      setEditingInvoice(selectedInv);
                      setInvGross(String(paiseToRupees(selectedInv.gross_paise)));
                      setInvDiscount(String(paiseToRupees(selectedInv.discount_paise)));
                      setInvArrears(String(paiseToRupees(selectedInv.arrears_paise)));
                      setInvHours(String(selectedInv.hours ?? 0));
                    }}
                  />
                  <IconButton
                    kind="del"
                    label={`Delete fee for ${selectedInv.student_name}`}
                    onClick={() =>
                      setDeleteTarget({
                        kind: 'invoice',
                        id: selectedInv.id,
                        label: `${selectedInv.student_name}’s ${fmtMonth(month)} fee invoice`,
                      })
                    }
                  />
                </div>
              </div>

              <div style={{ marginTop: 10 }}>
                <Line label="Batch fee" value={inr(selectedInv.gross_paise)} />
                {selectedInv.discount_paise > 0 && (
                  <Line
                    label={`Discount: ${selectedInv.discount_reason || 'Applied'}`}
                    value={`− ${inr(selectedInv.discount_paise)}`}
                  />
                )}
                {selectedInv.arrears_paise > 0 && (
                  <Line label="Old dues" value={inr(selectedInv.arrears_paise)} />
                )}
                <Line label="Paid" value={inr(selectedInv.paid_paise)} />
                <Line label="Pending" value={inr(selectedInv.pending_paise)} />
              </div>

              {selectedInv.pending_paise > 0 && (
                <>
                  <input
                    type="number"
                    aria-label="Amount received"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                  <div className="two">
                    <select
                      aria-label="Payment mode"
                      value={payMode}
                      onChange={(e) =>
                        setPayMode(e.target.value as 'UPI' | 'Cash' | 'Bank transfer')
                      }
                    >
                      <option value="UPI">UPI</option>
                      <option value="Cash">Cash</option>
                      <option value="Bank transfer">Bank transfer</option>
                    </select>
                    <DatePickerBox value={payDate} onChange={setPayDate} />
                  </div>
                  <Button
                    full
                    disabled={payMut.isPending}
                    onClick={() => {
                      const v = Number(payAmount);
                      if (!(v > 0) || v > paiseToRupees(selectedInv.pending_paise)) {
                        toast(`Enter an amount up to ${inr(selectedInv.pending_paise)}`);
                        return;
                      }
                      payMut.mutate();
                    }}
                  >
                    {payMut.isPending ? 'Recording...' : 'Record payment'}
                  </Button>
                  <Button
                    variant="alt"
                    full
                    onClick={() =>
                      navigate(`/admin/messages?tpl=fee_reminder&studentId=${selectedInv.student_id}`)
                    }
                  >
                    Send reminder
                  </Button>
                </>
              )}

              <Button
                variant="alt"
                full
                onClick={() =>
                  navigate(`/admin/people?tab=Students&editStudent=${selectedInv.student_id}`)
                }
              >
                Change discount
              </Button>

              {selectedInv.payments.length > 0 && (
                <div style={{ marginTop: 14, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
                  <small className="mute">Recorded payments</small>
                  {selectedInv.payments.map((p) => (
                    <div key={p.id} className="row" style={{ marginTop: 8 }}>
                      <div>
                        <strong>{inr(p.amount_paise)}</strong>
                        <br />
                        <small>
                          {fmtDate(p.paid_on)}, {p.mode}
                          {p.note ? ` · ${p.note}` : ''}
                        </small>
                      </div>
                      <div className="acts">
                        <IconButton
                          kind="edit"
                          label={`Edit payment ${inr(p.amount_paise)}`}
                          onClick={() => {
                            setEditingPayment(p);
                            setEditPayAmt(String(paiseToRupees(p.amount_paise)));
                            setEditPayMode(p.mode);
                            setEditPayDate(p.paid_on.slice(0, 10));
                            setEditPayNote(p.note || '');
                          }}
                        />
                        <IconButton
                          kind="del"
                          label={`Delete payment ${inr(p.amount_paise)}`}
                          onClick={() =>
                            setDeleteTarget({
                              kind: 'payment',
                              id: p.id,
                              label: `payment of ${inr(p.amount_paise)}`,
                            })
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {deletedInvoices.length > 0 && (
            <>
              <h2>Deleted fees</h2>
              {deletedInvoices.map((di) => (
                <Card key={di.id} className="row">
                  <div>
                    <strong>{di.student_name}</strong>
                    <br />
                    <small>
                      {di.class_level}
                      {di.batch_name ? `, ${di.batch_name}` : ''} · Hidden from fees
                    </small>
                  </div>
                  <Button
                    variant="alt"
                    onClick={() => restoreMut.mutate({ kind: 'invoice', id: di.id })}
                  >
                    Restore
                  </Button>
                </Card>
              ))}
            </>
          )}
        </>
      ) : (
        <>
          <h2>{fmtMonth(month)} salaries</h2>
          {salaries.length === 0 ? (
            <p className="mute">No tutors added yet.</p>
          ) : (
            salaries.map((s) => (
              <Card key={s.id} className="row">
                <div>
                  <strong>{s.tutor_name}</strong>
                  <br />
                  <small>
                    {s.pay_type === 'Hourly'
                      ? `${s.hours} hours × ${inr(s.rate_paise)} = ${inr(s.net_paise)}`
                      : `Fixed salary ${inr(s.net_paise)}`}
                    {s.bonus_paise > 0 ? ` (+${inr(s.bonus_paise)} bonus)` : ''}
                    {s.deduction_paise > 0 ? ` (−${inr(s.deduction_paise)} ded.)` : ''}
                  </small>
                </div>
                <div className="acts">
                  {s.status === 'paid' ? (
                    <Chip status="Paid" />
                  ) : (
                    <Button
                      onClick={() => {
                        setSlipRun(s);
                        setBonusRupees(String(paiseToRupees(s.bonus_paise)));
                        setDeductionRupees(String(paiseToRupees(s.deduction_paise)));
                        setSalaryMode(s.mode || 'UPI');
                      }}
                    >
                      Pay
                    </Button>
                  )}
                  <IconButton
                    kind="edit"
                    label={`Edit salary for ${s.tutor_name}`}
                    onClick={() => {
                      setEditingSalary(s);
                      setSalHours(String(s.hours ?? 0));
                      setSalRate(String(paiseToRupees(s.rate_paise)));
                      setBonusRupees(String(paiseToRupees(s.bonus_paise)));
                      setDeductionRupees(String(paiseToRupees(s.deduction_paise)));
                      setSalStatus(s.status);
                      setSalaryMode(s.mode || 'UPI');
                      setSalNote(s.note || '');
                    }}
                  />
                  <IconButton
                    kind="del"
                    label={`Delete salary for ${s.tutor_name}`}
                    onClick={() =>
                      setDeleteTarget({
                        kind: 'salary',
                        id: s.id,
                        label: `${s.tutor_name}’s ${fmtMonth(month)} salary`,
                      })
                    }
                  />
                </div>
              </Card>
            ))
          )}

          {deletedSalaries.length > 0 && (
            <>
              <h2>Deleted salaries</h2>
              {deletedSalaries.map((ds) => (
                <Card key={ds.id} className="row">
                  <div>
                    <strong>{ds.tutor_name}</strong>
                    <br />
                    <small>Hidden from salaries</small>
                  </div>
                  <Button
                    variant="alt"
                    onClick={() => restoreMut.mutate({ kind: 'salary', id: ds.id })}
                  >
                    Restore
                  </Button>
                </Card>
              ))}
            </>
          )}
        </>
      )}

      {/* Edit Fee Invoice Modal */}
      {editingInvoice && (
        <div className="modal-backdrop" onClick={() => setEditingInvoice(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginTop: 0 }}>Edit fee: {editingInvoice.student_name}</h2>
            <div className="two">
              <label className="field-label">
                Batch fee (₹)
                <input
                  type="number"
                  min="0"
                  value={invGross}
                  onChange={(e) => setInvGross(e.target.value)}
                />
              </label>
              <label className="field-label">
                Discount (₹)
                <input
                  type="number"
                  min="0"
                  value={invDiscount}
                  onChange={(e) => setInvDiscount(e.target.value)}
                />
              </label>
              <label className="field-label">
                Old dues (₹)
                <input
                  type="number"
                  min="0"
                  value={invArrears}
                  onChange={(e) => setInvArrears(e.target.value)}
                />
              </label>
              <label className="field-label">
                Hours
                <input
                  type="number"
                  min="0"
                  value={invHours}
                  onChange={(e) => setInvHours(e.target.value)}
                />
              </label>
            </div>
            <div className="row" style={{ marginTop: 14 }}>
              <Button variant="alt" onClick={() => setEditingInvoice(null)}>
                Cancel
              </Button>
              <Button
                disabled={updateInvoiceMut.isPending}
                onClick={() => updateInvoiceMut.mutate()}
              >
                {updateInvoiceMut.isPending ? 'Saving...' : 'Save'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Payment Modal */}
      {editingPayment && (
        <div className="modal-backdrop" onClick={() => setEditingPayment(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginTop: 0 }}>Edit payment</h2>
            <label className="field-label">
              Amount (₹)
              <input
                type="number"
                min="1"
                value={editPayAmt}
                onChange={(e) => setEditPayAmt(e.target.value)}
              />
            </label>
            <div className="two">
              <label className="field-label">
                Mode
                <select
                  value={editPayMode}
                  onChange={(e) =>
                    setEditPayMode(e.target.value as 'UPI' | 'Cash' | 'Bank transfer')
                  }
                >
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash</option>
                  <option value="Bank transfer">Bank transfer</option>
                </select>
              </label>
              <label className="field-label">
                Date
                <DatePickerBox value={editPayDate} onChange={setEditPayDate} />
              </label>
            </div>
            <label className="field-label">
              Note
              <input
                value={editPayNote}
                onChange={(e) => setEditPayNote(e.target.value)}
              />
            </label>
            <div className="row" style={{ marginTop: 14 }}>
              <Button variant="alt" onClick={() => setEditingPayment(null)}>
                Cancel
              </Button>
              <Button
                disabled={updatePaymentMut.isPending}
                onClick={() => updatePaymentMut.mutate()}
              >
                {updatePaymentMut.isPending ? 'Saving...' : 'Save'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Approve & Pay Salary Modal */}
      {slipRun && (
        <div className="modal-backdrop" onClick={() => setSlipRun(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginTop: 0 }}>Pay {slipRun.tutor_name}</h2>
            <p className="mute">Base: {inr(slipRun.base_paise)}</p>
            <div className="two">
              <label className="field-label">
                Bonus (₹)
                <input
                  type="number"
                  min="0"
                  value={bonusRupees}
                  onChange={(e) => setBonusRupees(e.target.value)}
                />
              </label>
              <label className="field-label">
                Deduction (₹)
                <input
                  type="number"
                  min="0"
                  value={deductionRupees}
                  onChange={(e) => setDeductionRupees(e.target.value)}
                />
              </label>
            </div>
            <select
              aria-label="Payment mode"
              value={salaryMode}
              onChange={(e) =>
                setSalaryMode(e.target.value as 'UPI' | 'Cash' | 'Bank transfer')
              }
            >
              <option value="UPI">UPI</option>
              <option value="Cash">Cash</option>
              <option value="Bank transfer">Bank transfer</option>
            </select>
            <div className="row" style={{ marginTop: 14 }}>
              <Button variant="alt" onClick={() => setSlipRun(null)}>
                Cancel
              </Button>
              <Button
                disabled={approveSalMut.isPending}
                onClick={() => approveSalMut.mutate()}
              >
                {approveSalMut.isPending ? 'Saving...' : 'Confirm & Pay'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Salary Modal */}
      {editingSalary && (
        <div className="modal-backdrop" onClick={() => setEditingSalary(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginTop: 0 }}>Edit salary: {editingSalary.tutor_name}</h2>
            <div className="two">
              <label className="field-label">
                Rate (₹)
                <input
                  type="number"
                  min="0"
                  value={salRate}
                  onChange={(e) => setSalRate(e.target.value)}
                />
              </label>
              <label className="field-label">
                Hours
                <input
                  type="number"
                  min="0"
                  value={salHours}
                  onChange={(e) => setSalHours(e.target.value)}
                />
              </label>
              <label className="field-label">
                Bonus (₹)
                <input
                  type="number"
                  min="0"
                  value={bonusRupees}
                  onChange={(e) => setBonusRupees(e.target.value)}
                />
              </label>
              <label className="field-label">
                Deduction (₹)
                <input
                  type="number"
                  min="0"
                  value={deductionRupees}
                  onChange={(e) => setDeductionRupees(e.target.value)}
                />
              </label>
              <label className="field-label">
                Status
                <select
                  value={salStatus}
                  onChange={(e) =>
                    setSalStatus(e.target.value as 'draft' | 'approved' | 'paid')
                  }
                >
                  <option value="draft">Draft</option>
                  <option value="approved">Approved</option>
                  <option value="paid">Paid</option>
                </select>
              </label>
              <label className="field-label">
                Mode
                <select
                  value={salaryMode}
                  onChange={(e) =>
                    setSalaryMode(e.target.value as 'UPI' | 'Cash' | 'Bank transfer')
                  }
                >
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash</option>
                  <option value="Bank transfer">Bank transfer</option>
                </select>
              </label>
            </div>
            <label className="field-label">
              Note
              <input value={salNote} onChange={(e) => setSalNote(e.target.value)} />
            </label>
            <div className="row" style={{ marginTop: 14 }}>
              <Button variant="alt" onClick={() => setEditingSalary(null)}>
                Cancel
              </Button>
              <Button
                disabled={updateSalaryMut.isPending}
                onClick={() => updateSalaryMut.mutate()}
              >
                {updateSalaryMut.isPending ? 'Saving...' : 'Save'}
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.label || ''}?`}
        message={
          deleteTarget?.kind === 'payment'
            ? 'This will remove the payment and add the amount back to the pending fee balance.'
            : 'You can restore it later from the Deleted list.'
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            deleteMut.mutate({ kind: deleteTarget.kind, id: deleteTarget.id });
          }
        }}
      />

      <ExcelExportModal
        open={exportOpen}
        defaultType={tab === 'Salaries' ? 'salaries' : 'fees'}
        onClose={() => setExportOpen(false)}
      />
    </>
  );
}

export function TutorSalaryScreen() {
  const month = currentMonthIST();
  const { data } = useQuery({
    queryKey: ['salaries', month],
    queryFn: () => apiFetch<{ salaries: SalaryRun[] }>(`/salaries?month=${month}`),
  });
  const sal = data?.salaries[0];

  return (
    <>
      <h2>My salary</h2>
      {!sal ? (
        <p className="mute">No salary record for {fmtMonth(month)} yet.</p>
      ) : (
        <Card className="row">
          <div>
            <strong>{fmtMonth(sal.month)}</strong>
            <br />
            <small>
              {sal.pay_type}: {inr(sal.net_paise)}
              {sal.bonus_paise > 0 ? ` (incl. +${inr(sal.bonus_paise)} bonus)` : ''}
              {sal.deduction_paise > 0 ? ` (−${inr(sal.deduction_paise)} deduction)` : ''}
            </small>
          </div>
          <Chip status={sal.status === 'paid' ? 'Paid' : 'Draft'} />
        </Card>
      )}
    </>
  );
}

export function FamilyFeesScreen() {
  const { selectedChildId } = useAuth();
  const month = currentMonthIST();

  const { data } = useQuery({
    queryKey: ['fees', 'family', month],
    queryFn: () => apiFetch<{ invoices: FeeInvoice[] }>(`/fees?month=${month}`),
    enabled: Boolean(selectedChildId),
  });

  const inv = (data?.invoices || []).find((i) => i.student_id === selectedChildId);

  return (
    <>
      <h2>{fmtMonth(month)} fees</h2>
      {!inv ? (
        <p className="mute">No fee invoice generated for this month yet.</p>
      ) : (
        <>
          <Card>
            <div className="row" style={{ marginBottom: 8 }}>
              <strong>{inv.student_name}</strong>
              <Chip status={inv.fee_status} />
            </div>
            <Line label="Batch fee" value={inr(inv.gross_paise)} />
            {inv.discount_paise > 0 && (
              <Line label="Discount" value={`− ${inr(inv.discount_paise)}`} />
            )}
            {inv.arrears_paise > 0 && <Line label="Old dues" value={inr(inv.arrears_paise)} />}
            <Line label="Paid" value={inr(inv.paid_paise)} />
            <Line label="Pending" value={inr(inv.pending_paise)} />
          </Card>

          <h2>Payments</h2>
          {inv.payments.length === 0 ? (
            <p className="mute">No payments yet this month.</p>
          ) : (
            inv.payments.map((p) => (
              <Card key={p.id} className="row">
                <div>
                  <strong>{inr(p.amount_paise)}</strong>
                  <br />
                  <small>
                    {fmtDate(p.paid_on)}, {p.mode}
                  </small>
                </div>
                <Chip status="Paid" />
              </Card>
            ))
          )}
        </>
      )}
    </>
  );
}
