import BackendGate from './BackendGate'
import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom'
import { Frontpage, EntryAuth, GuidedOnboarding } from './Entry'
import ThemeToggle from './ThemeToggle'

// Landing (Frontpage) and the sign-in/onboarding screens stay eager so the
// first paint needs no extra request. Heavier, signed-in or rarely visited
// routes load on demand; their CSS imports travel with their chunk.
const Workspace = lazy(() => import('./Studio').then(m => ({ default: m.Workspace })))
const TeacherStudio = lazy(() => import('./TeacherStudio'))
const TeacherApply = lazy(() => import('./TeacherApply'))
const AdminReview = lazy(() => import('./AdminReview'))
const OAuthCallback = lazy(() => import('./pages/OAuthCallback'))
const VerifyEmail = lazy(() => import('./AuthEmail').then(m => ({ default: m.VerifyEmail })))
const VerifyOtp = lazy(() => import('./AuthEmail').then(m => ({ default: m.VerifyOtp })))
const ForgotPassword = lazy(() => import('./AuthEmail').then(m => ({ default: m.ForgotPassword })))
const ResetPassword = lazy(() => import('./AuthEmail').then(m => ({ default: m.ResetPassword })))

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return null
}

export function RouteLoading() {
  return (
    <main className="route-loading" role="status" aria-live="polite">
      <p>Loading…</p>
    </main>
  )
}

function NotFound() {
  return (
    <main className="not-found">
      <div className="not-found-card">
        <p className="not-found-eyebrow">404 · Page not found</p>
        <h1>We couldn&rsquo;t find that page</h1>
        <p>The link may be old, or the address may have a typo.</p>
        <div className="not-found-actions">
          <Link className="not-found-home" to="/">Go to home</Link>
          <Link className="not-found-dashboard" to="/dashboard">Open my dashboard</Link>
        </div>
      </div>
    </main>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <ThemeToggle />
      <Suspense fallback={<RouteLoading />}>
        <Routes>
          <Route path="/" element={<Frontpage />} />
          <Route path="/dashboard" element={<Workspace />} />
          <Route path="/teacher" element={<TeacherApply />} />
          <Route path="/teacher/studio" element={<BackendGate teacher><TeacherStudio /></BackendGate>} />
          <Route path="/admin" element={<BackendGate admin><AdminReview /></BackendGate>} />
          <Route path="/login" element={<EntryAuth />} />
          <Route path="/signup" element={<EntryAuth signupMode />} />
          <Route path="/onboarding" element={<GuidedOnboarding />} />
          <Route path="/oauth-callback" element={<OAuthCallback />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/verify-otp" element={<VerifyOtp />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
