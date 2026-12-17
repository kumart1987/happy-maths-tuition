import React, { useRef } from 'react';
import { fmtDate } from '../../lib/dates';

const CHIP_CLASS: Record<string, string> = {
  Paid: 'g',
  Completed: 'g',
  completed: 'g',
  Present: 'g',
  present: 'g',
  Approved: 'g',
  approved: 'g',
  Due: '',
  Pending: '',
  pending: '',
  Assigned: '',
  assigned: '',
  Draft: '',
  draft: '',
  Late: 'o',
  late: 'o',
  'Part paid': 'o',
  Submitted: 'b',
  submitted: 'b',
  Leave: 'b',
  leave: 'b',
  Overdue: 'r',
  Rejected: 'r',
  rejected: 'r',
  Absent: 'r',
  absent: 'r',
  Redo: 'r',
  redo: 'r',
};

function labelCase(s: string): string {
  if (!s) return s;
  if (s === 'part paid' || s === 'Part paid') return 'Part paid';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function Chip({ status }: { status: string }) {
  return <span className={`chip ${CHIP_CLASS[status] || ''}`}>{labelCase(status)}</span>;
}

export function Card({
  children,
  className = '',
  style,
}: {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div className={`card ${className}`} style={style}>
      {children}
    </div>
  );
}

export function Button({
  children,
  variant = 'primary',
  full = false,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'alt';
  full?: boolean;
}) {
  return (
    <button
      {...props}
      className={`btn ${variant === 'alt' ? 'alt' : ''} ${full ? 'full' : ''} ${className}`}
    >
      {children}
    </button>
  );
}

export function IconButton({
  kind,
  label,
  onClick,
}: {
  kind: 'edit' | 'del';
  label: string;
  onClick: () => void;
}) {
  const path =
    kind === 'edit'
      ? 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4'
      : 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5';
  return (
    <button
      type="button"
      className={`ic ${kind}`}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={path} />
      </svg>
    </button>
  );
}

export function DatePickerBox({
  value,
  onChange,
  max,
  min,
  ariaLabel = 'Choose date',
}: {
  value: string;
  onChange: (val: string) => void;
  max?: string;
  min?: string;
  ariaLabel?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <label
      className="date-box"
      onClick={() => {
        try {
          inputRef.current?.showPicker();
        } catch {
          // Fallback for browsers without showPicker
        }
      }}
    >
      📅 {value ? fmtDate(value) : 'Select date'}
      <input
        ref={inputRef}
        type="date"
        value={value}
        max={max}
        min={min}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function Line({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function EmptyState({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <Card>
      <p className="mute">{message}</p>
      {actionLabel && onAction && (
        <Button full onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </Card>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Yes, delete',
  singleOk = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  singleOk?: boolean;
  onCancel: () => void;
  onConfirm?: () => void;
}) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        className="modal-card"
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ marginTop: 0 }}>{title}</h2>
        <p className="mute" style={{ margin: '10px 0 16px' }}>
          {message}
        </p>
        {singleOk ? (
          <Button full onClick={onCancel}>
            OK
          </Button>
        ) : (
          <div className="row">
            <Button variant="alt" onClick={onCancel}>
              Cancel
            </Button>
            <Button onClick={onConfirm}>{confirmLabel}</Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function OwlMascot() {
  return (
    <svg className="owl" viewBox="0 0 120 120" role="img" aria-label="Owl mascot">
      <path
        d="M20 40L22 8l26 18h24L98 8l2 32q12 16 9 40-6 34-49 34T11 80Q8 56 20 40z"
        fill="#7D9EFF"
      />
      <ellipse cx="60" cy="88" rx="30" ry="23" fill="#fff" />
      <g className="eye">
        <circle cx="40" cy="54" r="19" fill="#fff" />
        <circle cx="80" cy="54" r="19" fill="#fff" />
        <circle cx="42" cy="56" r="12" fill="#17204A" />
        <circle cx="78" cy="56" r="12" fill="#17204A" />
        <g fill="#fff">
          <circle cx="47" cy="51" r="5" />
          <circle cx="83" cy="51" r="5" />
          <circle cx="38" cy="61" r="2" />
          <circle cx="74" cy="61" r="2" />
        </g>
      </g>
      <path d="M53 69h14l-7 10z" fill="#FFB751" />
      <g fill="#FF847D" opacity=".8">
        <ellipse cx="24" cy="74" rx="7" ry="4" />
        <ellipse cx="96" cy="74" rx="7" ry="4" />
      </g>
    </svg>
  );
}

export function SkySymbols() {
  const syms = ['+', '×', 'π', '=', '÷', '√'];
  return (
    <div className="sky-symbols" aria-hidden="true">
      {syms.map((c, i) => (
        <span
          key={i}
          style={{
            left: `${i * 17 + 5}%`,
            animationDelay: `-${i * 2.7}s`,
          }}
        >
          {c}
        </span>
      ))}
    </div>
  );
}

export function Tiles({
  items,
}: {
  items: Array<{ count: React.ReactNode; label: string; onClick: () => void }>;
}) {
  return (
    <div className="tiles">
      {items.map((t, idx) => (
        <button key={idx} type="button" onClick={t.onClick}>
          <b>{t.count}</b>
          {t.label}
        </button>
      ))}
    </div>
  );
}
