import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from './context/AuthContext';
import { Layout } from './components/Layout';
import { RequireAnyAdmin, RequireAuth, RequireRole } from './components/guards';
import { ForgotPasswordPage, LoginPage, ResetPasswordPage, SignupPage } from './pages/AuthPages';
import { OnboardingPage } from './pages/OnboardingPage';
import { HomePage } from './pages/HomePage';
import { OfficialsPage } from './pages/OfficialsPage';
import { SettingsPage } from './pages/SettingsPage';
import { PrivacyPage, RulesPage } from './pages/InfoPages';
import { DashboardPage } from './pages/admin/DashboardPage';
import { VerificationsPage } from './pages/admin/VerificationsPage';
import { OfficialsManagePage } from './pages/admin/OfficialsManagePage';
import { UsersPage } from './pages/admin/UsersPage';
import { ProgramsPage } from './pages/admin/ProgramsPage';
import { BarangaySettingsPage } from './pages/admin/BarangaySettingsPage';
import { PostPage } from './pages/PostPage';
import { ChatsPage } from './pages/ChatsPage';
import { ChatRoomPage } from './pages/ChatRoomPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { SearchPage } from './pages/SearchPage';
import { CheckinPage } from './pages/CheckinPage';
import { AlertsPage } from './pages/admin/AlertsPage';
import { CalamityBoardPage } from './pages/admin/CalamityBoardPage';
import { ReportsPage } from './pages/admin/ReportsPage';
import { AuditPage } from './pages/admin/AuditPage';
import { PostEditorPage } from './pages/admin/PostEditorPage';
import { PostsManagePage } from './pages/admin/PostsManagePage';
import { useAuth } from './context/AuthContext';
import { Spinner } from './components/ui';

/** Logged-out visitors see the landing page; signed-in users without a profile finish it first. */
function Home() {
  const { session, me, loading } = useAuth();
  if (loading || (session && !me)) return <Spinner />;
  if (session && me && !me.profile) return <Navigate to="/onboarding" replace />;
  return <HomePage />;
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="officials" element={<OfficialsPage />} />
            <Route path="posts/:id" element={<PostPage />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="chats" element={<RequireAuth><ChatsPage /></RequireAuth>} />
            <Route path="chats/:id" element={<RequireAuth><ChatRoomPage /></RequireAuth>} />
            <Route path="notifications" element={<RequireAuth><NotificationsPage /></RequireAuth>} />
            <Route path="checkin" element={<RequireAuth><CheckinPage /></RequireAuth>} />
            <Route path="calamity/:id" element={<RequireAuth><CalamityBoardPage /></RequireAuth>} />
            <Route path="privacy" element={<PrivacyPage />} />
            <Route path="rules" element={<RulesPage />} />
            <Route path="login" element={<LoginPage />} />
            <Route path="signup" element={<SignupPage />} />
            <Route path="forgot-password" element={<ForgotPasswordPage />} />
            <Route path="reset-password" element={<ResetPasswordPage />} />
            <Route path="onboarding" element={<RequireAuth allowOnboarding><OnboardingPage /></RequireAuth>} />
            <Route path="settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
            <Route path="admin" element={<RequireAuth><RequireAnyAdmin><DashboardPage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/verifications" element={<RequireAuth><RequireRole roles={['barangay_admin']}><VerificationsPage /></RequireRole></RequireAuth>} />
            <Route path="admin/users" element={<RequireAuth><RequireRole roles={['barangay_admin']}><UsersPage /></RequireRole></RequireAuth>} />
            <Route path="admin/programs" element={<RequireAuth><RequireRole roles={['barangay_admin']}><ProgramsPage /></RequireRole></RequireAuth>} />
            <Route path="admin/officials" element={<RequireAuth><RequireAnyAdmin><OfficialsManagePage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/posts" element={<RequireAuth><RequireAnyAdmin><PostsManagePage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/posts/new" element={<RequireAuth><RequireAnyAdmin><PostEditorPage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/posts/:id/edit" element={<RequireAuth><RequireAnyAdmin><PostEditorPage key="edit" /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/alerts" element={<RequireAuth><RequireRole roles={['barangay_admin']}><AlertsPage /></RequireRole></RequireAuth>} />
            <Route path="admin/reports" element={<RequireAuth><ReportsPage /></RequireAuth>} />
            <Route path="admin/audit" element={<RequireAuth><RequireRole roles={['super_admin']}><AuditPage /></RequireRole></RequireAuth>} />
            <Route path="admin/settings" element={<RequireAuth><RequireRole roles={['super_admin']}><BarangaySettingsPage /></RequireRole></RequireAuth>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
