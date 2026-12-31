import React, { Suspense, useEffect } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { rememberPage } from './pages/help/cameFrom';
import { Routes, Route, Navigate, useParams, useLocation, Link } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { CollegeOnly } from './pages/college/CollegeOnly';
import { TenantProvider } from './contexts/TenantContext';
import { CourseProvider } from './contexts/CourseContext';
import { ModuleProvider } from './contexts/ModuleContext';
import { PrivateRoute } from './components/common/PrivateRoute';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { AppLoadingSkeleton } from './components/common/SkeletonLoader';
import { Provider } from 'react-redux';
import { store } from './store/store';
import GlobalSidebar from './components/layout/GlobalSidebar';
import BottomNav from './components/layout/BottomNav';
import LandingPage from './pages/LandingPage';
import FindSchool from './pages/FindSchool';
import ErrorBoundary from './components/common/ErrorBoundary';
import { ThemeProvider } from './contexts/ThemeContext';
import { MobileKeyboardProvider } from './contexts/MobileKeyboardContext';
import { QueryProvider } from './providers/QueryProvider';
import SkipToMain from './design-system/SkipToMain';
import NetworkOfflineBanner from './design-system/NetworkOfflineBanner';
import StudentViewGlobalChrome from './components/course/StudentViewGlobalChrome';
import { useNetworkStatus } from './hooks/useNetworkStatus';
import { useMessagingSocketConnection } from './hooks/inbox/useMessagingSocketConnection';
import { useNotificationSocketConnection } from './hooks/notifications/useNotificationSocketConnection';
import { useNotificationCrossTabSync } from './hooks/notifications/useNotificationCrossTabSync';
import { loginRedirectPath, sessionHomePath, isPlatformAdminAllowedPath, PLATFORM_HOME, isParentAllowedPath, isAccountantAllowedPath, hasOwnApp } from './utils/loginRedirect';
import { usePhoneDevice } from './utils/adminPhoneAccess';
import { AdminPhoneGate } from './components/admin/AdminPhoneGate';
import { PhoneCapabilityGate } from './components/common/PhoneCapabilityGate';

// Auth side-pages and legal copy — not first-paint critical.
const Signup = lazyWithRetry(() => import('./pages/Signup').then((m) => ({ default: m.Signup })));
const AcceptInvite = lazyWithRetry(() =>
  import('./pages/AcceptInvite').then((m) => ({ default: m.AcceptInvite }))
);
const HelpCenter = lazyWithRetry(() => import('./pages/help/HelpCenter').then((m) => ({ default: m.HelpCenter })));
const PrivacyPolicy = lazyWithRetry(() =>
  import('./pages/PrivacyPolicy').then((m) => ({ default: m.PrivacyPolicy }))
);
const TermsOfService = lazyWithRetry(() =>
  import('./pages/TermsOfService').then((m) => ({ default: m.TermsOfService }))
);
const ForgotPassword = lazyWithRetry(() =>
  import('./pages/ForgotPassword').then((m) => ({ default: m.ForgotPassword }))
);
const ResetPassword = lazyWithRetry(() =>
  import('./pages/ResetPassword').then((m) => ({ default: m.ResetPassword }))
);
const StudentActivation = lazyWithRetry(() =>
  import('./pages/StudentActivation').then((m) => ({ default: m.StudentActivation }))
);

// Course / assignment / thread / group trees — heavy and rarely the first paint.
const CourseList = lazyWithRetry(() => import('./components/course/CourseList'));
const CourseForm = lazyWithRetry(() => import('./components/course/CourseForm'));
const PageView = lazyWithRetry(() => import('./components/pages/PageView'));
const PageViewWrapper = lazyWithRetry(() => import('./components/pages/PageViewWrapper'));
const AssignmentList = lazyWithRetry(() => import('./components/assignments/AssignmentList'));
const CreateAssignmentWrapper = lazyWithRetry(
  () => import('./components/assignments/CreateAssignmentWrapper')
);
const AssignmentViewWrapper = lazyWithRetry(
  () => import('./components/assignments/AssignmentViewWrapper')
);
const AssignmentDetailsWrapper = lazyWithRetry(
  () => import('./components/assignments/AssignmentDetailsWrapper')
);
const AssignmentGradingWrapper = lazyWithRetry(
  () => import('./components/assignments/AssignmentGradingWrapper')
);
const PeerReviewsManager = lazyWithRetry(
  () => import('./components/assignments/PeerReviewsManager')
);
const PeerReviewWorkbench = lazyWithRetry(
  () => import('./components/assignments/PeerReviewWorkbench')
);
const DocViewerHarnessPage = lazyWithRetry(
  () => import('./features/docviewer/DocViewerHarnessPage')
);
const ThreadView = lazyWithRetry(() => import('./components/threads/ThreadView'));
const ThreadViewWrapper = lazyWithRetry(() => import('./components/threads/ThreadViewWrapper'));
const GroupDiscussion = lazyWithRetry(() => import('./components/groups/GroupDiscussion'));
const GroupPeopleWrapper = lazyWithRetry(() => import('./components/groups/GroupPeopleWrapper'));
const GroupHome = lazyWithRetry(() => import('./components/groups/GroupHome'));
const GroupPageView = lazyWithRetry(() => import('./components/groups/GroupPageView'));
const GroupMeetings = lazyWithRetry(() => import('./components/groups/GroupMeetings'));

