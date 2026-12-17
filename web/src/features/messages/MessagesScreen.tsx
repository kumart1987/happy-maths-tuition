import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Chip, DatePickerBox } from '../../components/ui/Components';
import { useFeedback } from '../../components/ui/ToastContext';
import { apiFetch } from '../../lib/api';
import { fmtDate, todayIST } from '../../lib/dates';
import { fillTemplate, nextNonSunday } from '../../lib/holiday';
import { inr } from '../../lib/money';
import type { HomeworkItem, MessageTemplate, Student, Tutor } from '../../types';
import { useAuth } from '../auth/AuthContext';

type Audience =
  | 'All parents'
  | 'All students'
  | 'All tutors'
  | 'One parent'
  | 'One student'
  | 'One tutor';

function renderBoldWhatsapp(text: string): React.ReactNode[] {
  const parts = text.split(/(\*[^*\n]+\*)/g);
  return parts.map((p, idx) =>
    p.startsWith('*') && p.endsWith('*') ? (
      <strong key={idx}>{p.slice(1, -1)}</strong>
    ) : (
      <React.Fragment key={idx}>{p}</React.Fragment>
    )
  );
}

export function MessagesScreen() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const { toast, party } = useFeedback();
  const qc = useQueryClient();

  const [aud, setAud] = useState<Audience>('All parents');
  const [selectedRecipientId, setSelectedRecipientId] = useState('');
  const [selectedKey, setSelectedKey] = useState('holiday_notice');
  const [draftBody, setDraftBody] = useState<string | null>(null);
  const [hname, setHname] = useState('Summer');
  const [hf, setHf] = useState('2026-05-23');
  const [ht, setHt] = useState('2026-05-26');
  const [hr, setHr] = useState('2026-05-27');
  const [queueOpen, setQueueOpen] = useState(false);
  const [sentMap, setSentMap] = useState<Record<string, boolean>>({});

  const { data: tplData } = useQuery({
    queryKey: ['message-templates'],
    queryFn: () => apiFetch<{ templates: MessageTemplate[] }>('/messages/templates'),
  });
  const { data: studentsData } = useQuery({
    queryKey: ['students'],
    queryFn: () => apiFetch<{ students: Student[] }>('/students'),
  });
  const { data: tutorsData } = useQuery({
    queryKey: ['tutors'],
    queryFn: () => apiFetch<{ tutors: Tutor[] }>('/tutors'),
    enabled: user?.role === 'admin',
  });
  const { data: hwData } = useQuery({
    queryKey: ['homework'],
    queryFn: () => apiFetch<{ homework: HomeworkItem[] }>('/homework'),
  });

  // Handle deep-link from Attendance absentee / Fee reminder / Tutor leave
  useEffect(() => {
    const qTpl = searchParams.get('tpl');
    const qSid = searchParams.get('studentId');
    if (qTpl) setSelectedKey(qTpl);
    if (qSid) {
      setAud('One parent');
      setSelectedRecipientId(qSid);
    }
  }, [searchParams]);

  const templates = tplData?.templates || [];
  const students = (studentsData?.students || []).filter((s) => !s.opted_out);
  const tutors = tutorsData?.tutors || [];

  const allowedKeys = useMemo(() => {
    if (aud.includes('tutor')) return ['holiday_notice', 'general_notice'];
    if (aud.includes('student')) return ['holiday_notice', 'general_notice', 'new_homework'];
    if (user?.role === 'admin')
      return ['holiday_notice', 'general_notice', 'new_homework', 'absent', 'fee_reminder'];
    return ['holiday_notice', 'general_notice', 'new_homework', 'absent'];
  }, [aud, user?.role]);

  useEffect(() => {
    if (!allowedKeys.includes(selectedKey)) {
      setSelectedKey(allowedKeys[0]);
      setDraftBody(null);
    }
  }, [allowedKeys, selectedKey]);

  const activeTemplate = templates.find((t) => t.key === selectedKey) || templates[0];
  const rawBody = draftBody ?? activeTemplate?.body ?? '';

  const peopleList = useMemo(() => {
    if (aud.includes('tutor')) {
      return tutors.map((t) => ({
        id: t.id,
        name: t.name,
        mobile: t.mobile,
        studentName: '',
        amount: '',
      }));
    }
    return students.map((s) => ({
      id: s.id,
      name: aud.includes('parent') ? s.parent_name : s.name,
      mobile: aud.includes('parent') ? s.parent_mobile : s.student_mobile || s.parent_mobile,
      studentName: s.name,
      amount: s.pending_paise ? inr(s.pending_paise).replace('₹', '') : '0',
    }));
  }, [aud, students, tutors]);

  const targets = useMemo(() => {
    if (aud.startsWith('All')) return peopleList;
    const match = peopleList.find((p) => p.id === selectedRecipientId) || peopleList[0];
    return match ? [match] : [];
  }, [aud, peopleList, selectedRecipientId]);

  const renderFor = (person?: (typeof peopleList)[0]) => {
    const absDate = searchParams.get('date') || todayIST();
    return fillTemplate(rawBody, {
      title: hname,
      from: hf,
      to: ht,
      resume: hr,
      name: person?.name || '',
      student_name: person?.studentName || '',
      date: fmtDate(absDate),
      homework: hwData?.homework[0]?.title || '',
      amount: person?.amount || '0',
    });
  };

  const previewText = renderFor(targets[0]);

  const saveTemplateMut = useMutation({
    mutationFn: () =>
      apiFetch(`/messages/templates/${activeTemplate!.id}`, {
        method: 'PUT',
        body: JSON.stringify({ body: rawBody }),
      }),
    onSuccess: () => {
      party();
      toast('Template saved');
      setDraftBody(null);
      qc.invalidateQueries({ queryKey: ['message-templates'] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to save template'),
  });

  const logMut = useMutation({
    mutationFn: (person: (typeof peopleList)[0]) =>
      apiFetch<{ duplicateWarning: boolean }>('/messages/log', {
        method: 'POST',
        body: JSON.stringify({
          audience: aud,
          recipientType: aud.includes('tutor')
            ? 'tutor'
            : aud.includes('parent')
            ? 'parent'
            : 'student',
          recipientId: person.id,
          recipientName: person.name,
          recipientMobile: person.mobile,
          templateId: activeTemplate?.id || null,
          body: renderFor(person),
        }),
      }),
    onSuccess: (res, person) => {
      setSentMap((p) => ({ ...p, [person.id]: true }));
      if (res.duplicateWarning) {
        toast('Note: identical message was already sent today');
      }
      const phone = person.mobile.length === 10 ? `91${person.mobile}` : person.mobile;
      const url = `https://wa.me/${phone}?text=${encodeURIComponent(renderFor(person))}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to log message'),
  });

  const audienceOptions: Audience[] = (
    [
      'All parents',
      'All students',
      'All tutors',
      'One parent',
      'One student',
      'One tutor',
    ] as Audience[]
  ).filter((a) => user?.role === 'admin' || !a.includes('tutor'));

  return (
    <>
      <h2>Send WhatsApp message</h2>
      <Card>
        <small>Send to</small>
        <div style={{ marginBottom: 8 }}>
          {audienceOptions.map((a) => (
            <button
              key={a}
              type="button"
              className={`chip ${a === aud ? 'b' : ''}`}
              aria-pressed={a === aud}
              style={{ margin: '6px 6px 0 0', minHeight: 40 }}
              onClick={() => {
                setAud(a);
                setSelectedRecipientId('');
                setQueueOpen(false);
              }}
            >
              {a === aud ? '✓ ' : ''}
              {a}
            </button>
          ))}
        </div>

        {aud.startsWith('One') && (
          <select
            aria-label="Person"
            value={selectedRecipientId}
            onChange={(e) => {
              setSelectedRecipientId(e.target.value);
              setQueueOpen(false);
            }}
          >
            {peopleList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {aud.includes('parent') && p.studentName ? ` (${p.studentName})` : ''}
              </option>
            ))}
          </select>
        )}

        <select
          aria-label="Template"
          value={selectedKey}
          onChange={(e) => {
            setSelectedKey(e.target.value);
            setDraftBody(null);
            setQueueOpen(false);
          }}
        >
          {templates
            .filter((t) => allowedKeys.includes(t.key))
            .map((t) => (
              <option key={t.id} value={t.key}>
                {t.name}
              </option>
            ))}
        </select>

        {selectedKey === 'holiday_notice' && (
          <>
            <label className="field-label">
              Holiday name
              <input
                value={hname}
                onChange={(e) => {
                  setHname(e.target.value);
                  setQueueOpen(false);
                }}
              />
            </label>
            <div className="two">
              <label className="field-label">
                From
                <DatePickerBox
                  value={hf}
                  onChange={(v) => {
                    setHf(v);
                    const nextTo = ht < v ? v : ht;
                    setHt(nextTo);
                    setHr(nextNonSunday(nextTo));
                    setQueueOpen(false);
                  }}
                />
              </label>
              <label className="field-label">
                To
                <DatePickerBox
                  value={ht}
                  min={hf}
                  onChange={(v) => {
                    const nextTo = v < hf ? hf : v;
                    setHt(nextTo);
                    setHr(nextNonSunday(nextTo));
                    setQueueOpen(false);
                  }}
                />
              </label>
            </div>
            <label className="field-label">
              Classes resume on
              <DatePickerBox
                value={hr}
                onChange={(v) => {
                  setHr(v);
                  setQueueOpen(false);
                }}
              />
            </label>
          </>
        )}

        <textarea
          rows={7}
          aria-label="Message"
          value={rawBody}
          onChange={(e) => {
            setDraftBody(e.target.value);
            setQueueOpen(false);
          }}
        />

        <div className="card wa-preview">{renderBoldWhatsapp(previewText)}</div>

        <a
          className="btn alt full"
          target="_blank"
          rel="noopener noreferrer"
          href={`https://wa.me/?text=${encodeURIComponent(previewText)}`}
        >
          Open in WhatsApp (choose chat or group)
        </a>

        <Button
          full
          onClick={() => {
            setQueueOpen(true);
            setSentMap({});
          }}
        >
          Review and send ({targets.length})
        </Button>

        {user?.role === 'admin' && activeTemplate && (
          <Button
            variant="alt"
            full
            disabled={saveTemplateMut.isPending}
            onClick={() => saveTemplateMut.mutate()}
          >
            Save as template format
          </Button>
        )}
      </Card>

      {queueOpen &&
        targets.map((r) => (
          <Card key={r.id} className="row">
            <div>
              <strong>{r.name}</strong>
              <br />
              <small>{sentMap[r.id] ? 'Opened in WhatsApp' : r.mobile || 'Ready'}</small>
            </div>
            {sentMap[r.id] ? (
              <Chip status="Completed" />
            ) : (
              <Button onClick={() => logMut.mutate(r)}>Send</Button>
            )}
          </Card>
        ))}
    </>
  );
}
