import React, { useState } from 'react';
import { Button, Card, DatePickerBox } from './Components';

export interface FormFieldDef {
  key: string;
  label: string;
  type?: 'text' | 'tel' | 'email' | 'number' | 'date' | 'area' | 'select';
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
}

export function DynamicForm({
  title,
  fields,
  initialValues,
  saving = false,
  onCancel,
  onSubmit,
}: {
  title: string;
  fields: FormFieldDef[];
  initialValues: Record<string, string>;
  saving?: boolean;
  onCancel: () => void;
  onSubmit: (values: Record<string, string>) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(initialValues);

  const setVal = (key: string, val: string) =>
    setValues((prev) => ({ ...prev, [key]: val }));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(values);
  };

  return (
    <>
      <h2>{title}</h2>
      <Card>
        <form className="two" onSubmit={handleSubmit}>
          {fields.map((f) => (
            <label key={f.key} className="field-label">
              {f.label}
              {f.type === 'select' ? (
                <select
                  value={values[f.key] ?? ''}
                  aria-label={f.label}
                  onChange={(e) => setVal(f.key, e.target.value)}
                >
                  {(f.options || []).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : f.type === 'area' ? (
                <textarea
                  rows={2}
                  value={values[f.key] ?? ''}
                  aria-label={f.label}
                  onChange={(e) => setVal(f.key, e.target.value)}
                />
              ) : f.type === 'date' ? (
                <DatePickerBox
                  value={values[f.key] ?? ''}
                  ariaLabel={f.label}
                  onChange={(v) => setVal(f.key, v)}
                />
              ) : (
                <input
                  type={f.type || 'text'}
                  value={values[f.key] ?? ''}
                  aria-label={f.label}
                  placeholder={f.placeholder}
                  onChange={(e) => setVal(f.key, e.target.value)}
                />
              )}
            </label>
          ))}
          <Button type="button" variant="alt" full onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" full disabled={saving}>
            {saving ? 'Saving...' : 'Save'}
          </Button>
        </form>
      </Card>
    </>
  );
}