const AdminDashboard = lazyWithRetry(() => import('./pages/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const AdminAccountTree = lazyWithRetry(() => import('./pages/AdminAccountTree').then(m => ({ default: m.AdminAccountTree })));
const PlatformHome = lazyWithRetry(() => import('./pages/platform/PlatformHome').then((m) => ({ default: m.PlatformHome })));
const Institutions = lazyWithRetry(() => import('./pages/platform/Institutions').then((m) => ({ default: m.Institutions })));
const NewInstitution = lazyWithRetry(() => import('./pages/platform/NewInstitution').then((m) => ({ default: m.NewInstitution })));
const InstitutionPage = lazyWithRetry(() => import('./pages/platform/InstitutionPage').then((m) => ({ default: m.InstitutionPage })));
const AdminUserManagement = lazyWithRetry(() => import('./pages/AdminUserManagement').then(m => ({ default: m.AdminUserManagement })));
const AdminAnalytics = lazyWithRetry(() => import('./pages/AdminAnalytics').then(m => ({ default: m.AdminAnalytics })));
const AdminSystemSettings = lazyWithRetry(() => import('./pages/AdminSystemSettings').then(m => ({ default: m.AdminSystemSettings })));
const AdminCourseOversight = lazyWithRetry(() => import('./pages/AdminCourseOversight').then(m => ({ default: m.AdminCourseOversight })));
const AdminSecurity = lazyWithRetry(() => import('./pages/AdminSecurity').then(m => ({ default: m.AdminSecurity })));
const RegistrarOffice = lazyWithRetry(() => import('./pages/registrar/RegistrarLayout').then(m => ({ default: m.RegistrarLayout })));
const RegistrarDashboard = lazyWithRetry(() => import('./pages/registrar/OfficeHome').then(m => ({ default: m.OfficeHome })));
const RegistrarRecords = lazyWithRetry(() => import('./pages/registrar/RegistrarRecords').then(m => ({ default: m.RegistrarRecords })));
const RegistrarRecordDetail = lazyWithRetry(() => import('./pages/registrar/RegistrarRecordDetail').then(m => ({ default: m.RegistrarRecordDetail })));
const AdmissionApply = lazyWithRetry(() => import('./pages/public/AdmissionApply').then(m => ({ default: m.AdmissionApply })));
const RegistrarAdmissions = lazyWithRetry(() => import('./pages/registrar/RegistrarAdmissions').then(m => ({ default: m.RegistrarAdmissions })));
const RegistrarAdmissionDetail = lazyWithRetry(() => import('./pages/registrar/RegistrarAdmissionDetail').then(m => ({ default: m.RegistrarAdmissionDetail })));
const RegistrarTimetable = lazyWithRetry(() => import('./pages/registrar/RegistrarTimetable').then(m => ({ default: m.RegistrarTimetable })));
const MyReportCard = lazyWithRetry(() => import('./pages/exams/MyReportCard').then(m => ({ default: m.MyReportCard })));
const MyTimetable = lazyWithRetry(() => import('./pages/MyTimetable').then(m => ({ default: m.MyTimetable })));
const TakeAttendance = lazyWithRetry(() => import('./pages/TakeAttendance').then(m => ({ default: m.TakeAttendance })));
const ParentHome = lazyWithRetry(() => import('./pages/parent/ParentHome').then(m => ({ default: m.ParentHome })));
const ParentMessages = lazyWithRetry(() => import('./pages/ParentMessages').then(m => ({ default: m.ParentMessages })));
const RegistrarCirculars = lazyWithRetry(() => import('./pages/registrar/RegistrarCirculars').then(m => ({ default: m.RegistrarCirculars })));
const NoticesToInbox = lazyWithRetry(() => import('./pages/NoticesToInbox'));
const StaffDesk = lazyWithRetry(() => import('./pages/staff/StaffDesk').then(m => ({ default: m.StaffDesk })));
const PayrollDesk = lazyWithRetry(() => import('./pages/staff/PayrollDesk').then(m => ({ default: m.PayrollDesk })));
const BooksDesk = lazyWithRetry(() => import('./pages/staff/BooksDesk').then(m => ({ default: m.BooksDesk })));
const MyStaff = lazyWithRetry(() => import('./pages/staff/MyStaff').then(m => ({ default: m.MyStaff })));
const AccountantHome = lazyWithRetry(() => import('./pages/staff/AccountantHome').then(m => ({ default: m.AccountantHome })));
const FeesDesk = lazyWithRetry(() => import('./pages/fees/FeesDesk').then(m => ({ default: m.FeesDesk })));
const RegistrarCollege = lazyWithRetry(() => import('./pages/registrar/RegistrarCollege').then(m => ({ default: m.RegistrarCollege })));
const RegistrarSemesterEnd = lazyWithRetry(() => import('./pages/registrar/RegistrarSemesterEnd').then(m => ({ default: m.RegistrarSemesterEnd })));
const MyCollege = lazyWithRetry(() => import('./pages/college/MyCollege').then(m => ({ default: m.MyCollege })));
const TeacherCollegeMarks = lazyWithRetry(() => import('./pages/college/TeacherCollegeMarks').then(m => ({ default: m.TeacherCollegeMarks })));
const RegistrarTransport = lazyWithRetry(() => import('./pages/registrar/RegistrarTransport').then(m => ({ default: m.RegistrarTransport })));
const BusTracker = lazyWithRetry(() => import('./pages/public/BusTracker').then(m => ({ default: m.BusTracker })));
const Insights = lazyWithRetry(() => import('./pages/insights/Insights').then(m => ({ default: m.Insights })));
const SchoolOverview = lazyWithRetry(() => import('./pages/insights/SchoolOverview').then(m => ({ default: m.SchoolOverview })));
const Campus = lazyWithRetry(() => import('./pages/campus/Campus').then(m => ({ default: m.Campus })));
const RegistrarHostel = lazyWithRetry(() => import('./pages/campus/Campus').then(m => ({ default: m.RegistrarHostel })));
const RegistrarLibrary = lazyWithRetry(() => import('./pages/campus/Campus').then(m => ({ default: m.RegistrarLibrary })));
const RegistrarStores = lazyWithRetry(() => import('./pages/campus/Campus').then(m => ({ default: m.RegistrarStores })));
const MyLibrary = lazyWithRetry(() => import('./pages/campus/LibraryDesk').then(m => ({ default: m.MyLibrary })));
const Welfare = lazyWithRetry(() => import('./pages/welfare/Welfare').then(m => ({ default: m.Welfare })));
const RegistrarCertificates = lazyWithRetry(() => import('./pages/registrar/RegistrarCertificates').then(m => ({ default: m.RegistrarCertificates })));
const VerifyCertificate = lazyWithRetry(() => import('./pages/public/VerifyCertificate').then(m => ({ default: m.VerifyCertificate })));
const RegistrarGovt = lazyWithRetry(() => import('./pages/registrar/RegistrarGovt').then(m => ({ default: m.RegistrarGovt })));
const RegistrarYearEnd = lazyWithRetry(() => import('./pages/registrar/RegistrarYearEnd').then(m => ({ default: m.RegistrarYearEnd })));
const StudentLeaving = lazyWithRetry(() => import('./pages/registrar/StudentLeaving').then(m => ({ default: m.StudentLeaving })));
const RegistrarExams = lazyWithRetry(() => import('./pages/registrar/RegistrarExams').then(m => ({ default: m.RegistrarExams })));
const TeacherExams = lazyWithRetry(() => import('./pages/exams/TeacherExams').then(m => ({ default: m.TeacherExams })));
const RegistrarAttendance = lazyWithRetry(() => import('./pages/registrar/RegistrarAttendance').then(m => ({ default: m.RegistrarAttendance })));
const RegistrarTerms = lazyWithRetry(() => import('./pages/registrar/RegistrarTerms').then(m => ({ default: m.RegistrarTerms })));
const RegistrarStudents = lazyWithRetry(() => import('./pages/registrar/RegistrarStudents').then(m => ({ default: m.RegistrarStudents })));
const RegistrarStudentStub = lazyWithRetry(() => import('./pages/registrar/RegistrarStudentStub').then(m => ({ default: m.RegistrarStudent360 })));
const RegistrarPrograms = lazyWithRetry(() => import('./pages/registrar/RegistrarPrograms').then(m => ({ default: m.RegistrarPrograms })));
const RegistrarCatalog = lazyWithRetry(() => import('./pages/registrar/RegistrarCatalog').then(m => ({ default: m.RegistrarCatalog })));
const RegistrarSections = lazyWithRetry(() => import('./pages/registrar/RegistrarSections').then(m => ({ default: m.RegistrarSections })));
const RegistrarGradeStatus = lazyWithRetry(() => import('./pages/registrar/RegistrarGradeStatus').then(m => ({ default: m.RegistrarGradeStatus })));
const RegistrarTranscripts = lazyWithRetry(() => import('./pages/registrar/RegistrarTranscripts').then(m => ({ default: m.RegistrarTranscripts })));
const RegistrarReports = lazyWithRetry(() => import('./pages/registrar/RegistrarReports').then(m => ({ default: m.RegistrarReports })));
const RegistrarOperations = lazyWithRetry(() => import('./pages/registrar/RegistrarOperations').then(m => ({ default: m.RegistrarOperations })));
const RegistrarSis = lazyWithRetry(() => import('./pages/registrar/RegistrarSis').then(m => ({ default: m.RegistrarSis })));
const RegistrarSettings = lazyWithRetry(() => import('./pages/registrar/RegistrarSettings').then(m => ({ default: m.RegistrarSettings })));
const TeacherCourseOversight = lazyWithRetry(() => import('./pages/TeacherCourseOversight').then(m => ({ default: m.TeacherCourseOversight })));
const ModuleEditPage = lazyWithRetry(() => import('./pages/ModuleEditPage'));
const PageEditPage = lazyWithRetry(() => import('./pages/PageEditPage'));
const AssignmentEditPage = lazyWithRetry(() => import('./pages/AssignmentEditPage'));
const Transcript = lazyWithRetry(() => import('./pages/Transcript'));
const GroupDashboard = lazyWithRetry(() => import('./components/groups/GroupDashboard'));
const Announcements = lazyWithRetry(() => import('./pages/Announcements'));
const CalendarPage = lazyWithRetry(() => import('./components/common/Calendar'));
const Inbox = lazyWithRetry(() => import('./pages/Inbox'));
const ToDoPage = lazyWithRetry(() => import('./pages/ToDoPage'));
const AccountPage = lazyWithRetry(() => import('./pages/AccountPage'));
const Groups = lazyWithRetry(() => import('./pages/Groups'));
const GroupSetView = lazyWithRetry(() => import('./components/groups/GroupSetView'));
const Catalog = lazyWithRetry(() => import('./pages/Catalog'));
const CatalogCoursePage = lazyWithRetry(() => import('./pages/CatalogCoursePage'));
const JoinCoursePage = lazyWithRetry(() => import('./pages/JoinCoursePage'));
const CoursePeople = lazyWithRetry(() => import('./pages/CoursePeople'));
const CourseDetail = lazyWithRetry(() => import('./components/course/CourseDetail'));
const QuizWaveDashboard = lazyWithRetry(() => import('./components/quizwave/QuizWaveDashboard'));
const StudentQuizWaveView = lazyWithRetry(() => import('./components/quizwave/StudentQuizWaveView'));
const StudentJoinScreen = lazyWithRetry(() => import('./components/quizwave/StudentJoinScreen'));
const StudentGameScreen = lazyWithRetry(() => import('./components/quizwave/StudentGameScreen'));

// Wrapper to get courseId from URL params
const QuizWaveDashboardWrapper: React.FC = () => {
  const { courseId } = useParams<{ courseId: string }>();
  const { user } = useAuth();
  if (!courseId) {
    return <div>Course ID is required</div>;
  }
  // Students join a quiz here; creating and running one is for staff.
  if (user?.role === 'student') return withRouteLoader(<StudentQuizWaveView courseId={courseId} />);
  return withRouteLoader(<QuizWaveDashboard courseId={courseId} />);
};


// Wrapper components to handle moduleId prop
const AssignmentListWrapper = () => {
  const { moduleId } = useParams<{ moduleId: string }>();
  if (!moduleId) return null;
  return <AssignmentList moduleId={moduleId} />;
};

const CreateAssignmentFormWrapper = () => {
  return <CreateAssignmentWrapper />;
};

function Unauthorized() {
  const { user } = useAuth();
  const home = sessionHomePath(user?.role);
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
      <div className="text-center px-4">
        <h1 className="text-4xl font-bold text-gray-900 dark:text-gray-100">401</h1>
        <p className="mt-2 text-gray-600 dark:text-gray-400">You are not authorized to access this page.</p>
        <Link
          to={home}
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          Go to your home
        </Link>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="min-h-[50vh] flex items-center justify-center px-4">
      <div className="text-center">
        <h1 className="text-4xl font-bold text-gray-900 dark:text-gray-100">404</h1>
        <p className="mt-2 text-gray-600 dark:text-gray-400">This page does not exist.</p>
        <Link
          to="/dashboard"
          className="mt-6 inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          Back to dashboard
        </Link>
      </div>
    </div>
  );
}


function AnnouncementsWrapper() {
  const { courseId } = useParams<{ courseId: string }>();
  if (!courseId) return null;
  return withRouteLoader(<Announcements courseId={courseId} />);
}

function DashboardWrapper() {
  const { user } = useAuth();
  const isPhone = usePhoneDevice();

  if (user?.role === 'registrar' || user?.role === 'department_admin') {
    return <Navigate to={isPhone ? '/inbox' : '/registrar'} replace />;
  }

  // Platform admins manage tenants — not school admin stats APIs
  if (user?.role === 'platform_admin') {
    return <Navigate to={PLATFORM_HOME} replace />;
  }

  if (user?.role === 'parent') {
    return <Navigate to="/parent" replace />;
  }

  if (user?.role === 'accountant') {
    return <Navigate to="/fees" replace />;
  }

  // Render admin dashboard for institution admins
  if (user?.role === 'admin') {
    return (
      <AdminPhoneGate>
        {withRouteLoader(<AdminDashboard />)}
      </AdminPhoneGate>
    );
  }

  // Render regular dashboard for other users
  return <Dashboard />;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  return (
    <PrivateRoute allowedRoles={['admin']}>
      <AdminPhoneGate>{children}</AdminPhoneGate>
    </PrivateRoute>
  );
}

const withRouteLoader = (node: React.ReactNode) => (
  <Suspense fallback={<AppLoadingSkeleton />}>{node}</Suspense>
);

function LoginRoute() {
  const { user } = useAuth();
  const location = useLocation();
  if (user) {
    return <Navigate to={loginRedirectPath(location.state, user.role)} replace />;
  }
  return <Login />;
}

function AppShell() {
  const { loading } = useAuth();

  if (loading) {
    return <AppLoadingSkeleton />;
  }

  return (
    <CourseProvider>
      <ErrorBoundary>
        <AppContent />
      </ErrorBoundary>
    </CourseProvider>
  );
}

function AppContent() {
  const { user, token } = useAuth();
  const { offline } = useNetworkStatus();
  const location = useLocation();
  const isAuthenticated = !!user;
  const isInboxThread =
    location.pathname === '/inbox' && Boolean(new URLSearchParams(location.search).get('c'));
  const hideMobileBottomNav =
    /\/quizwave(\/|$)/.test(location.pathname) || isInboxThread;
  // The desktop dock only stays open on the dashboard of touch screens, so only that needs clearance.
  const dockPinned = location.pathname === '/dashboard' || location.pathname === '/';

  // Parent and Accountant logins are not allowed on live sockets yet.
  const socketUserId = user && !hasOwnApp(user.role) ? user._id : undefined;
  const isParent = user?.role === 'parent';
  const isAccountant = user?.role === 'accountant';
  const ownApp = hasOwnApp(user?.role);
  useMessagingSocketConnection(socketUserId, token);
  useNotificationSocketConnection(socketUserId, token);
  useNotificationCrossTabSync(user?._id);

  // Lets a help request say which page the person was on.
  useEffect(() => {
    if (isAuthenticated) rememberPage(location.pathname);
  }, [isAuthenticated, location.pathname]);

  if (
    user?.role === 'platform_admin' &&
    !isPlatformAdminAllowedPath(location.pathname)
  ) {
    return <Navigate to={PLATFORM_HOME} replace />;
  }

  if (isParent && !isParentAllowedPath(location.pathname)) {
    return <Navigate to="/parent" replace />;
  }

  if (isAccountant && !isAccountantAllowedPath(location.pathname)) {
    return <Navigate to="/fees" replace />;
  }

  return (
    <MobileKeyboardProvider>
    <AdminPhoneGate>
    <div
      className={
        isAuthenticated
          ? 'flex min-h-dvh flex-col bg-gray-50 dark:bg-slate-950 dark:text-white'
          : 'flex min-h-dvh flex-col bg-slate-50 dark:bg-slate-950 dark:text-slate-100'
      }
    >
      {isAuthenticated && <SkipToMain />}
      {isAuthenticated && offline && <NetworkOfflineBanner />}
      {isAuthenticated && !ownApp && <StudentViewGlobalChrome />}
      {isAuthenticated && !ownApp && <GlobalSidebar />}
      {isAuthenticated && !ownApp && !hideMobileBottomNav && <BottomNav />}
      <main
        id="main-content"
        tabIndex={-1}
        className={
          isAuthenticated
            ? `flex min-h-dvh flex-1 flex-col bg-gray-50 dark:bg-gray-900 pb-[calc(4rem+env(safe-area-inset-bottom,0px))] print:pb-0 transition-all duration-300 outline-none ${
                dockPinned ? 'lg:pb-10 lg:[@media(hover:none)]:pb-24' : 'lg:pb-10'
              }`
            : 'flex min-h-0 flex-1 flex-col print:pb-0'
        }
      >
        <PhoneCapabilityGate>
        {/* Entering or leaving Student View changes who is looking, so the open page loads again. */}
        <Routes key={user?.studentView?.sessionId || 'self'}>
          {/* Public Routes */}
          <Route path="/" element={isAuthenticated ? <Navigate to={sessionHomePath(user?.role)} replace /> : <LandingPage />} />
          <Route path="/login" element={<LoginRoute />} />
          <Route
            path="/find-school"
            element={isAuthenticated ? <Navigate to={sessionHomePath(user?.role)} replace /> : withRouteLoader(<FindSchool />)}
          />
          <Route path="/signup" element={isAuthenticated ? <Navigate to={sessionHomePath(user?.role)} replace /> : withRouteLoader(<Signup />)} />
          <Route
            path="/accept-invite"
            element={withRouteLoader(<AcceptInvite />)}
          />
          <Route path="/privacy" element={withRouteLoader(<PrivacyPolicy />)} />
          <Route path="/help/*" element={withRouteLoader(<HelpCenter />)} />
          <Route path="/apply/:token" element={withRouteLoader(<AdmissionApply />)} />
          <Route path="/verify/:code" element={withRouteLoader(<VerifyCertificate />)} />
          <Route path="/bus/:token" element={withRouteLoader(<BusTracker />)} />
          <Route path="/terms" element={withRouteLoader(<TermsOfService />)} />
          <Route path="/forgot-password" element={withRouteLoader(<ForgotPassword />)} />
          <Route path="/reset-password" element={withRouteLoader(<ResetPassword />)} />
          <Route
            path="/activate"
            element={isAuthenticated ? <Navigate to={sessionHomePath(user?.role)} replace /> : withRouteLoader(<StudentActivation />)}
          />
          <Route path="/unauthorized" element={<Unauthorized />} />
          
          {/* Protected Routes */}
          <Route
            path="/dashboard"
            element={
              <PrivateRoute>
                <DashboardWrapper />
              </PrivateRoute>
            }
          />
          <Route
            path="/courses"
            element={
              <PrivateRoute>
                {withRouteLoader(<CourseList />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/courses/create"
            element={
              <PrivateRoute>
                {withRouteLoader(<CourseForm mode="create" />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/courses/:id"
            element={
              <PrivateRoute>
                {withRouteLoader(<CourseDetail />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/courses/:id/:section"
            element={
              <PrivateRoute>
                {withRouteLoader(<CourseDetail />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/courses/:courseId/people"
            element={
              <PrivateRoute>
                {withRouteLoader(<CoursePeople />)}
              </PrivateRoute>
            }
          />

          <Route
            path="/courses/:id/edit"
            element={
              <PrivateRoute>
                {withRouteLoader(<CourseForm mode="edit" />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/courses/:courseId/pages/:pageId"
            element={
              <PrivateRoute>
                <ModuleProvider>
                  {withRouteLoader(<PageViewWrapper />)}
                </ModuleProvider>
              </PrivateRoute>
            }
          />
          <Route
            path="/pages/:pageId"
            element={
              <PrivateRoute>
                <ModuleProvider>
                  {withRouteLoader(<PageView />)}
                </ModuleProvider>
              </PrivateRoute>
            }
          />
          {/* Assignment Routes */}
          <Route
            path="/modules/:moduleId/assignments"
            element={
              <PrivateRoute>
                {withRouteLoader(<AssignmentListWrapper />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/modules/:moduleId/assignments/create"
            element={
              <PrivateRoute>
                {withRouteLoader(<CreateAssignmentFormWrapper />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/assignments/:id/view"
            element={
              <PrivateRoute>
                {withRouteLoader(<AssignmentViewWrapper />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/assignments/:id/grade"
            element={
              <PrivateRoute allowedRoles={['teacher', 'admin']}>
                {withRouteLoader(<AssignmentGradingWrapper />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/assignments/:id/peer-reviews"
            element={
              <PrivateRoute allowedRoles={['teacher', 'admin']}>
                {withRouteLoader(<PeerReviewsManager />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/assignments/:id/peer-reviews/:prid"
            element={
              <PrivateRoute>
                {withRouteLoader(<PeerReviewWorkbench />)}
              </PrivateRoute>
            }
          />
          {/* Phase 1 DocViewer harness — flag-gated; does not replace Eye/FilePreviewModal */}
          <Route
            path="/docviewer/dev/:fileAssetId"
            element={
              <PrivateRoute allowedRoles={['teacher', 'admin', 'platform_admin']}>
                {withRouteLoader(<DocViewerHarnessPage />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/assignments/:id/edit"
            element={
              <PrivateRoute>
                {withRouteLoader(<AssignmentEditPage />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/assignments/:id"
            element={
              <PrivateRoute>
                {withRouteLoader(<AssignmentDetailsWrapper />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/modules/:moduleId/edit"
            element={
              <PrivateRoute>
                <ModuleProvider>
                  {withRouteLoader(<ModuleEditPage />)}
                </ModuleProvider>
              </PrivateRoute>
            }
          />
          <Route
            path="/pages/:pageId/edit"
            element={
              <PrivateRoute>
                <ModuleProvider>
                  {withRouteLoader(<PageEditPage />)}
                </ModuleProvider>
              </PrivateRoute>
            }
          />
          {/* Thread Routes */}
          <Route
            path="/courses/:courseId/threads/:threadId"
            element={
              <PrivateRoute>
                {withRouteLoader(<ThreadViewWrapper />)}
              </PrivateRoute>
            }
          />
          <Route path="/groups" element={
            <PrivateRoute>
              {withRouteLoader(<Groups />)}
            </PrivateRoute>
          } />
          <Route path="/groupsets/:groupSetId" element={
            <PrivateRoute>
              {withRouteLoader(<GroupSetView />)}
            </PrivateRoute>
          } />
          <Route path="/groups/:groupId/*" element={withRouteLoader(<GroupDashboard />)}>
            <Route path="home" element={withRouteLoader(<GroupHome />)} />
            <Route path="discussion" element={withRouteLoader(<GroupDiscussion />)} />
            <Route path="meetings" element={withRouteLoader(<GroupMeetings />)} />
            <Route path="discussion/:threadId" element={withRouteLoader(<ThreadView />)} />
            <Route path="people" element={withRouteLoader(<GroupPeopleWrapper />)} />
            <Route path="pages/:pageId" element={
              <ModuleProvider>
                {withRouteLoader(<GroupPageView />)}
              </ModuleProvider>
            } />
            <Route index element={withRouteLoader(<GroupHome />)} />
          </Route>
          <Route
            path="/calendar"
            element={
              <PrivateRoute>
                {withRouteLoader(<CalendarPage />)}
              </PrivateRoute>
            }
          />
          <Route path="/inbox" element={<PrivateRoute>{withRouteLoader(<Inbox />)}</PrivateRoute>} />
          <Route
            path="/my-timetable"
            element={
              <PrivateRoute allowedRoles={['teacher', 'teaching_assistant', 'admin', 'registrar', 'student']}>
                {withRouteLoader(<MyTimetable />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/my-report-card"
            element={
              <PrivateRoute allowedRoles={['student']}>
                {withRouteLoader(<MyReportCard />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/parent"
            element={
              <PrivateRoute allowedRoles={['parent']}>
                {withRouteLoader(<ParentHome />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/fees"
            element={
              <PrivateRoute allowedRoles={['accountant']}>
                {withRouteLoader(<AccountantHome />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/circulars"
            element={
              <PrivateRoute allowedRoles={['teacher', 'admin', 'registrar']}>
                {withRouteLoader(<RegistrarCirculars />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/notices"
            element={
              <PrivateRoute allowedRoles={['student', 'teacher', 'teaching_assistant', 'admin', 'registrar', 'department_admin']}>
                {withRouteLoader(<NoticesToInbox />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/parent-messages"
            element={
              <PrivateRoute allowedRoles={['teacher', 'admin', 'registrar']}>
                {withRouteLoader(<ParentMessages />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/my-college"
            element={
              <PrivateRoute allowedRoles={['student']}>
                <CollegeOnly>{withRouteLoader(<MyCollege />)}</CollegeOnly>
              </PrivateRoute>
            }
          />
          <Route
            path="/college-marks"
            element={
              <PrivateRoute allowedRoles={['teacher', 'admin', 'registrar']}>
                {withRouteLoader(<TeacherCollegeMarks />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/campus"
            element={
              <PrivateRoute allowedRoles={['teacher']}>
                {withRouteLoader(<Campus />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/my-staff"
            element={
              <PrivateRoute allowedRoles={['teacher', 'registrar', 'admin']}>
                {withRouteLoader(<MyStaff />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/my-library"
            element={
              <PrivateRoute allowedRoles={['student']}>
                {withRouteLoader(<MyLibrary />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/welfare"
            element={
              <PrivateRoute allowedRoles={['teacher']}>
                {withRouteLoader(<Welfare standalone />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/exam-marks"
            element={
              <PrivateRoute allowedRoles={['teacher', 'admin', 'registrar']}>
                {withRouteLoader(<TeacherExams />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/class-register"
            element={
              <PrivateRoute allowedRoles={['teacher', 'teaching_assistant', 'admin', 'registrar']}>
                {withRouteLoader(<TakeAttendance />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/todo"
            element={
              <PrivateRoute>
                {withRouteLoader(<ToDoPage />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/catalog"
            element={
              <PrivateRoute>
                {withRouteLoader(<Catalog />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/catalog/:courseId"
            element={
              <PrivateRoute>
                {withRouteLoader(<CatalogCoursePage />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/join-course"
            element={
              <PrivateRoute>
                {withRouteLoader(<JoinCoursePage />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/account"
            element={
              <PrivateRoute>
                {withRouteLoader(<AccountPage />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/threads/:threadId"
            element={
              <PrivateRoute>
                <ModuleProvider>
                  {withRouteLoader(<ThreadViewWrapper />)}
                </ModuleProvider>
              </PrivateRoute>
            }
          />
          
          {/* Admin Routes */}
          <Route
            path="/admin/users"
            element={
              <AdminRoute>
                {withRouteLoader(<AdminUserManagement />)}
              </AdminRoute>
            }
          />
          <Route
            path="/admin/courses"
            element={
              <AdminRoute>
                {withRouteLoader(<AdminCourseOversight />)}
              </AdminRoute>
            }
          />
          <Route
            path="/teacher/courses"
            element={
              <PrivateRoute allowedRoles={['teacher', 'admin']}>
                {withRouteLoader(<TeacherCourseOversight />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/admin/analytics"
            element={
              <AdminRoute>
                {withRouteLoader(<AdminAnalytics />)}
              </AdminRoute>
            }
          />
          <Route
            path="/admin/settings"
            element={
              <AdminRoute>
                {withRouteLoader(<AdminSystemSettings />)}
              </AdminRoute>
            }
          />
          <Route
            path="/admin/security"
            element={
              <AdminRoute>
                {withRouteLoader(<AdminSecurity />)}
              </AdminRoute>
            }
          />
          <Route
            path="/admin/accounts"
            element={
              <AdminRoute>
                {withRouteLoader(<AdminAccountTree />)}
              </AdminRoute>
            }
          />
          {[
            { path: PLATFORM_HOME, page: <PlatformHome /> },
            { path: '/admin/institutions', page: <Institutions /> },
            { path: '/admin/institutions/new', page: <NewInstitution /> },
            { path: '/admin/institutions/:id', page: <InstitutionPage /> },
          ].map(({ path, page }) => (
            <Route key={path} path={path} element={<PrivateRoute allowedRoles={['platform_admin']}>{withRouteLoader(page)}</PrivateRoute>} />
          ))}
          <Route
            path="/registrar"
            element={
              <PrivateRoute allowedRoles={['admin', 'registrar', 'department_admin']}>
                {withRouteLoader(<RegistrarOffice />)}
              </PrivateRoute>
            }
          >
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={withRouteLoader(<RegistrarDashboard />)} />
            <Route path="records" element={withRouteLoader(<RegistrarRecords />)} />
            <Route path="records/:recordId" element={withRouteLoader(<RegistrarRecordDetail />)} />
            <Route path="admissions" element={withRouteLoader(<RegistrarAdmissions />)} />
            <Route path="admissions/:applicationId" element={withRouteLoader(<RegistrarAdmissionDetail />)} />
            <Route path="timetable" element={withRouteLoader(<RegistrarTimetable />)} />
            <Route path="attendance" element={withRouteLoader(<RegistrarAttendance />)} />
            <Route path="circulars" element={withRouteLoader(<RegistrarCirculars />)} />
            <Route path="exams" element={withRouteLoader(<RegistrarExams />)} />
            <Route path="year-end" element={withRouteLoader(<RegistrarYearEnd />)} />
            <Route path="records/:recordId/leaving" element={withRouteLoader(<StudentLeaving />)} />
            <Route path="govt" element={withRouteLoader(<RegistrarGovt />)} />
            <Route path="certificates" element={withRouteLoader(<RegistrarCertificates />)} />
            <Route path="welfare" element={withRouteLoader(<Welfare />)} />
            <Route path="transport" element={withRouteLoader(<RegistrarTransport />)} />
            <Route path="overview" element={withRouteLoader(<SchoolOverview />)} />
            <Route path="insights" element={withRouteLoader(<Insights />)} />
            <Route path="hostel" element={withRouteLoader(<RegistrarHostel />)} />
            <Route path="library" element={withRouteLoader(<RegistrarLibrary />)} />
            <Route path="stores" element={withRouteLoader(<RegistrarStores />)} />
            <Route path="semester-end" element={withRouteLoader(<RegistrarSemesterEnd />)} />
            <Route path="college" element={withRouteLoader(<RegistrarCollege />)} />
            <Route path="fees" element={withRouteLoader(<FeesDesk />)} />
            <Route path="staff" element={withRouteLoader(<StaffDesk />)} />
            <Route path="payroll" element={withRouteLoader(<PayrollDesk />)} />
            <Route path="books" element={withRouteLoader(<BooksDesk />)} />
            <Route path="terms" element={withRouteLoader(<RegistrarTerms />)} />
            <Route path="students" element={withRouteLoader(<RegistrarStudents />)} />
            <Route path="students/:studentId" element={withRouteLoader(<RegistrarStudentStub />)} />
            <Route path="programs" element={withRouteLoader(<RegistrarPrograms />)} />
            <Route path="catalog" element={withRouteLoader(<RegistrarCatalog />)} />
            <Route path="sections" element={withRouteLoader(<RegistrarSections />)} />
            <Route path="grades" element={withRouteLoader(<RegistrarGradeStatus />)} />
            <Route path="transcripts" element={withRouteLoader(<RegistrarTranscripts />)} />
            <Route path="reports" element={withRouteLoader(<RegistrarReports />)} />
            <Route path="operations" element={withRouteLoader(<RegistrarOperations />)} />
            <Route path="sis" element={withRouteLoader(<RegistrarSis />)} />
            <Route path="settings" element={withRouteLoader(<RegistrarSettings />)} />
          </Route>
          <Route
            path="/admin/backup"
            element={
              <AdminRoute>
                {/* File recovery and backups live on one tab of the settings page. */}
                <Navigate to="/admin/settings?tab=operations" replace />
              </AdminRoute>
            }
          />
          {/* Reports/Transcript Routes */}
          <Route
            path="/reports/transcript"
            element={
              <PrivateRoute allowedRoles={['student']}>
                {withRouteLoader(<Transcript />)}
              </PrivateRoute>
            }
          />
          
          {/* QuizWave Routes */}
          <Route
            path="/courses/:courseId/quizwave"
            element={
              <PrivateRoute>
                <QuizWaveDashboardWrapper />
              </PrivateRoute>
            }
          />
          <Route
            path="/quizwave/join"
            element={
              <PrivateRoute>
                {withRouteLoader(<StudentJoinScreen />)}
              </PrivateRoute>
            }
          />
          <Route
            path="/quizwave/play/:pin"
            element={
              <PrivateRoute>
                {withRouteLoader(<StudentGameScreen />)}
              </PrivateRoute>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </PhoneCapabilityGate>
      </main>
      <ToastContainer
        position="bottom-right"
        autoClose={3000}
        hideProgressBar={false}
        newestOnTop
        closeOnClick
        rtl={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
      />
    </div>
    </AdminPhoneGate>
    </MobileKeyboardProvider>
  );
}

function App() {
  return (
    <Provider store={store}>
      <ThemeProvider>
        <TenantProvider>
          <AuthProvider>
            <QueryProvider>
              <AppShell />
            </QueryProvider>
          </AuthProvider>
        </TenantProvider>
      </ThemeProvider>
    </Provider>
  );
}

export default App; 