import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card } from '../../components/ui/Components';
import { useFeedback } from '../../components/ui/ToastContext';
import { apiFetch } from '../../lib/api';
import { isValidPhone10 } from '../../lib/imageCompress';
import type { UserRole } from '../../types';
import { useAuth } from './AuthContext';

// Set VITE_ENABLE_MULTI_ROLE_LOGIN=true (or change to true) to re-enable Tutor and Student/Parent login choices
const SHOW_ROLE_PICKER = import.meta.env.VITE_ENABLE_MULTI_ROLE_LOGIN === 'true';

const ROLE_LABELS: Record<UserRole, { title: string; icon: string }> = {
  admin: { title: 'Admin', icon: '⚙️' },
  tutor: { title: 'Tutor', icon: '📐' },
  family: { title: 'Student or Parent', icon: '🎒' },
};

export function LoginScreen() {
  const [picked, setPicked] = useState<UserRole | null>(SHOW_ROLE_PICKER ? null : 'admin');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const { login } = useAuth();
  const { toast } = useFeedback();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked) return;
    if (!isValidPhone10(mobile)) {
      toast('Mobile number must be 10 digits');
      return;
    }
    if (!password) {
      toast('Enter your password');
      return;
    }
    setBusy(true);
    try {
      const user = await login(picked, mobile.trim(), password);
      navigate(`/${user.role}/home`, { replace: true });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="enter">
      <div className="hero">
        <img className="biglogo" src="/logo.jpg" alt="Happy Maths Tuition logo" />
        <h1>Happy Maths Tuition</h1>
        <p className="mute">{picked ? 'Welcome back' : 'Who is logging in?'}</p>
      </div>

      {!picked ? (
        <div style={{ marginTop: 14 }}>
          {(['admin', 'tutor', 'family'] as UserRole[]).map((r) => (
            <button
              key={r}
              type="button"
              className="card role-btn"
              onClick={() => {
                setPicked(r);
                setMobile('');
                setPassword('');
              }}
            >
              <span>{ROLE_LABELS[r].icon}</span>
              {ROLE_LABELS[r].title}
            </button>
          ))}
        </div>
      ) : (
        <Card>
          <h2 style={{ marginTop: 0, textAlign: 'center' }}>{ROLE_LABELS[picked].title}</h2>
          <form onSubmit={handleSubmit}>
            <input
              type="tel"
              inputMode="numeric"
              maxLength={10}
              aria-label="Mobile number"
              placeholder="10-digit mobile number"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              style={{ textAlign: 'center' }}
            />
            <input
              type="password"
              aria-label="Password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ textAlign: 'center' }}
            />
            <Button type="submit" full disabled={busy}>
              {busy ? 'Logging in...' : 'Log in'}
            </Button>
            {SHOW_ROLE_PICKER && (
              <Button
                type="button"
                variant="alt"
                full
                onClick={() => setPicked(null)}
                disabled={busy}
              >
                Back
              </Button>
            )}
          </form>
        </Card>
      )}
    </div>
  );
}

export function FirstLoginPasswordModal({
  open,
  onDone,
}: {
  open: boolean;
  onDone: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const { toast, party } = useFeedback();

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      toast('New password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast('Passwords do not match');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      party();
      toast('Password updated');
      onDone();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to update password');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Change temporary password">
        <h2 style={{ marginTop: 0 }}>Set your new password</h2>
        <p className="mute" style={{ marginBottom: 10 }}>
          Please change your temporary password before continuing.
        </p>
        <form onSubmit={handleSave}>
          <input
            type="password"
            placeholder="Current (temporary) password"
            aria-label="Current password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
          <input
            type="password"
            placeholder="New password (min 6 chars)"
            aria-label="New password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <input
            type="password"
            placeholder="Confirm new password"
            aria-label="Confirm new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
          <Button type="submit" full disabled={saving}>
            {saving ? 'Updating...' : 'Save password'}
          </Button>
        </form>
      </div>
    </div>
  );
}
