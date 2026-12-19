import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from './context/AuthContext';
import { LanguageProvider } from './lib/i18n';
import { Layout } from './components/Layout';
import { RequireAnyAdmin, RequireAuth, RequireRole } from './components/guards';
import { ForgotPasswordPage, LoginPage, ResetPasswordPage, SignupPage } from './pages/AuthPages';
import { OnboardingPage } from './pages/OnboardingPage';
import { HomePage } from './pages/HomePage';
import { OfficialsPage } from './pages/OfficialsPage';
import { PostPage } from './pages/PostPage';
import { useAuth } from './context/AuthContext';
import { freshImport } from './lib/freshImport';
import { Spinner } from './components/ui';

// Loaded when first opened, so the first visit on a slow connection stays light.
const SettingsPage = lazy(() => freshImport(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))));
const PrivacyPage = lazy(() => freshImport(() => import('./pages/InfoPages').then((m) => ({ default: m.PrivacyPage }))));
const RulesPage = lazy(() => freshImport(() => import('./pages/InfoPages').then((m) => ({ default: m.RulesPage }))));
const DashboardPage = lazy(() => freshImport(() => import('./pages/admin/DashboardPage').then((m) => ({ default: m.DashboardPage }))));
const VerificationsPage = lazy(() => freshImport(() => import('./pages/admin/VerificationsPage').then((m) => ({ default: m.VerificationsPage }))));
const OfficialsManagePage = lazy(() => freshImport(() => import('./pages/admin/OfficialsManagePage').then((m) => ({ default: m.OfficialsManagePage }))));
const UsersPage = lazy(() => freshImport(() => import('./pages/admin/UsersPage').then((m) => ({ default: m.UsersPage }))));
const ProgramsPage = lazy(() => freshImport(() => import('./pages/admin/ProgramsPage').then((m) => ({ default: m.ProgramsPage }))));
const BarangaySettingsPage = lazy(() => freshImport(() => import('./pages/admin/BarangaySettingsPage').then((m) => ({ default: m.BarangaySettingsPage }))));
const ChatsPage = lazy(() => freshImport(() => import('./pages/ChatsPage').then((m) => ({ default: m.ChatsPage }))));
const ChatRoomPage = lazy(() => freshImport(() => import('./pages/ChatRoomPage').then((m) => ({ default: m.ChatRoomPage }))));
const NotificationsPage = lazy(() => freshImport(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage }))));
const SearchPage = lazy(() => freshImport(() => import('./pages/SearchPage').then((m) => ({ default: m.SearchPage }))));
const CheckinPage = lazy(() => freshImport(() => import('./pages/CheckinPage').then((m) => ({ default: m.CheckinPage }))));
const AlertsPage = lazy(() => freshImport(() => import('./pages/admin/AlertsPage').then((m) => ({ default: m.AlertsPage }))));
const CalamityBoardPage = lazy(() => freshImport(() => import('./pages/admin/CalamityBoardPage').then((m) => ({ default: m.CalamityBoardPage }))));
const ReportsPage = lazy(() => freshImport(() => import('./pages/admin/ReportsPage').then((m) => ({ default: m.ReportsPage }))));
const AuditPage = lazy(() => freshImport(() => import('./pages/admin/AuditPage').then((m) => ({ default: m.AuditPage }))));
const PostEditorPage = lazy(() => freshImport(() => import('./pages/admin/PostEditorPage').then((m) => ({ default: m.PostEditorPage }))));
const PostsManagePage = lazy(() => freshImport(() => import('./pages/admin/PostsManagePage').then((m) => ({ default: m.PostsManagePage }))));
const ServicesPage = lazy(() => freshImport(() => import('./pages/services/ServicesPage').then((m) => ({ default: m.ServicesPage }))));
const MyRequestsPage = lazy(() => freshImport(() => import('./pages/services/RequestPages').then((m) => ({ default: m.MyRequestsPage }))));
const RequestDetailPage = lazy(() => freshImport(() => import('./pages/services/RequestPages').then((m) => ({ default: m.RequestDetailPage }))));
const RequestPaperPage = lazy(() => freshImport(() => import('./pages/services/RequestPages').then((m) => ({ default: m.RequestPaperPage }))));
const RequestFormPage = lazy(() => freshImport(() => import('./pages/services/RequestPages').then((m) => ({ default: m.RequestFormPage }))));
const VerifyPage = lazy(() => freshImport(() => import('./pages/services/RequestPages').then((m) => ({ default: m.VerifyPage }))));
const MyReportsPage = lazy(() => freshImport(() => import('./pages/services/ReportPages').then((m) => ({ default: m.MyReportsPage }))));
const ReportDetailPage = lazy(() => freshImport(() => import('./pages/services/ReportPages').then((m) => ({ default: m.ReportDetailPage }))));
const ReportFormPage = lazy(() => freshImport(() => import('./pages/services/ReportPages').then((m) => ({ default: m.ReportFormPage }))));
const ProgramDetailPage = lazy(() => freshImport(() => import('./pages/services/ProgramPages').then((m) => ({ default: m.ProgramDetailPage }))));
const ProgramsListPage = lazy(() => freshImport(() => import('./pages/services/ProgramPages').then((m) => ({ default: m.ProgramsListPage }))));
const ContactInboxPage = lazy(() => freshImport(() => import('./pages/services/ContactPages').then((m) => ({ default: m.ContactInboxPage }))));
const ContactPage = lazy(() => freshImport(() => import('./pages/services/ContactPages').then((m) => ({ default: m.ContactPage }))));
const ContactThreadPage = lazy(() => freshImport(() => import('./pages/services/ContactPages').then((m) => ({ default: m.ContactThreadPage }))));
const HelpPage = lazy(() => freshImport(() => import('./pages/services/HelpPage').then((m) => ({ default: m.HelpPage }))));
const HelpCenterPage = lazy(() => freshImport(() => import('./pages/HelpCenterPage').then((m) => ({ default: m.HelpCenterPage }))));
const RequestManagePage = lazy(() => freshImport(() => import('./pages/admin/RequestAdminPages').then((m) => ({ default: m.RequestManagePage }))));
const RequestPrintPage = lazy(() => freshImport(() => import('./pages/admin/RequestAdminPages').then((m) => ({ default: m.RequestPrintPage }))));
const RequestsQueuePage = lazy(() => freshImport(() => import('./pages/admin/RequestAdminPages').then((m) => ({ default: m.RequestsQueuePage }))));
const RequestTypesPage = lazy(() => freshImport(() => import('./pages/admin/RequestAdminPages').then((m) => ({ default: m.RequestTypesPage }))));
const DeskPage = lazy(() => freshImport(() => import('./pages/admin/ServiceAdminPages').then((m) => ({ default: m.DeskPage }))));
const ExportsPage = lazy(() => freshImport(() => import('./pages/admin/ServiceAdminPages').then((m) => ({ default: m.ExportsPage }))));
const ProgramDeskPage = lazy(() => freshImport(() => import('./pages/admin/ServiceAdminPages').then((m) => ({ default: m.ProgramDeskPage }))));
const ProgramsManagePage = lazy(() => freshImport(() => import('./pages/admin/ServiceAdminPages').then((m) => ({ default: m.ProgramsManagePage }))));
const ProtectionPage = lazy(() => freshImport(() => import('./pages/admin/ServiceAdminPages').then((m) => ({ default: m.ProtectionPage }))));
const ResidentReportsQueuePage = lazy(() => freshImport(() => import('./pages/admin/ServiceAdminPages').then((m) => ({ default: m.ResidentReportsQueuePage }))));
const CommunityPage = lazy(() => freshImport(() => import('./pages/community/CommunityPages').then((m) => ({ default: m.CommunityPage }))));
const EventsPage = lazy(() => freshImport(() => import('./pages/community/CommunityPages').then((m) => ({ default: m.EventsPage }))));
const HealthPage = lazy(() => freshImport(() => import('./pages/community/CommunityPages').then((m) => ({ default: m.HealthPage }))));
const PollsPage = lazy(() => freshImport(() => import('./pages/community/CommunityPages').then((m) => ({ default: m.PollsPage }))));
const VolunteersPage = lazy(() => freshImport(() => import('./pages/community/CommunityPages').then((m) => ({ default: m.VolunteersPage }))));
const JobsPage = lazy(() => freshImport(() => import('./pages/community/CommunityPages').then((m) => ({ default: m.JobsPage }))));
const ProjectsPage = lazy(() => freshImport(() => import('./pages/community/CommunityPages').then((m) => ({ default: m.ProjectsPage }))));
const ProjectDetailPage = lazy(() => freshImport(() => import('./pages/community/CommunityPages').then((m) => ({ default: m.ProjectDetailPage }))));
const TransparencyPage = lazy(() => freshImport(() => import('./pages/community/CommunityPages').then((m) => ({ default: m.TransparencyPage }))));
const OrdinancesPage = lazy(() => freshImport(() => import('./pages/community/CommunityPages').then((m) => ({ default: m.OrdinancesPage }))));
const CommunityAdminPage = lazy(() => freshImport(() => import('./pages/admin/CommunityAdminPages').then((m) => ({ default: m.CommunityAdminPage }))));
const FeaturesPage = lazy(() => freshImport(() => import('./pages/admin/ExtrasAdminPages').then((m) => ({ default: m.FeaturesPage }))));
const HouseholdsPage = lazy(() => freshImport(() => import('./pages/admin/ExtrasAdminPages').then((m) => ({ default: m.HouseholdsPage }))));
const MedicinesPage = lazy(() => freshImport(() => import('./pages/health/MedicinePages').then((m) => ({ default: m.MedicinesPage }))));
const MedicineStockPage = lazy(() => freshImport(() => import('./pages/health/MedicinePages').then((m) => ({ default: m.MedicineStockPage }))));
const PetsAdminPage = lazy(() => freshImport(() => import('./pages/admin/ExtrasAdminPages').then((m) => ({ default: m.PetsAdminPage }))));
const FeedbackPage = lazy(() => freshImport(() => import('./pages/admin/ExtrasAdminPages').then((m) => ({ default: m.FeedbackPage }))));
const PickupSlotsPage = lazy(() => freshImport(() => import('./pages/admin/ExtrasAdminPages').then((m) => ({ default: m.PickupSlotsPage }))));
const PurokLeadersPage = lazy(() => freshImport(() => import('./pages/admin/ExtrasAdminPages').then((m) => ({ default: m.PurokLeadersPage }))));
const PurokPage = lazy(() => freshImport(() => import('./pages/admin/ExtrasAdminPages').then((m) => ({ default: m.PurokPage }))));
const ReverifyPage = lazy(() => freshImport(() => import('./pages/admin/ExtrasAdminPages').then((m) => ({ default: m.ReverifyPage }))));
const AnnouncementsPage = lazy(() => freshImport(() => import('./pages/AboutPages').then((m) => ({ default: m.AnnouncementsPage }))));
const AboutPage = lazy(() => freshImport(() => import('./pages/AboutPages').then((m) => ({ default: m.AboutPage }))));
const AccountPage = lazy(() => freshImport(() => import('./pages/AccountPage').then((m) => ({ default: m.AccountPage }))));
const FundsPage = lazy(() => freshImport(() => import('./pages/funds/FundsPages').then((m) => ({ default: m.FundsPage }))));
const ResidentIdPage = lazy(() => freshImport(() => import('./pages/residentId/ResidentIdPage').then((m) => ({ default: m.ResidentIdPage }))));
const ResidentIdAdminPage = lazy(() => freshImport(() => import('./pages/residentId/ResidentIdAdminPage').then((m) => ({ default: m.ResidentIdAdminPage }))));
const PopulationPage = lazy(() => freshImport(() => import('./pages/admin/PopulationPage').then((m) => ({ default: m.PopulationPage }))));
const DutiesPage = lazy(() => freshImport(() => import('./pages/admin/DutiesPage').then((m) => ({ default: m.DutiesPage }))));
const SettlementsPage = lazy(() => freshImport(() => import('./pages/admin/SettlementsPage').then((m) => ({ default: m.SettlementsPage }))));
const AccountsAdminPage = lazy(() => freshImport(() => import('./pages/admin/AccountsAdminPage').then((m) => ({ default: m.AccountsAdminPage }))));
const OverviewPage = lazy(() => freshImport(() => import('./pages/admin/OverviewPage').then((m) => ({ default: m.OverviewPage }))));
const TeamPage = lazy(() => freshImport(() => import('./pages/admin/TeamPage').then((m) => ({ default: m.TeamPage }))));
const FundsAdminPage = lazy(() => freshImport(() => import('./pages/funds/FundsPages').then((m) => ({ default: m.FundsAdminPage }))));
const AppointmentsPage = lazy(() => freshImport(() => import('./pages/tools/AppointmentsPages').then((m) => ({ default: m.AppointmentsPage }))));
const AppointmentsAdminPage = lazy(() => freshImport(() => import('./pages/tools/AppointmentsPages').then((m) => ({ default: m.AppointmentsAdminPage }))));
const LostFoundPage = lazy(() => freshImport(() => import('./pages/tools/LostFoundPages').then((m) => ({ default: m.LostFoundPage }))));
const LostFoundAdminPage = lazy(() => freshImport(() => import('./pages/tools/LostFoundPages').then((m) => ({ default: m.LostFoundAdminPage }))));
const MinutesPage = lazy(() => freshImport(() => import('./pages/tools/MinutesPages').then((m) => ({ default: m.MinutesPage }))));
const MinutesAdminPage = lazy(() => freshImport(() => import('./pages/tools/MinutesPages').then((m) => ({ default: m.MinutesAdminPage }))));
const EquipmentPage = lazy(() => freshImport(() => import('./pages/tools/EquipmentPage').then((m) => ({ default: m.EquipmentPage }))));
const MonthlyReportsPage = lazy(() => freshImport(() => import('./pages/tools/MonthlyReportsPage').then((m) => ({ default: m.MonthlyReportsPage }))));
const PreparednessPage = lazy(() => freshImport(() => import('./pages/tools/PreparednessPage').then((m) => ({ default: m.PreparednessPage }))));
const StatsPage = lazy(() => freshImport(() => import('./pages/admin/ServiceAdminPages').then((m) => ({ default: m.StatsPage }))));

