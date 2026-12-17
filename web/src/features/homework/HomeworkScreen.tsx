import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Chip, DatePickerBox } from '../../components/ui/Components';
import { useFeedback } from '../../components/ui/ToastContext';
import { API_URL, apiFetch, fileDownloadUrl, getToken } from '../../lib/api';
import { fmtDate, todayIST } from '../../lib/dates';
import { compressHomeworkFile } from '../../lib/imageCompress';
import type { Batch, FamilyHomeworkItem, HomeworkItem } from '../../types';
import { useAuth } from '../auth/AuthContext';

export function TutorHomeworkScreen() {
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueDate, setDueDate] = useState(todayIST());
  const [batchId, setBatchId] = useState('');
  const [remarksMap, setRemarksMap] = useState<Record<string, string>>({});

  const { toast, party } = useFeedback();
  const qc = useQueryClient();

  const { data: batchesData } = useQuery({
    queryKey: ['batches'],
    queryFn: () => apiFetch<{ batches: Batch[] }>('/batches'),
  });
  const { data: hwData } = useQuery({
    queryKey: ['homework'],
    queryFn: () => apiFetch<{ homework: HomeworkItem[] }>('/homework'),
  });

  const batches = batchesData?.batches || [];
  useEffect(() => {
    if (batches.length > 0 && !batchId) {
      setBatchId(batches[0].id);
    }
  }, [batches, batchId]);

  const assignMut = useMutation({
    mutationFn: () =>
      apiFetch('/homework', {
        method: 'POST',
        body: JSON.stringify({
          batchId,
          title: title.trim(),
          instructions: instructions.trim(),
          dueDate,
        }),
      }),
    onSuccess: () => {
      party();
      toast('Homework assigned');
      setTitle('');
      setInstructions('');
      qc.invalidateQueries({ queryKey: ['homework'] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to assign homework'),
  });

  const reviewMut = useMutation({
    mutationFn: ({
      submissionId,
      status,
      remarks,
    }: {
      submissionId: string;
      status: 'completed' | 'redo';
      remarks: string;
    }) =>
      apiFetch(`/homework/submission/${submissionId}/review`, {
        method: 'POST',
        body: JSON.stringify({ status, remarks }),
      }),
    onSuccess: (_, vars) => {
      if (vars.status === 'completed') party();
      toast(vars.status === 'redo' ? 'Returned for redo' : 'Marked completed');
      qc.invalidateQueries({ queryKey: ['homework'] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Review failed'),
  });

  return (
    <>
      <h2>Homework</h2>
      {(hwData?.homework || []).length === 0 ? (
        <p className="mute">No homework assigned yet.</p>
      ) : (
        (hwData?.homework || []).map((hw) => (
          <Card key={hw.id}>
            <strong>{hw.title}</strong>
            <br />
            <small>
              {hw.batch_name || 'Batch'} · Due {fmtDate(hw.due_date)}
            </small>
            {hw.instructions && <p style={{ marginTop: 6 }}>{hw.instructions}</p>}

            <div style={{ marginTop: 10 }}>
              {(hw.submissions || []).map((sub) => (
                <div
                  key={sub.submission_id}
                  style={{
                    borderTop: '1px solid var(--line)',
                    paddingTop: 8,
                    marginTop: 8,
                  }}
                >
                  <div className="row">
                    <span>{sub.student_name}</span>
                    <Chip status={sub.status} />
                  </div>
                  {sub.files.length > 0 && (
                    <div style={{ marginTop: 6, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {sub.files.map((f) => (
                        <a
                          key={f.id}
                          href={fileDownloadUrl(f.id)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="chip b"
                          style={{ textDecoration: 'none' }}
                        >
                          📎 {f.original_name}
                        </a>
                      ))}
                    </div>
                  )}
                  {(sub.status === 'submitted' || sub.status === 'late') && (
                    <div style={{ marginTop: 6 }}>
                      <input
                        placeholder="Remarks (optional)"
                        aria-label={`Remarks for ${sub.student_name}`}
                        value={remarksMap[sub.submission_id] ?? ''}
                        onChange={(e) =>
                          setRemarksMap((p) => ({ ...p, [sub.submission_id]: e.target.value }))
                        }
                      />
                      <div className="row" style={{ marginTop: 8 }}>
                        <Button
                          onClick={() =>
                            reviewMut.mutate({
                              submissionId: sub.submission_id,
                              status: 'completed',
                              remarks: remarksMap[sub.submission_id] ?? '',
                            })
                          }
                        >
                          Complete
                        </Button>
                        <Button
                          variant="alt"
                          onClick={() =>
                            reviewMut.mutate({
                              submissionId: sub.submission_id,
                              status: 'redo',
                              remarks: remarksMap[sub.submission_id] ?? '',
                            })
                          }
                        >
                          Redo
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        ))
      )}

      <h2>Assign new</h2>
      <Card>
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
        <input
          aria-label="Homework title"
          placeholder="Homework title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          rows={2}
          aria-label="Instructions"
          placeholder="Instructions (optional)"
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
        />
        <label className="field-label">
          Due date
          <DatePickerBox value={dueDate} onChange={setDueDate} />
        </label>
        <Button
          full
          disabled={assignMut.isPending}
          onClick={() => {
            if (!batchId) return toast('Add a batch first');
            if (!title.trim()) return toast('Enter a homework title');
            assignMut.mutate();
          }}
        >
          {assignMut.isPending ? 'Assigning...' : 'Assign'}
        </Button>
      </Card>
    </>
  );
}

export function FamilyHomeworkScreen() {
  const { selectedChildId } = useAuth();
  const { toast, party } = useFeedback();
  const qc = useQueryClient();
  const [filesMap, setFilesMap] = useState<Record<string, FileList | null>>({});
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['homework', 'family', selectedChildId],
    queryFn: () =>
      apiFetch<{ items: FamilyHomeworkItem[] }>(
        `/homework${selectedChildId ? `?studentId=${selectedChildId}` : ''}`
      ),
    enabled: Boolean(selectedChildId),
  });

  const handleUpload = async (submissionId: string) => {
    const fileList = filesMap[submissionId];
    if (!fileList || fileList.length === 0) {
      toast('Choose a photo or PDF first');
      return;
    }
    if (fileList.length > 10) {
      toast('Maximum 10 files allowed');
      return;
    }

    setUploadingId(submissionId);
    try {
      const formData = new FormData();
      for (const rawFile of Array.from(fileList)) {
        if (rawFile.size > 10 * 1024 * 1024) {
          throw new Error(`${rawFile.name} exceeds 10 MB limit`);
        }
        const compressed = await compressHomeworkFile(rawFile);
        formData.append('files', compressed);
      }

      const token = getToken();
      const res = await fetch(`${API_URL}/homework/${submissionId}/submit`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Upload failed');

      party();
      toast('Homework uploaded');
      setFilesMap((p) => ({ ...p, [submissionId]: null }));
      qc.invalidateQueries({ queryKey: ['homework'] });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingId(null);
    }
  };

  const items = data?.items || [];

  return (
    <>
      <h2>Homework</h2>
      {items.length === 0 ? (
        <p className="mute">No homework assigned yet.</p>
      ) : (
        items.map((h) => (
          <Card key={h.submission_id}>
            <div className="row">
              <strong>{h.title}</strong>
              <Chip status={h.status === 'assigned' ? 'Pending' : h.status} />
            </div>
            <small>Due {fmtDate(h.due_date)}</small>
            {h.instructions && <p style={{ marginTop: 6 }}>{h.instructions}</p>}
            {h.remarks && (
              <p className="mute" style={{ marginTop: 4 }}>
                Tutor remarks: {h.remarks}
              </p>
            )}
            {h.files.length > 0 && (
              <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {h.files.map((f) => (
                  <a
                    key={f.id}
                    href={fileDownloadUrl(f.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="chip b"
                    style={{ textDecoration: 'none' }}
                  >
                    📎 {f.original_name}
                  </a>
                ))}
              </div>
            )}
            {(h.status === 'assigned' || h.status === 'redo') && (
              <>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  multiple
                  aria-label="Choose photo or PDF"
                  onChange={(e) =>
                    setFilesMap((p) => ({ ...p, [h.submission_id]: e.target.files }))
                  }
                />
                <Button
                  full
                  disabled={uploadingId === h.submission_id}
                  onClick={() => handleUpload(h.submission_id)}
                >
                  {uploadingId === h.submission_id ? 'Uploading...' : 'Upload homework'}
                </Button>
              </>
            )}
          </Card>
        ))
      )}
    </>
  );
}
