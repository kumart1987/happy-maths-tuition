import React from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { SkySymbols } from '../components/ui/Components';
import { apiFetch } from '../lib/api';
import { useTheme } from '../theme/ThemeProvider';
import type { LeaveRequest, UserRole } from '../types';
import { useAuth } from '../features/auth/AuthContext';
import { FirstLoginPasswordModal } from '../features/auth/LoginScreen';

const NAV_TABS: Record<UserRole, Array<{ to: string; label: string; icon: string }>> = {
  admin: [
    { to: '/admin/home', label: 'Home', icon: '⌂' },
    { to: '/admin/attendance', label: 'Attendance', icon: '✓' },
    { to: '/admin/people', label: 'People', icon: '☺' },
    { to: '/admin/money', label: 'Money', icon: '₹' },
    { to: '/admin/messages', label: 'Messages', icon: '✉' },
  ],
  tutor: [
    { to: '/tutor/home', label: 'Home', icon: '⌂' },
    { to: '/tutor/attendance', label: 'Attendance', icon: '✓' },
    { to: '/tutor/homework', label: 'Homework', icon: '✎' },
    { to: '/tutor/messages', label: 'Messages', icon: '✉' },
  ],
  family: [
    { to: '/family/home', label: 'Home', icon: '⌂' },
    { to: '/family/homework', label: 'Homework', icon: '✎' },
    { to: '/family/progress', label: 'Progress', icon: '★' },
    { to: '/family/fees', label: 'Fees', icon: '₹' },
  ],
};

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, logout, refreshMe } = useAuth();
  const { mode, toggle } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const isLogin = !user || location.pathname === '/login';

  const { data: leaveData } = useQuery({
    queryKey: ['leave', user?.role],
    queryFn: () => apiFetch<{ requests: LeaveRequest[] }>('/leave'),
    enabled: Boolean(user && (user.role === 'admin' || user.role === 'tutor')),
    refetchInterval: 30000,
  });

  const pendingLeaveCount =
    leaveData?.requests.filter((r) => r.status === 'pending').length ?? 0;

  return (
    <div className={isLogin ? 'login-shell' : ''}>
      <header className="hmt-header">
        {!isLogin && <img src="/logo.jpg" alt="HMT logo" />}
        {!isLogin && <h1>Happy Maths Tuition</h1>}
        <button type="button" onClick={toggle}>
          {mode === 'light' ? '☾ Dark' : '☀ Light'}
        </button>
        {!isLogin && (
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/login', { replace: true });
            }}
          >
            Log out
          </button>
        )}
      </header>

      <SkySymbols />

      <main className="hmt-main enter" key={location.pathname}>
        {children}
      </main>

      {!isLogin && user && (
        <nav className="hmt-nav" aria-label="Primary navigation">
          {NAV_TABS[user.role].map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) => (isActive ? 'sel' : '')}
            >
              <i aria-hidden="true">{tab.icon}</i>
              <span>
                {tab.label}
                {tab.label === 'Home' && pendingLeaveCount > 0
                  ? ` (${pendingLeaveCount})`
                  : ''}
              </span>
            </NavLink>
          ))}
        </nav>
      )}

      <FirstLoginPasswordModal
        open={Boolean(user?.mustChangePassword)}
        onDone={() => {
          refreshMe();
        }}
      />
    </div>
  );
}
