import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '../theme/ThemeProvider';
import { FeedbackProvider } from '../components/ui/ToastContext';
import { AuthProvider, useAuth } from '../features/auth/AuthContext';
import { LoginScreen } from '../features/auth/LoginScreen';
import { AdminHome, FamilyHome, TutorHome } from '../features/home/HomeScreens';
import { PeopleScreen } from '../features/people/PeopleScreen';
import { AttendanceScreen } from '../features/attendance/AttendanceScreen';
import { FamilyFeesScreen, MoneyScreen, TutorSalaryScreen } from '../features/fees/MoneyScreen';
import { FamilyProgressScreen, TutorMarksScreen } from '../features/marks/MarksScreen';
import { FamilyHomeworkScreen, TutorHomeworkScreen } from '../features/homework/HomeworkScreen';
import { MessagesScreen } from '../features/messages/MessagesScreen';
import type { UserRole } from '../types';
import { AppLayout } from './Layout';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15000,
      retry: 1,
    },
  },
});

function RoleGuard({
  allow,
  children,
}: {
  allow: UserRole;
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  if (loading) return <p className="mute">Loading...</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== allow) return <Navigate to={`/${user.role}/home`} replace />;
  return <>{children}</>;
}

function RootRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <p className="mute">Loading...</p>;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={`/${user.role}/home`} replace />;
}

function LoginGuard() {
  const { user, loading } = useAuth();
  if (loading) return <p className="mute">Loading...</p>;
  if (user) return <Navigate to={`/${user.role}/home`} replace />;
  return <LoginScreen />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <FeedbackProvider>
          <AuthProvider>
            <BrowserRouter>
              <AppLayout>
                <Routes>
                  <Route path="/login" element={<LoginGuard />} />

                  {/* Admin routes */}
                  <Route path="/admin/home" element={<RoleGuard allow="admin"><AdminHome /></RoleGuard>} />
                  <Route path="/admin/attendance" element={<RoleGuard allow="admin"><AttendanceScreen /></RoleGuard>} />
                  <Route path="/admin/people" element={<RoleGuard allow="admin"><PeopleScreen /></RoleGuard>} />
                  <Route path="/admin/money" element={<RoleGuard allow="admin"><MoneyScreen /></RoleGuard>} />
                  <Route path="/admin/messages" element={<RoleGuard allow="admin"><MessagesScreen /></RoleGuard>} />
                  <Route path="/admin/homework" element={<RoleGuard allow="admin"><TutorHomeworkScreen /></RoleGuard>} />

                  {/* Tutor routes */}
                  <Route path="/tutor/home" element={<RoleGuard allow="tutor"><TutorHome /></RoleGuard>} />
                  <Route path="/tutor/attendance" element={<RoleGuard allow="tutor"><AttendanceScreen /></RoleGuard>} />
                  <Route path="/tutor/homework" element={<RoleGuard allow="tutor"><TutorHomeworkScreen /></RoleGuard>} />
                  <Route path="/tutor/marks" element={<RoleGuard allow="tutor"><TutorMarksScreen /></RoleGuard>} />
                  <Route path="/tutor/salary" element={<RoleGuard allow="tutor"><TutorSalaryScreen /></RoleGuard>} />
                  <Route path="/tutor/messages" element={<RoleGuard allow="tutor"><MessagesScreen /></RoleGuard>} />

                  {/* Family routes */}
                  <Route path="/family/home" element={<RoleGuard allow="family"><FamilyHome /></RoleGuard>} />
                  <Route path="/family/homework" element={<RoleGuard allow="family"><FamilyHomeworkScreen /></RoleGuard>} />
                  <Route path="/family/progress" element={<RoleGuard allow="family"><FamilyProgressScreen /></RoleGuard>} />
                  <Route path="/family/fees" element={<RoleGuard allow="family"><FamilyFeesScreen /></RoleGuard>} />

                  <Route path="*" element={<RootRedirect />} />
                </Routes>
              </AppLayout>
            </BrowserRouter>
          </AuthProvider>
        </FeedbackProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
