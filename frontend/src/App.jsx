import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom'
import HomePage from './pages/HomePage'
import NotFoundPage from './pages/NotFoundPage'
import { Loading } from './components/UI'

const RequireStaff = lazy(() => import('./components/RequireStaff'))
const StaffDashboard = lazy(() => import('./pages/StaffDashboard'))
const TeamPage = lazy(() => import('./pages/TeamPage'))
const ReportPage = lazy(() => import('./pages/ReportPage'))
const FollowUpsPage = lazy(() => import('./pages/FollowUpsPage'))
const JoinPage = lazy(() => import('./pages/JoinPage'))
const PatientPage = lazy(() => import('./pages/PatientPage'))
const BoardPage = lazy(() => import('./pages/BoardPage'))

function Pages() {
  const { pathname, hash } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return (
    <Suspense
      fallback={
        <main className="center-page">
          <Loading hint="Opening QueueLite…" />
        </main>
      }
    >
      <Routes key={pathname}>
        <Route path="/" element={<HomePage />} />
        <Route
          path="/staff/:slug"
          element={
            <RequireStaff>
              <StaffDashboard />
            </RequireStaff>
          }
        />
        <Route
          path="/staff/:slug/today"
          element={
            <RequireStaff managerOnly>
              <ReportPage />
            </RequireStaff>
          }
        />
        <Route
          path="/staff/:slug/follow-ups"
          element={
            <RequireStaff>
              <FollowUpsPage />
            </RequireStaff>
          }
        />
        <Route
          path="/staff/:slug/team"
          element={
            <RequireStaff managerOnly namedOnly>
              <TeamPage />
            </RequireStaff>
          }
        />
        <Route path="/join/:slug" element={<JoinPage key={hash} />} />
        <Route path="/q/:slug/:tokenId" element={<PatientPage />} />
        <Route path="/board/:slug" element={<BoardPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  )
}
export default function App() {
  return (
    <BrowserRouter>
      <Pages />
    </BrowserRouter>
  )
}