/** Everyone sees the home page; signed-in users without a profile get a prompt there to finish it. */
function Home() {
  const { session, me, loading } = useAuth();
  if (loading || (session && !me)) return <Spinner />;
  return <HomePage />;
}

export function App() {
  return (
    <BrowserRouter>
      <LanguageProvider>
      <AuthProvider>
        <Suspense fallback={<Spinner />}>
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
            <Route path="services" element={<ServicesPage />} />
            <Route path="services/resident-id" element={<ResidentIdPage />} />
            <Route path="services/request" element={<RequireAuth><RequestFormPage /></RequireAuth>} />
            <Route path="services/request/:slug" element={<RequireAuth><RequestFormPage /></RequireAuth>} />
            <Route path="requests" element={<RequireAuth><MyRequestsPage /></RequireAuth>} />
            <Route path="requests/:id" element={<RequireAuth><RequestDetailPage /></RequireAuth>} />
            <Route path="requests/:id/paper" element={<RequireAuth><RequestPaperPage /></RequireAuth>} />
            <Route path="verify/:code" element={<VerifyPage />} />
            <Route path="reports" element={<RequireAuth><MyReportsPage /></RequireAuth>} />
            <Route path="reports/new" element={<RequireAuth><ReportFormPage /></RequireAuth>} />
            <Route path="reports/:id" element={<RequireAuth><ReportDetailPage /></RequireAuth>} />
            <Route path="programs" element={<RequireAuth><ProgramsListPage /></RequireAuth>} />
            <Route path="programs/:id" element={<RequireAuth><ProgramDetailPage /></RequireAuth>} />
            <Route path="contact" element={<RequireAuth><ContactPage /></RequireAuth>} />
            <Route path="contact/:id" element={<RequireAuth><ContactThreadPage /></RequireAuth>} />
            <Route path="help" element={<HelpPage />} />
            <Route path="help-center" element={<HelpCenterPage />} />
            <Route path="community" element={<CommunityPage />} />
            <Route path="community/events" element={<EventsPage />} />
            <Route path="community/health" element={<HealthPage />} />
            <Route path="health/medicines" element={<MedicinesPage />} />
            <Route path="community/polls" element={<RequireAuth><PollsPage /></RequireAuth>} />
            <Route path="community/volunteer" element={<RequireAuth><VolunteersPage /></RequireAuth>} />
            <Route path="community/jobs" element={<RequireAuth><JobsPage /></RequireAuth>} />
            <Route path="community/projects" element={<ProjectsPage />} />
            <Route path="community/projects/:id" element={<ProjectDetailPage />} />
            <Route path="community/transparency" element={<TransparencyPage />} />
            <Route path="community/ordinances" element={<OrdinancesPage />} />
            <Route path="community/minutes" element={<MinutesPage />} />
            <Route path="community/lost-found" element={<LostFoundPage />} />
            <Route path="appointments" element={<RequireAuth><AppointmentsPage /></RequireAuth>} />
            <Route path="community/funds" element={<Navigate to="/transparency" replace />} />
            <Route path="transparency" element={<FundsPage />} />
            <Route path="account" element={<AccountPage />} />
            <Route path="announcements" element={<AnnouncementsPage />} />
            <Route path="about" element={<AboutPage />} />
            <Route path="purok" element={<RequireAuth><PurokPage /></RequireAuth>} />
            <Route path="privacy" element={<PrivacyPage />} />
            <Route path="rules" element={<RulesPage />} />
            <Route path="login" element={<LoginPage />} />
            <Route path="signup" element={<SignupPage />} />
            <Route path="forgot-password" element={<ForgotPasswordPage />} />
            <Route path="reset-password" element={<ResetPasswordPage />} />
            <Route path="onboarding" element={<RequireAuth allowOnboarding><OnboardingPage /></RequireAuth>} />
            <Route path="settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
            <Route path="admin" element={<RequireAuth><RequireAnyAdmin><DashboardPage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/verifications" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary']}><VerificationsPage /></RequireRole></RequireAuth>} />
            <Route path="admin/users" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary', 'super_admin']}><UsersPage /></RequireRole></RequireAuth>} />
            <Route path="admin/programs" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary']}><ProgramsPage /></RequireRole></RequireAuth>} />
            <Route path="admin/officials" element={<RequireAuth><RequireAnyAdmin><OfficialsManagePage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/posts" element={<RequireAuth><RequireAnyAdmin><PostsManagePage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/posts/new" element={<RequireAuth><RequireAnyAdmin><PostEditorPage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/posts/:id/edit" element={<RequireAuth><RequireAnyAdmin><PostEditorPage key="edit" /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/alerts" element={<RequireAuth><RequireRole roles={['barangay_admin', 'tanod_admin']}><AlertsPage /></RequireRole></RequireAuth>} />
            <Route path="admin/reports" element={<RequireAuth><ReportsPage /></RequireAuth>} />
            <Route path="admin/requests" element={<RequireAuth><RequireAnyAdmin><RequestsQueuePage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/requests/:id" element={<RequireAuth><RequireAnyAdmin><RequestManagePage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/requests/:id/print" element={<RequireAuth><RequireAnyAdmin><RequestPrintPage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/request-types" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary', 'treasurer']}><RequestTypesPage /></RequireRole></RequireAuth>} />
            <Route path="admin/resident-reports" element={<RequireAuth><ResidentReportsQueuePage /></RequireAuth>} />
            <Route path="admin/resident-reports/:id" element={<RequireAuth><ReportDetailPage /></RequireAuth>} />
            <Route path="admin/distributions" element={<RequireAuth><RequireAnyAdmin><ProgramsManagePage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/distributions/:id" element={<RequireAuth><RequireAnyAdmin><ProgramDeskPage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/inbox" element={<RequireAuth><ContactInboxPage /></RequireAuth>} />
            <Route path="admin/protection" element={<RequireAuth><RequireRole roles={['vawc_desk']}><ProtectionPage /></RequireRole></RequireAuth>} />
            <Route path="admin/desk" element={<RequireAuth><DeskPage /></RequireAuth>} />
            <Route path="admin/stats" element={<RequireAuth><RequireAnyAdmin><StatsPage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/exports" element={<RequireAuth><RequireRole roles={['barangay_admin', 'super_admin']}><ExportsPage /></RequireRole></RequireAuth>} />
            <Route path="admin/community" element={<RequireAuth><RequireAnyAdmin><CommunityAdminPage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/features" element={<RequireAuth><RequireRole roles={['super_admin']}><FeaturesPage /></RequireRole></RequireAuth>} />
            <Route path="admin/households" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary']}><HouseholdsPage /></RequireRole></RequireAuth>} />
            <Route path="admin/medicines" element={<RequireAuth><RequireRole roles={['barangay_admin', 'health_admin']}><MedicineStockPage /></RequireRole></RequireAuth>} />
            <Route path="admin/pets" element={<RequireAuth><RequireRole roles={['barangay_admin', 'health_admin']}><PetsAdminPage /></RequireRole></RequireAuth>} />
            <Route path="admin/feedback" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary']}><FeedbackPage /></RequireRole></RequireAuth>} />
            <Route path="admin/pickup-slots" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary']}><PickupSlotsPage /></RequireRole></RequireAuth>} />
            <Route path="admin/purok-leaders" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary']}><PurokLeadersPage /></RequireRole></RequireAuth>} />
            <Route path="admin/reverify" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary']}><ReverifyPage /></RequireRole></RequireAuth>} />
            <Route path="admin/resident-ids" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary']}><ResidentIdAdminPage /></RequireRole></RequireAuth>} />
            <Route path="admin/appointments" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary', 'treasurer', 'health_admin', 'sk_admin']}><AppointmentsAdminPage /></RequireRole></RequireAuth>} />
            <Route path="admin/lost-found" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary']}><LostFoundAdminPage /></RequireRole></RequireAuth>} />
            <Route path="admin/minutes" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary']}><MinutesAdminPage /></RequireRole></RequireAuth>} />
            <Route path="admin/equipment" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary', 'treasurer']}><EquipmentPage /></RequireRole></RequireAuth>} />
            <Route path="admin/monthly-reports" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary', 'treasurer', 'health_admin']}><MonthlyReportsPage /></RequireRole></RequireAuth>} />
            <Route path="admin/preparedness" element={<RequireAuth><RequireRole roles={['barangay_admin', 'tanod_admin', 'secretary']}><PreparednessPage /></RequireRole></RequireAuth>} />
            <Route path="admin/funds" element={
<RequireAuth><RequireRole roles={['barangay_admin', 'treasurer']}><FundsAdminPage /></RequireRole></RequireAuth>} />
            <Route path="admin/audit" element={<RequireAuth><RequireRole roles={['super_admin']}><AuditPage /></RequireRole></RequireAuth>} />
            <Route path="admin/population" element={<RequireAuth><RequireAnyAdmin><PopulationPage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/duties" element={<RequireAuth><RequireAnyAdmin><DutiesPage /></RequireAnyAdmin></RequireAuth>} />
            <Route path="admin/settlements" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary']}><SettlementsPage /></RequireRole></RequireAuth>} />
            <Route path="admin/accounts" element={<RequireAuth><RequireRole roles={['super_admin']}><AccountsAdminPage /></RequireRole></RequireAuth>} />
            <Route path="admin/overview" element={<RequireAuth><RequireRole roles={['barangay_admin', 'secretary', 'treasurer']}><OverviewPage /></RequireRole></RequireAuth>} />
            <Route path="admin/team" element={<RequireAuth><RequireRole roles={['super_admin']}><TeamPage /></RequireRole></RequireAuth>} />
            <Route path="admin/settings" element={<RequireAuth><RequireRole roles={['super_admin']}><BarangaySettingsPage /></RequireRole></RequireAuth>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        </Suspense>
      </AuthProvider>
      </LanguageProvider>
    </BrowserRouter>
  );
}
