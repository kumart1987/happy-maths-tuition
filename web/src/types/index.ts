export type UserRole = 'admin' | 'tutor' | 'family';

export interface AuthUser {
  id: string;
  role: UserRole;
  fullName: string;
  mobile: string;
  tutorId?: string | null;
  familyId?: string | null;
  mustChangePassword?: boolean;
}

export interface Tutor {
  id: string;
  profile_id?: string | null;
  name: string;
  mobile: string;
  email?: string | null;
  dob?: string | null;
  address?: string | null;
  qualification?: string | null;
  experience?: string | null;
  subjects?: string | null;
  joining_date?: string | null;
  emergency_name?: string | null;
  emergency_mobile?: string | null;
  payment_details?: string | null;
  pay_type: 'Monthly' | 'Hourly';
  rate_paise: number;
  hours_this_month: number;
  batch_count?: number;
  deleted_at?: string | null;
}

export interface Batch {
  id: string;
  name: string;
  days: string;
  time_label: string;
  tutor_id: string | null;
  tutor_name?: string | null;
  fee_type: 'Monthly' | 'Hourly';
  fee_amount_paise: number;
  students?: Array<{ id: string; name: string; class_level: string }>;
  deleted_at?: string | null;
}

export interface Student {
  id: string;
  family_id: string;
  batch_id: string | null;
  batch_name?: string | null;
  name: string;
  class_level: string;
  dob?: string | null;
  school?: string | null;
  student_mobile?: string | null;
  parent_name: string;
  parent_mobile: string;
  address?: string | null;
  emergency_name?: string | null;
  emergency_mobile?: string | null;
  health_notes?: string | null;
  joining_date?: string | null;
  discount_type?: '₹' | '%';
  discount_value?: number;
  discount_reason?: string | null;
  hours_this_month?: number;
  pending_paise?: number;
  fee_status?: 'Paid' | 'Overdue' | 'Part paid' | 'Due';
  opted_out?: boolean;
  deleted_at?: string | null;
}

export interface AttendanceRow {
  student_id: string;
  name: string;
  class_level: string;
  parent_name: string;
  parent_mobile: string;
  marked_status: 'present' | 'absent' | 'late' | 'leave' | null;
  effective_status: 'present' | 'absent' | 'late' | 'leave' | null;
  hours: number;
  has_approved_leave: boolean;
  has_pending_leave: boolean;
}

export interface LeaveRequest {
  id: string;
  student_id: string;
  student_name: string;
  class_level?: string;
  batch_name?: string;
  from_date: string;
  to_date: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export interface Payment {
  id: string;
  invoice_id: string;
  amount_paise: number;
  paid_on: string;
  mode: 'UPI' | 'Cash' | 'Bank transfer';
  note?: string | null;
}

export interface FeeInvoice {
  id: string;
  student_id: string;
  student_name: string;
  class_level: string;
  batch_name?: string | null;
  fee_type?: 'Monthly' | 'Hourly';
  parent_name: string;
  parent_mobile: string;
  month: string;
  gross_paise: number;
  discount_paise: number;
  discount_type?: '₹' | '%';
  discount_value?: number;
  discount_reason?: string | null;
  arrears_paise: number;
  net_paise: number;
  paid_paise: number;
  pending_paise: number;
  fee_status: 'Paid' | 'Overdue' | 'Part paid' | 'Due';
  hours: number;
  hours_override?: number | null;
  payments: Payment[];
}

export interface SalaryRun {
  id: string;
  tutor_id: string;
  tutor_name: string;
  tutor_mobile: string;
  payment_details?: string | null;
  month: string;
  pay_type: 'Monthly' | 'Hourly';
  hours: number;
  rate_paise: number;
  base_paise: number;
  bonus_paise: number;
  deduction_paise: number;
  net_paise: number;
  status: 'draft' | 'approved' | 'paid';
  paid_on?: string | null;
  mode?: 'UPI' | 'Cash' | 'Bank transfer' | null;
  note?: string | null;
}

export interface MarkEntry {
  id: string;
  test_id: string;
  student_id: string;
  student_name: string;
  batch_name?: string | null;
  test_name: string;
  test_date: string;
  max_marks: number;
  marks: number | null;
  absent: boolean;
}

export interface SubmissionFile {
  id: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
}

export interface HomeworkSubmission {
  submission_id: string;
  student_id: string;
  student_name: string;
  status: 'assigned' | 'submitted' | 'late' | 'redo' | 'completed';
  remarks?: string | null;
  submitted_at?: string | null;
  files: SubmissionFile[];
}

export interface HomeworkItem {
  id: string;
  batch_id: string | null;
  batch_name?: string | null;
  title: string;
  instructions: string;
  due_date: string;
  submissions: HomeworkSubmission[];
}

export interface FamilyHomeworkItem {
  submission_id: string;
  homework_id: string;
  title: string;
  instructions: string;
  due_date: string;
  batch_name?: string | null;
  student_id: string;
  student_name: string;
  status: 'assigned' | 'submitted' | 'late' | 'redo' | 'completed';
  remarks?: string | null;
  files: SubmissionFile[];
}

export interface MessageTemplate {
  id: string;
  key: string;
  name: string;
  body: string;
  active: boolean;
}

export interface MessageLogEntry {
  id: string;
  audience: string;
  recipient_name?: string | null;
  recipient_mobile?: string | null;
  body: string;
  status: string;
  sent_at: string;
}
